"""Finanças: entradas e saídas em centavos. Só ADMIN e MANAGER veem e lançam (dado sensível)."""
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import Field, StringConstraints
from sqlalchemy import func, select

from activity import log
from deps import aware, get_db, require_manager
from models import ENTRY_KINDS, FinanceEntry, User
from routes_calendar import month_range
from routes_projects import get_project, person
from security import StrictModel

router = APIRouter(prefix="/api/finance", dependencies=[Depends(require_manager)])


class EntryIn(StrictModel):
    kind: Literal[ENTRY_KINDS]  # type: ignore[valid-type]
    amount_cents: int = Field(gt=0, le=10_000_000_000)  # até R$ 100 milhões
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    category: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] = ""
    date: date
    project: str | None = None  # slug


def entry_out(e: FinanceEntry) -> dict:
    p = e.project
    return {
        "id": e.id, "kind": e.kind, "amount_cents": e.amount_cents, "description": e.description,
        "category": e.category, "date": e.date.isoformat(), "created_by": person(e.created_by),
        "project": p and {"slug": p.slug, "name": p.name, "color": p.color, "icon": p.icon},
        "created_at": aware(e.created_at).isoformat(),
    }


def sums(dbs, *where) -> dict:
    stmt = select(FinanceEntry.kind, func.sum(FinanceEntry.amount_cents)).where(*where).group_by(FinanceEntry.kind)
    rows = dict(dbs.execute(stmt).all())
    i, o = rows.get("IN") or 0, rows.get("OUT") or 0
    return {"in": i, "out": o, "balance": i - o}


def month_totals(dbs, months: int = 12) -> list[dict]:
    today = date.today()
    out = []
    for k in range(months - 1, -1, -1):
        y, m = divmod(today.year * 12 + today.month - 1 - k, 12)
        key = f"{y:04d}-{m + 1:02d}"
        start, end = month_range(key)
        out.append({"month": key} | sums(dbs, FinanceEntry.date >= start, FinanceEntry.date < end))
    return out


@router.get("")
def finance(month: str, dbs=Depends(get_db)):
    start, end = month_range(month)
    where = (FinanceEntry.date >= start, FinanceEntry.date < end)
    entries = dbs.scalars(select(FinanceEntry).where(*where).order_by(FinanceEntry.date.desc(), FinanceEntry.id.desc()))
    return {
        "entries": [entry_out(e) for e in entries],
        "month": sums(dbs, *where),
        "total": sums(dbs),
        "history": month_totals(dbs),
    }


@router.post("", status_code=201)
def create_entry(body: EntryIn, user: User = Depends(require_manager), dbs=Depends(get_db)):
    data = body.model_dump(exclude={"project"})
    e = FinanceEntry(**data, created_by_id=user.id, project=get_project(dbs, body.project) if body.project else None)
    dbs.add(e)
    log(dbs, user, "finance.created", subject=e.description, detail={"kind": e.kind, "amount_cents": e.amount_cents})
    dbs.commit()
    return entry_out(e)


@router.delete("/{entry_id}", status_code=204)
def delete_entry(entry_id: int, user: User = Depends(require_manager), dbs=Depends(get_db)):
    e = dbs.get(FinanceEntry, entry_id)
    if not e:
        raise HTTPException(status_code=404, detail="lançamento não encontrado")
    log(dbs, user, "finance.deleted", subject=e.description, detail={"kind": e.kind, "amount_cents": e.amount_cents})
    dbs.delete(e)
    dbs.commit()
    return Response(status_code=204)
