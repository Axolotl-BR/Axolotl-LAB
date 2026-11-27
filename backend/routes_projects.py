"""Projects (Project Spaces), lista de membros para os seletores e o resumo do Overview.

Leitura: qualquer membro logado. Criar/editar/arquivar: ADMIN e MANAGER (checado aqui, no servidor).
"""
import re
import unicodedata
from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, StringConstraints, field_validator
from sqlalchemy import case, func, or_, select

from activity import log
from deps import aware, current_user, get_db, require_manager
from models import CATEGORIES, PRIORITIES, STATUSES, Project, Release, Task, User, now
from security import StrictModel

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])

Status = Literal[STATUSES]  # type: ignore[valid-type]
Priority = Literal[PRIORITIES]  # type: ignore[valid-type]
Category = Literal[CATEGORIES]  # type: ignore[valid-type]
Tech = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]
REPO = re.compile(r"^https://github\.com/[\w.-]+/[\w.-]+/?$")
OPEN = ("PLANNING", "ACTIVE", "ON_HOLD")  # ainda andando (prazo conta)


class ProjectIn(StrictModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    icon: Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,30}$")] = "folder"
    color: Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")] = "#8F00FF"
    category: Category = "OTHER"
    status: Status = "PLANNING"
    priority: Priority = "MEDIUM"
    owner_id: int | None = None
    member_ids: list[int] = Field(default_factory=list, max_length=50)
    tech: list[Tech] = Field(default_factory=list, max_length=12)
    repo_url: str | None = None
    due_date: date | None = None

    @field_validator("repo_url")
    @classmethod
    def _repo(cls, v):
        if v in (None, ""):
            return None
        if not REPO.match(v):
            raise ValueError("use o formato https://github.com/dono/repositorio")
        return v.rstrip("/")


