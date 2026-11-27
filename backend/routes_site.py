"""Site: visitas do axolotl-br, somadas pelo servidor do site e mandadas a cada minuto.

Entrada: POST /hooks/site com "Authorization: Bearer <LAB_INGEST_TOKEN>" (o mesmo segredo do ALT e do deploy).
O navegador do visitante nunca fala com o Lab: só o servidor do site, com os totais do último minuto.
Nenhum IP, identificador ou visitante individual chega aqui. Saída: GET /api/site, para todo logado.
"""
from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import Field, StringConstraints
from sqlalchemy import func, select, update
from sqlalchemy.dialects.sqlite import insert

from deps import aware, current_user, get_db
from models import SiteDay, SitePage, SiteSource, now
from routes_community import today
from security import StrictModel, check_ingest

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])
hooks = APIRouter(prefix="/hooks")

Count = Annotated[int, Field(ge=0, le=1_000_000)]
Path = Annotated[str, StringConstraints(pattern=r"^/[A-Za-z0-9._/-]{0,99}$")]
Slug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9._-]{1,40}$")]
ONLINE_FRESH = timedelta(minutes=3)  # o site manda a cada minuto; sem envio há 3 min, "online agora" fica desconhecido


class SourceIn(StrictModel):
    source: Slug
    campaign: Annotated[str, StringConstraints(pattern=r"^[a-z0-9._-]{0,40}$")] = ""
    sessions: Count


class SiteIn(StrictModel):
    pageviews: Count = 0
    sessions: Count = 0
    discord_clicks: Count = 0
    mobile: Count = 0
    desktop: Count = 0
    online: Count | None = None
    pages: Annotated[dict[Path, Count], Field(max_length=100)] = {}
    sources: Annotated[list[SourceIn], Field(max_length=100)] = []


@hooks.post("/site")
def ingest(body: SiteIn, request: Request, dbs=Depends(get_db)):
    check_ingest(request)
    d = today()
    # soma no banco (UPDATE/UPSERT atômico): dois envios ao mesmo tempo não perdem contagem
    dbs.execute(insert(SiteDay).values(day=d, updated_at=now()).on_conflict_do_nothing())
    values: dict = {
        "updated_at": now(),
        **{k: getattr(SiteDay, k) + getattr(body, k) for k in ("pageviews", "sessions", "discord_clicks", "mobile", "desktop")},
    }
    if body.online is not None:
        values["online"] = body.online
    dbs.execute(update(SiteDay).where(SiteDay.day == d).values(**values))
    for path, views in body.pages.items():
        if views:
            q = insert(SitePage).values(day=d, path=path, views=views)
            dbs.execute(q.on_conflict_do_update(index_elements=["day", "path"], set_={"views": SitePage.views + q.excluded.views}))
    for s in body.sources:
        if s.sessions:
            q = insert(SiteSource).values(day=d, source=s.source, campaign=s.campaign, sessions=s.sessions)
            dbs.execute(q.on_conflict_do_update(
                index_elements=["day", "source", "campaign"], set_={"sessions": SiteSource.sessions + q.excluded.sessions},
            ))
    dbs.commit()
    return {"ok": True}


KEYS = ("pageviews", "sessions", "discord_clicks")


def window(rows: dict[date, SiteDay], end: date, days: int) -> dict:
    span = [rows[d] for d in (end - timedelta(days=i) for i in range(days)) if d in rows]
    return {k: sum(getattr(r, k) for r in span) for k in KEYS}


def summary(dbs) -> dict:
    """updated_at None = o site ainda não mandou nada."""
    d = today()
    start = d - timedelta(days=29)
    rows = {r.day: r for r in dbs.scalars(select(SiteDay).where(SiteDay.day >= start))}
    last = dbs.scalar(select(SiteDay).order_by(SiteDay.updated_at.desc()).limit(1))
    fresh = last is not None and now() - aware(last.updated_at) < ONLINE_FRESH
    month = window(rows, d, 30)
    pages = dbs.execute(
        select(SitePage.path, func.sum(SitePage.views).label("n")).where(SitePage.day >= start)
        .group_by(SitePage.path).order_by(func.sum(SitePage.views).desc()).limit(10)
    )
    sources = dbs.execute(
        select(SiteSource.source, SiteSource.campaign, func.sum(SiteSource.sessions).label("n")).where(SiteSource.day >= start)
        .group_by(SiteSource.source, SiteSource.campaign).order_by(func.sum(SiteSource.sessions).desc()).limit(10)
    )
    return {
        "updated_at": aware(last.updated_at).isoformat() if last else None,
        "online": last.online if fresh else None,
        "today": window(rows, d, 1), "week": window(rows, d, 7), "month": month,
        # cliques no convite ÷ sessões: comparação de totais, não o caminho de alguém
        "conversion": round(month["discord_clicks"] / month["sessions"], 4) if month["sessions"] else None,
        "devices": {k: sum(getattr(r, k) for r in rows.values()) for k in ("mobile", "desktop")},
        "days": [
            {"day": x.isoformat(), **({k: getattr(rows[x], k) for k in KEYS} if x in rows else dict.fromkeys(KEYS, 0))}
            for x in (d - timedelta(days=i) for i in range(29, -1, -1))
        ],
        "pages": [{"path": p, "views": n} for p, n in pages],
        "sources": [{"source": s, "campaign": c, "sessions": n} for s, c, n in sources],
    }


@router.get("/site")
def site(dbs=Depends(get_db)):
    return summary(dbs)
