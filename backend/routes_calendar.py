"""Calendário: prazos de tarefas e projetos, datas importantes postas pela equipe e feriados do Brasil.

Feriados são calculados (fixos + móveis a partir da Páscoa), não ficam no banco. Datas da equipe:
ADMIN e MANAGER criam e apagam; todo logado vê.
"""
from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import StringConstraints
from sqlalchemy import select

from activity import log
from deps import current_user, get_db, require_manager
from models import CalendarEvent, Project, Task, User
from security import StrictModel

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])

# (mês, dia), nome, feriado nacional? As vésperas não são feriado, mas mudam o ritmo da equipe.
FIXED = [
    ((1, 1), "Ano-Novo", True),
    ((4, 21), "Tiradentes", True),
    ((5, 1), "Dia do Trabalho", True),
    ((9, 7), "Independência do Brasil", True),
    ((10, 12), "Nossa Senhora Aparecida", True),
    ((11, 2), "Finados", True),
    ((11, 15), "Proclamação da República", True),
    ((11, 20), "Consciência Negra", True),  # nacional desde 2024 (Lei 14.759/2023)
    ((12, 24), "Véspera de Natal", False),
    ((12, 25), "Natal", True),
    ((12, 31), "Véspera de Ano-Novo", False),
]
# dias a partir do domingo de Páscoa; Carnaval e Corpus Christi são ponto facultativo
MOVABLE = [(-48, "Carnaval", False), (-47, "Carnaval", False), (-2, "Sexta-feira Santa", True), (0, "Páscoa", False), (60, "Corpus Christi", False)]


def easter(year: int) -> date:
    """Domingo de Páscoa no calendário gregoriano (algoritmo anônimo de Meeus/Jones/Butcher)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (b - (b + 8) // 25 + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7  # noqa: E741
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


def holidays(year: int) -> list[tuple[date, str, bool]]:
    fixed = [(date(year, m, d), name, national) for (m, d), name, national in FIXED if not (name == "Consciência Negra" and year < 2024)]
    sunday = easter(year)
    return sorted(fixed + [(sunday + timedelta(days=n), name, national) for n, name, national in MOVABLE])


def month_range(month: str) -> tuple[date, date]:
    try:
        y, m = (int(x) for x in month.split("-"))
        start = date(y, m, 1)
    except ValueError:
        raise HTTPException(status_code=422, detail="use o formato AAAA-MM") from None
    return start, date(y + m // 12, m % 12 + 1, 1)


def brief(p: Project) -> dict:
    return {"slug": p.slug, "name": p.name, "color": p.color, "icon": p.icon}


def event_out(e: CalendarEvent) -> dict:
    from routes_projects import person  # import tardio, como no resto do backend

    return {"kind": "event", "id": e.id, "date": e.date.isoformat(), "title": e.title, "created_by": person(e.created_by)}


ORDER = {"holiday": 0, "event": 1, "project": 2, "task": 3}


@router.get("/calendar")
def calendar(month: str, dbs=Depends(get_db)):
    start, end = month_range(month)
    live = Project.status != "ARCHIVED"
    tasks = dbs.scalars(select(Task).join(Project).where(live, Task.due_date >= start, Task.due_date < end))
    projects = dbs.scalars(select(Project).where(live, Project.due_date >= start, Project.due_date < end))
    events = dbs.scalars(select(CalendarEvent).where(CalendarEvent.date >= start, CalendarEvent.date < end))
    items = [
        {"kind": "task", "id": t.id, "date": t.due_date.isoformat(), "title": t.title, "status": t.status,
         "priority": t.priority, "project": brief(t.project)} for t in tasks
    ] + [
        {"kind": "project", "id": p.id, "date": p.due_date.isoformat(), "title": p.name, "status": p.status,
         "priority": p.priority, "project": brief(p)} for p in projects
    ] + [event_out(e) for e in events] + [
        {"kind": "holiday", "id": 0, "date": d.isoformat(), "title": name, "national": national}
        for d, name, national in holidays(start.year) if start <= d < end
    ]
    return sorted(items, key=lambda i: (i["date"], ORDER[i["kind"]], i["title"]))


class EventIn(StrictModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    date: date


@router.post("/calendar/events", status_code=201)
def create_event(body: EventIn, user: User = Depends(require_manager), dbs=Depends(get_db)):
    e = CalendarEvent(title=body.title, date=body.date, created_by_id=user.id)
    dbs.add(e)
    log(dbs, user, "calendar.created", subject=e.title, detail={"date": e.date.isoformat()})
    dbs.commit()
    return event_out(e)


@router.delete("/calendar/events/{event_id}", status_code=204)
def delete_event(event_id: int, user: User = Depends(require_manager), dbs=Depends(get_db)):
    e = dbs.get(CalendarEvent, event_id)
    if not e:
        raise HTTPException(status_code=404, detail="data não encontrada")
    log(dbs, user, "calendar.deleted", subject=e.title, detail={"date": e.date.isoformat()})
    dbs.delete(e)
    dbs.commit()
    return Response(status_code=204)