class ProjectPatch(ProjectIn):
    """Mesmos campos, todos opcionais: só o que vier no corpo é alterado (null limpa os anuláveis)."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None = None  # type: ignore[assignment]


def slugify(name: str) -> str:
    base = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", base).strip("-")[:50] or "projeto"


def person(u: User | None):
    return u and {"id": u.id, "name": u.name, "avatar": u.avatar, "discord_id": u.discord_id}


def out(p: Project) -> dict:
    return {
        "id": p.id, "slug": p.slug, "name": p.name, "description": p.description, "icon": p.icon,
        "color": p.color, "category": p.category, "status": p.status, "priority": p.priority,
        "owner": person(p.owner), "members": [person(m) for m in p.members], "tech": p.tech,
        "repo_url": p.repo_url, "due_date": p.due_date.isoformat() if p.due_date else None,
        "created_at": aware(p.created_at).isoformat(), "updated_at": aware(p.updated_at).isoformat(),
    }


def users_by_ids(dbs, ids: list[int]) -> list[User]:
    found = dbs.scalars(select(User).where(User.id.in_(set(ids)))).all() if ids else []
    if len(found) != len(set(ids)):
        raise HTTPException(status_code=422, detail="membro inexistente")
    return list(found)


def get_project(dbs, slug: str) -> Project:
    p = dbs.scalar(select(Project).where(Project.slug == slug))
    if not p:
        raise HTTPException(status_code=404, detail="projeto não encontrado")
    return p


@router.get("/members")
def members(dbs=Depends(get_db)):
    return [person(u) | {"role": u.role} for u in dbs.scalars(select(User).order_by(User.name))]


@router.get("/search")
def search(q: str = "", dbs=Depends(get_db)):
    """Menu de comandos (Ctrl K): projetos, tarefas e pessoas cujo nome contém o texto (LIKE com escape)."""
    q = q.strip()[:80]
    if len(q) < 2:
        return {"projects": [], "tasks": [], "people": []}
    projects = dbs.scalars(
        select(Project).where(Project.name.icontains(q, autoescape=True)).order_by(Project.status == "ARCHIVED", Project.name).limit(6)
    )
    tasks = dbs.scalars(
        select(Task).join(Project)
        .where(Task.title.icontains(q, autoescape=True), Project.status != "ARCHIVED")
        .order_by(Task.status == "DONE", Task.updated_at.desc()).limit(8)
    )
    people = dbs.scalars(select(User).where(User.active, User.name.icontains(q, autoescape=True)).order_by(User.name).limit(5))
    brief = lambda p: {"slug": p.slug, "name": p.name, "icon": p.icon, "color": p.color}  # noqa: E731
    return {
        "projects": [brief(p) | {"status": p.status} for p in projects],
        "tasks": [{"id": t.id, "title": t.title, "status": t.status, "project": brief(t.project)} for t in tasks],
        "people": [person(u) | {"role": u.role} for u in people],
    }


@router.get("/projects")
def list_projects(q: str = "", status: str = "", category: str = "", dbs=Depends(get_db)):
    stmt = select(Project).order_by(Project.updated_at.desc())
    if status in STATUSES:
        stmt = stmt.where(Project.status == status)
    else:  # arquivados só aparecem quando pedidos
        stmt = stmt.where(Project.status != "ARCHIVED")
    if category in CATEGORIES:
        stmt = stmt.where(Project.category == category)
    q = q.strip()[:80]
    if q:
        stmt = stmt.where(Project.name.icontains(q, autoescape=True) | Project.description.icontains(q, autoescape=True))
    return [out(p) for p in dbs.scalars(stmt)]


@router.post("/projects", status_code=201)
def create_project(body: ProjectIn, user: User = Depends(require_manager), dbs=Depends(get_db)):
    base = slugify(body.name)
    slug, n = base, 1
    while dbs.scalar(select(Project.id).where(Project.slug == slug)):
        n += 1
        slug = f"{base}-{n}"
    data = body.model_dump(exclude={"member_ids"})
    p = Project(slug=slug, **data)
    p.members = users_by_ids(dbs, body.member_ids)
    if body.owner_id is not None:
        users_by_ids(dbs, [body.owner_id])
    dbs.add(p)
    log(dbs, user, "project.created", project=p, subject=p.name)
    dbs.commit()
    return out(p)


@router.get("/projects/{slug}")
def read_project(slug: str, dbs=Depends(get_db)):
    return out(get_project(dbs, slug))


@router.patch("/projects/{slug}")
def update_project(slug: str, body: ProjectPatch, user: User = Depends(require_manager), dbs=Depends(get_db)):
    p = get_project(dbs, slug)
    data = body.model_dump(exclude_unset=True)
    if data.get("name") is None:
        data.pop("name", None)
    for key in ("description", "icon", "color", "category", "status", "priority", "tech"):
        if key in data and data[key] is None:
            data.pop(key)
    changed = [k for k, v in data.items() if k != "member_ids" and getattr(p, k) != v]
    if "member_ids" in data:
        members = users_by_ids(dbs, data.pop("member_ids") or [])
        if {m.id for m in members} != {m.id for m in p.members}:
            changed.append("member_ids")
        p.members = members
    if data.get("owner_id") is not None:
        users_by_ids(dbs, [data["owner_id"]])
    was = p.status
    for k, v in data.items():
        setattr(p, k, v)
    if "ARCHIVED" in (was, p.status) and was != p.status:
        log(dbs, user, "project.archived" if p.status == "ARCHIVED" else "project.restored", project=p, subject=p.name)
    elif changed:
        status = {"status": [was, p.status]} if "status" in changed else {}
        log(dbs, user, "project.updated", project=p, subject=p.name, detail={"fields": changed, **status})
    dbs.commit()
    return out(p)


ATTENTION = 6


@router.get("/overview")
def overview(user: User = Depends(current_user), dbs=Depends(get_db)):
    """Command Center: o estado do ecossistema (serviços, entregas) e do trabalho (o que precisa de atenção, o que é seu)."""
    from routes_community import summary as community_summary  # imports tardios: esses módulos importam este
    from routes_infra import infra_summary
    from routes_releases import release_out
    from routes_tasks import ordered, task_out

    today = date.today()
    open_task = (Project.status != "ARCHIVED", Task.status != "DONE")
    mine = ordered(dbs.scalars(select(Task).join(Project).where(Task.assignee_id == user.id, *open_task)))
    by_status = dict(dbs.execute(select(Project.status, func.count()).group_by(Project.status)).all())
    live = Project.status.in_(OPEN)
    late = select(Task).join(Project).where(*open_task, Task.due_date < today)
    urgent = select(Task).join(Project).where(*open_task, Task.priority == "URGENT", or_(Task.due_date.is_(None), Task.due_date >= today))
    late_projects = dbs.scalars(select(Project).where(live, Project.due_date < today).order_by(Project.due_date)).all()
    recent = dbs.scalars(
        select(Project).where(Project.status != "ARCHIVED").order_by(Project.updated_at.desc()).limit(4)
    ).all()
    releases = dbs.scalars(select(Release).order_by(Release.at.desc(), Release.id.desc()).limit(5)).all()
    return {
        "projects": {s: by_status.get(s, 0) for s in STATUSES},
        "overdue": len(late_projects),
        "infra": infra_summary(dbs),
        "community": {k: v for k, v in community_summary(dbs).items() if k != "days"},
        "attention": {
            "late_tasks": [task_out(t) for t in dbs.scalars(late.order_by(Task.due_date, Task.id).limit(ATTENTION))],
            "late_total": dbs.scalar(select(func.count()).select_from(late.subquery())) or 0,
            "urgent": [task_out(t) for t in dbs.scalars(urgent.order_by(Task.due_date, Task.id).limit(4))],
            "late_projects": [out(p) for p in late_projects[:4]],
        },
        "releases": [release_out(r) for r in releases],
        "shipped_7d": dbs.scalar(select(func.count()).select_from(Release).where(Release.at >= now() - timedelta(days=7))) or 0,
        "recent": [{**out(p), "tasks": task_counts(dbs, p.id), "open": open_titles(dbs, p.id)} for p in recent],
        "due_tasks": due_tasks(dbs, today),
        "mine": {"total": len(mine), "tasks": mine[:5]},
    }


def open_titles(dbs, project_id: int) -> list[str]:
    """Até 3 tarefas abertas do projeto, as mais urgentes primeiro (checklist do card)."""
    from routes_tasks import ordered  # import tardio: routes_tasks importa este módulo
    rows = ordered(dbs.scalars(select(Task).where(Task.project_id == project_id, Task.status != "DONE")))
    return [t["title"] for t in rows[:3]]


def task_counts(dbs, project_id: int) -> dict:
    total, done = dbs.execute(
        select(func.count(), func.sum(case((Task.status == "DONE", 1), else_=0))).where(Task.project_id == project_id)
    ).one()
    return {"total": total, "done": done or 0}


DUE_DAYS = 7


def due_tasks(dbs, today: date) -> list[dict]:
    """Tarefas abertas que vencem nos próximos 7 dias, atrasadas primeiro."""
    from routes_tasks import task_out  # import tardio: routes_tasks importa este módulo

    rows = dbs.scalars(
        select(Task).join(Project)
        .where(Project.status != "ARCHIVED", Task.status != "DONE", Task.due_date <= today + timedelta(days=DUE_DAYS))
        .order_by(Task.due_date, Task.id).limit(6)
    )
    return [task_out(t) for t in rows]
