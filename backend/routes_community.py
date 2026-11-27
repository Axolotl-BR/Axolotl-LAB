"""Comunidade: o ALT (bot do Discord) manda o total de membros, cada entrada e saída, a moderação e os erros dele.

Entrada: POST /hooks/community com "Authorization: Bearer <LAB_INGEST_TOKEN>" (o mesmo segredo do /hooks/deploy).
Saída: GET /api/community. Números para todo logado; moderação e avisos do bot só para ADMIN e MANAGER (vão para o
histórico com escopo de gestor). Quem entra ou sai não é identificado: só a contagem do dia.
"""
import re
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import AfterValidator, Field, StringConstraints
from sqlalchemy import select, update
from sqlalchemy.dialects.sqlite import insert

from activity import activity_out, log
from deps import aware, current_user, get_db
from models import Activity, CommunityDay, User, now
from routes_labid import HIDDEN
from security import StrictModel, check_ingest

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])
hooks = APIRouter(prefix="/hooks")

BRT = timezone(timedelta(hours=-3))  # o dia da comunidade é o de Brasília (sem horário de verão desde 2019)
Count = Annotated[int, Field(ge=0, le=10_000_000)]
# nome de quem foi moderado vem do Discord: caractere invisível é tirado (não recusado), senão o registro se perde
Clean = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100), AfterValidator(lambda v: re.sub(HIDDEN, "", v) or "?")]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]


class StatsIn(StrictModel):
    type: Literal["stats"]
    members: Count


class MoveIn(StrictModel):
    type: Literal["join", "leave"]
    members: Count | None = None  # total depois da entrada/saída


class ModIn(StrictModel):
    type: Literal["mod"]
    action: Literal["ban", "unban", "kick", "timeout"]
    target: Clean
    moderator: Clean | None = None
    reason: Reason = ""


class AlertIn(StrictModel):
    type: Literal["alert"]
    level: Literal["info", "warning", "error"] = "error"
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


Event = Annotated[StatsIn | MoveIn | ModIn | AlertIn, Field(discriminator="type")]


def today() -> date:
    return datetime.now(BRT).date()


@hooks.post("/community")
def ingest(body: Event, request: Request, dbs=Depends(get_db)):
    check_ingest(request)
    if body.type in ("stats", "join", "leave"):
        d = today()
        # cria o dia se não existe e soma no banco (UPDATE atômico): duas entradas ao mesmo tempo não perdem contagem
        dbs.execute(insert(CommunityDay).values(day=d, joins=0, leaves=0, updated_at=now()).on_conflict_do_nothing())
        values: dict = {"updated_at": now()}
        if body.type == "join":
            values["joins"] = CommunityDay.joins + 1
        elif body.type == "leave":
            values["leaves"] = CommunityDay.leaves + 1
        if body.members is not None:
            values["members"] = body.members
        dbs.execute(update(CommunityDay).where(CommunityDay.day == d).values(**values))
    elif body.type == "mod":
        log(dbs, None, "community.mod", subject=body.target, detail={"action": body.action, "moderator": body.moderator, "reason": body.reason})
    else:
        log(dbs, None, "community.alert", subject=body.text, detail={"level": body.level})
    dbs.commit()
    return {"ok": True}


def window(rows: dict[date, CommunityDay], end: date, days: int) -> dict:
    span = [rows[d] for d in (end - timedelta(days=i) for i in range(days)) if d in rows]
    joins, leaves = sum(r.joins for r in span), sum(r.leaves for r in span)
    return {"joins": joins, "leaves": leaves, "net": joins - leaves}


def summary(dbs) -> dict:
    """Usado aqui e no Command Center. members None = o bot ainda não mandou nada."""
    d = today()
    rows = {r.day: r for r in dbs.scalars(select(CommunityDay).where(CommunityDay.day > d - timedelta(days=30)))}
    latest = dbs.scalar(select(CommunityDay).where(CommunityDay.members.is_not(None)).order_by(CommunityDay.day.desc()).limit(1))
    last = dbs.scalar(select(CommunityDay).order_by(CommunityDay.updated_at.desc()).limit(1))
    return {
        "members": latest.members if latest else None,
        "updated_at": aware(last.updated_at).isoformat() if last else None,
        "today": window(rows, d, 1), "week": window(rows, d, 7), "month": window(rows, d, 30),
        "days": [
            {"day": x.isoformat(), "members": rows[x].members if x in rows else None,
             "joins": rows[x].joins if x in rows else 0, "leaves": rows[x].leaves if x in rows else 0}
            for x in (d - timedelta(days=i) for i in range(29, -1, -1))
        ],
    }


@router.get("/community")
def community(user: User = Depends(current_user), dbs=Depends(get_db)):
    data = summary(dbs)
    mod = None
    if user.role in ("ADMIN", "MANAGER"):
        rows = dbs.scalars(select(Activity).where(Activity.action.startswith("community.")).order_by(Activity.id.desc()).limit(20))
        mod = [activity_out(a, user) for a in rows]
    return data | {"mod": mod}
