"""Calendário: prazos de tarefas e de projetos num mês (só dado do banco; nada de evento inventado)."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from deps import current_user, get_db
from models import Project, Task

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])


def month_range(month: str) -> tuple[date, date]:
    try:
        y, m = (int(x) for x in month.split("-"))
        start = date(y, m, 1)
    except ValueError:
        raise HTTPException(status_code=422, detail="use o formato AAAA-MM") from None
    return start, date(y + m // 12, m % 12 + 1, 1)


def brief(p: Project) -> dict:
    return {"slug": p.slug, "name": p.name, "color": p.color, "icon": p.icon}


@router.get("/calendar")
def calendar(month: str, dbs=Depends(get_db)):
    start, end = month_range(month)
    live = Project.status != "ARCHIVED"
    tasks = dbs.scalars(select(Task).join(Project).where(live, Task.due_date >= start, Task.due_date < end))
    projects = dbs.scalars(select(Project).where(live, Project.due_date >= start, Project.due_date < end))
    items = [
        {"kind": "task", "id": t.id, "date": t.due_date.isoformat(), "title": t.title, "status": t.status,
         "priority": t.priority, "project": brief(t.project)} for t in tasks
    ] + [
        {"kind": "project", "id": p.id, "date": p.due_date.isoformat(), "title": p.name, "status": p.status,
         "priority": p.priority, "project": brief(p)} for p in projects
    ]
    return sorted(items, key=lambda i: (i["date"], i["kind"] != "project", i["title"]))
