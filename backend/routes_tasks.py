"""Tasks dos Project Spaces e "My Tasks" (0.5.0). Regras em docs/SPEC-0.5.0.md §1, todas checadas aqui.

Ver: qualquer logado. ADMIN/MANAGER: tudo. MEMBER: cria em projeto onde participa (responsável ou
colaborador) e edita/move só as próprias (criou ou é o responsável); não apaga. Responsável tem de ser
alguém do projeto. Projeto arquivado é só leitura.
"""
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import StringConstraints
from sqlalchemy import select

from activity import log
from deps import aware, current_user, get_db, require_manager
from models import PRIORITIES, TASK_STATUSES, Project, Task, User, now
from routes_projects import get_project, person
from security import StrictModel

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])

TaskStatus = Literal[TASK_STATUSES]  # type: ignore[valid-type]
Priority = Literal[PRIORITIES]  # type: ignore[valid-type]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
RANK = {p: i for i, p in enumerate(reversed(PRIORITIES))}  # URGENT primeiro


class TaskIn(StrictModel):
    title: Title
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)] = ""
    status: TaskStatus = "TODO"
    priority: Priority = "MEDIUM"
    assignee_id: int | None = None
    due_date: date | None = None


class TaskPatch(TaskIn):
    """Só o que vier no corpo muda; null limpa responsável e prazo."""

    title: Title | None = None  # type: ignore[assignment]


def task_out(t: Task) -> dict:
    p = t.project
    return {
        "id": t.id, "title": t.title, "description": t.description, "status": t.status, "priority": t.priority,
        "assignee": person(t.assignee), "created_by": person(t.created_by),
        "due_date": t.due_date.isoformat() if t.due_date else None,
        "completed_at": aware(t.completed_at).isoformat() if t.completed_at else None,
        "project": {"slug": p.slug, "name": p.name, "icon": p.icon, "color": p.color},
        "created_at": aware(t.created_at).isoformat(), "updated_at": aware(t.updated_at).isoformat(),
    }


def ordered(tasks) -> list[dict]:
    # prioridade, depois prazo mais próximo (sem prazo por último), depois a mais antiga
    key = lambda t: (RANK.get(t.priority, 9), t.due_date or date.max, t.id)  # noqa: E731
    return [task_out(t) for t in sorted(tasks, key=key)]


def is_manager(u: User) -> bool:
    return u.role in ("ADMIN", "MANAGER")


def in_project(user_id: int, p: Project) -> bool:
    return p.owner_id == user_id or any(m.id == user_id for m in p.members)


def check_open(p: Project) -> None:
    if p.status == "ARCHIVED":
        raise HTTPException(status_code=409, detail="projeto arquivado: restaure para editar tarefas")


def check_assignee(p: Project, assignee_id: int | None) -> None:
    if assignee_id is not None and not in_project(assignee_id, p):
        raise HTTPException(status_code=422, detail="o responsável precisa participar do projeto")


def set_status(t: Task, status: str) -> None:
    if status != t.status:
        t.completed_at = now() if status == "DONE" else None
    t.status = status


def get_task(dbs, task_id: int) -> Task:
    t = dbs.get(Task, task_id)
    if not t:
        raise HTTPException(status_code=404, detail="tarefa não encontrada")
    return t


@router.get("/projects/{slug}/tasks")
def list_tasks(slug: str, dbs=Depends(get_db)):
    p = get_project(dbs, slug)
    return ordered(dbs.scalars(select(Task).where(Task.project_id == p.id)))


@router.post("/projects/{slug}/tasks", status_code=201)
def create_task(slug: str, body: TaskIn, user: User = Depends(current_user), dbs=Depends(get_db)):
    p = get_project(dbs, slug)
    check_open(p)
    if not (is_manager(user) or in_project(user.id, p)):
        raise HTTPException(status_code=403, detail="só quem participa do projeto cria tarefas nele")
    check_assignee(p, body.assignee_id)
    data = body.model_dump()
    t = Task(project=p, created_by_id=user.id, status="TODO", **{k: v for k, v in data.items() if k != "status"})
    set_status(t, body.status)
    dbs.add(t)
    log(dbs, user, "task.created", project=p, subject=t.title)
    dbs.commit()
    return task_out(t)


@router.patch("/tasks/{task_id}")
def update_task(task_id: int, body: TaskPatch, user: User = Depends(current_user), dbs=Depends(get_db)):
    t = get_task(dbs, task_id)
    check_open(t.project)
    if not (is_manager(user) or user.id in (t.created_by_id, t.assignee_id)):
        raise HTTPException(status_code=403, detail="você só edita as próprias tarefas")
    data = body.model_dump(exclude_unset=True)
    for key in ("title", "description", "status", "priority"):
        if key in data and data[key] is None:
            data.pop(key)
    if "assignee_id" in data:
        check_assignee(t.project, data["assignee_id"])
    changed = [k for k, v in data.items() if getattr(t, k) != v]
    was = t.status
    if "status" in data:
        set_status(t, data.pop("status"))
    for k, v in data.items():
        setattr(t, k, v)
    dbs.flush()  # carrega o novo responsável para o histórico
    if "status" in changed:
        log(dbs, user, "task.status", project=t.project, subject=t.title, detail={"from": was, "to": t.status})
    if "assignee_id" in changed:
        log(dbs, user, "task.assigned", project=t.project, subject=t.title, detail={"to": t.assignee.name if t.assignee else None})
    if rest := [k for k in changed if k not in ("status", "assignee_id")]:
        log(dbs, user, "task.updated", project=t.project, subject=t.title, detail={"fields": rest})
    dbs.commit()
    return task_out(t)


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, user: User = Depends(require_manager), dbs=Depends(get_db)):
    t = get_task(dbs, task_id)
    check_open(t.project)
    log(dbs, user, "task.deleted", project=t.project, subject=t.title)
    dbs.delete(t)
    dbs.commit()
    return Response(status_code=204)


@router.get("/tasks/mine")
def my_tasks(done: bool = False, user: User = Depends(current_user), dbs=Depends(get_db)):
    stmt = select(Task).join(Project).where(Task.assignee_id == user.id, Project.status != "ARCHIVED")
    if not done:
        stmt = stmt.where(Task.status != "DONE")
    return ordered(dbs.scalars(stmt))
