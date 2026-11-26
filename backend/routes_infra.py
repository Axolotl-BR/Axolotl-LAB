"""Infrastructure: serviços monitorados, uptime e incidentes. O motor está em monitor.py.

Ver: qualquer logado. Cadastrar, editar, pausar, remover e "checar agora": ADMIN (a URL é o que o servidor vai chamar).
/hooks/heartbeat/<token> é público de propósito (o bot chama sem login); só o hash do token fica no banco e o link
aparece uma vez, na criação ou quando um novo é gerado.
"""
import secrets
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import StringConstraints
from sqlalchemy import case, func, select

from activity import log
from deps import aware, current_user, get_db, require_admin, token_hash
from models import Incident, Monitor, MonitorCheck, User, now
from monitor import Blocked, check_target, notify, probe, record
from security import StrictModel

router = APIRouter(prefix="/api/infra", dependencies=[Depends(current_user)])
hooks = APIRouter(prefix="/hooks")

MAX_MONITORS = 30
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Url = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Interval = Literal[60, 300, 900, 3600]


class MonitorIn(StrictModel):
    name: Name
    kind: Literal["HTTP", "HEARTBEAT"] = "HTTP"
    url: Url | None = None
    interval_s: Interval = 300
    project: str | None = None  # slug


class MonitorPatch(StrictModel):
    name: Name | None = None
    url: Url | None = None
    interval_s: Interval | None = None
    project: str | None = None  # "" tira o projeto
    paused: bool | None = None


def valid_url(url: str) -> str:
    try:
        check_target(url)
    except Blocked as e:
        raise HTTPException(status_code=422, detail=str(e)) from None
    return url


def brief(p) -> dict | None:
    return p and {"slug": p.slug, "name": p.name, "icon": p.icon, "color": p.color}


def stats(dbs, ids: list[int]) -> dict[int, dict]:
    """Uptime de 24 h, 7 e 30 dias e 24 barras de uma hora (fração no ar; None = sem checagem)."""
    at = now()
    out = {i: {"uptime": {}, "bars": [None] * 24} for i in ids}
    if not ids:
        return out
    for key, days in (("24h", 1), ("7d", 7), ("30d", 30)):
        rows = dbs.execute(
            select(MonitorCheck.monitor_id, func.count(), func.sum(case((MonitorCheck.ok, 1), else_=0)))
            .where(MonitorCheck.monitor_id.in_(ids), MonitorCheck.at >= at - timedelta(days=days))
            .group_by(MonitorCheck.monitor_id)
        )
        for mid, total, ok in rows:
            out[mid]["uptime"][key] = round(100 * (ok or 0) / total, 2) if total else None
    start = at - timedelta(hours=24)
    hours: dict[tuple[int, int], list[int]] = {}
    for mid, when, ok in dbs.execute(
        select(MonitorCheck.monitor_id, MonitorCheck.at, MonitorCheck.ok).where(MonitorCheck.monitor_id.in_(ids), MonitorCheck.at >= start)
    ):
        h = min(23, int((aware(when) - start).total_seconds() // 3600))
        hours.setdefault((mid, h), []).append(1 if ok else 0)
    for (mid, h), oks in hours.items():
        out[mid]["bars"][h] = round(sum(oks) / len(oks), 3)
    return out


def monitor_out(dbs, m: Monitor, s: dict) -> dict:
    inc = dbs.scalar(select(Incident).where(Incident.monitor_id == m.id, Incident.ended_at.is_(None)))
    iso = lambda d: aware(d).isoformat() if d else None  # noqa: E731
    return {
        "id": m.id, "name": m.name, "kind": m.kind, "url": m.url if m.kind == "HTTP" else None,
        "interval_s": m.interval_s, "project": brief(m.project), "paused": m.paused,
        "status": "PAUSED" if m.paused else m.status, "last_check_at": iso(m.last_check_at), "last_ok_at": iso(m.last_ok_at),
        "last_latency_ms": m.last_latency_ms, "last_error": m.last_error,
        "uptime": {k: s["uptime"].get(k) for k in ("24h", "7d", "30d")}, "bars": s["bars"],
        "incident": inc and {"started_at": iso(inc.started_at), "cause": inc.cause},
    }


def incident_out(i: Incident) -> dict:
    end = aware(i.ended_at) if i.ended_at else None
    return {
        "id": i.id, "monitor": i.monitor.name, "project": brief(i.monitor.project), "cause": i.cause,
        "started_at": aware(i.started_at).isoformat(), "ended_at": end.isoformat() if end else None,
        "duration_s": int(((end or now()) - aware(i.started_at)).total_seconds()),
    }


def infra_summary(dbs) -> dict:
    """Usado aqui e no Command Center: lista dos serviços, contagem por status e incidentes abertos."""
    monitors = dbs.scalars(select(Monitor).order_by(Monitor.name)).all()
    s = stats(dbs, [m.id for m in monitors])
    rows = [monitor_out(dbs, m, s[m.id]) for m in monitors]
    count = lambda st: sum(r["status"] == st for r in rows)  # noqa: E731
    return {
        "monitors": rows,
        "summary": {"total": len(rows), "up": count("UP"), "down": count("DOWN"), "unknown": count("UNKNOWN"), "paused": count("PAUSED")},
    }


def get_monitor(dbs, monitor_id: int) -> Monitor:
    m = dbs.get(Monitor, monitor_id)
    if not m:
        raise HTTPException(status_code=404, detail="serviço não encontrado")
    return m


def project_of(dbs, slug: str | None):
    from routes_projects import get_project  # import tardio, como no resto do backend

    return get_project(dbs, slug) if slug else None


def heartbeat_link(request: Request, token: str) -> str:
    return f"{request.app.state.settings.public_url}/hooks/heartbeat/{token}"


@router.get("")
def infra(dbs=Depends(get_db)):
    data = infra_summary(dbs)
    recent = dbs.scalars(select(Incident).order_by(Incident.started_at.desc()).limit(20))
    return data | {"incidents": [incident_out(i) for i in recent]}


@router.post("/monitors", status_code=201)
def create_monitor(body: MonitorIn, request: Request, user: User = Depends(require_admin), dbs=Depends(get_db)):
    if dbs.scalar(select(func.count()).select_from(Monitor)) >= MAX_MONITORS:
        raise HTTPException(status_code=409, detail=f"limite de {MAX_MONITORS} serviços monitorados")
    if body.kind == "HTTP" and not body.url:
        raise HTTPException(status_code=422, detail="informe a URL que o Lab vai checar")
    if body.kind == "HEARTBEAT" and body.url:
        raise HTTPException(status_code=422, detail="heartbeat não tem URL: é o serviço que chama o Lab")
    m = Monitor(name=body.name, kind=body.kind, url=valid_url(body.url) if body.url else None, interval_s=body.interval_s,
                project=project_of(dbs, body.project), created_by_id=user.id, status="UNKNOWN", fails=0, last_error="")
    token = None
    if body.kind == "HEARTBEAT":
        token = secrets.token_urlsafe(24)
        m.token_hash = token_hash(token)
    dbs.add(m)
    log(dbs, user, "infra.added", project=m.project, subject=m.name, detail={"kind": m.kind})
    dbs.commit()
    out = monitor_out(dbs, m, stats(dbs, [m.id])[m.id])
    return out | ({"heartbeat_url": heartbeat_link(request, token)} if token else {})


@router.patch("/monitors/{monitor_id}")
def update_monitor(monitor_id: int, body: MonitorPatch, user: User = Depends(require_admin), dbs=Depends(get_db)):
    m = get_monitor(dbs, monitor_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("name"):
        m.name = data["name"]
    if data.get("url"):
        if m.kind != "HTTP":
            raise HTTPException(status_code=422, detail="heartbeat não tem URL")
        m.url = valid_url(data["url"])
    if data.get("interval_s"):
        m.interval_s = data["interval_s"]
    if "project" in data:
        m.project = project_of(dbs, data["project"] or None)
    if data.get("paused") is not None and data["paused"] != m.paused:
        m.paused = data["paused"]
        log(dbs, user, "infra.paused" if m.paused else "infra.resumed", project=m.project, subject=m.name)
    dbs.commit()
    return monitor_out(dbs, m, stats(dbs, [m.id])[m.id])


@router.post("/monitors/{monitor_id}/token")
def new_token(monitor_id: int, request: Request, user: User = Depends(require_admin), dbs=Depends(get_db)):
    m = get_monitor(dbs, monitor_id)
    if m.kind != "HEARTBEAT":
        raise HTTPException(status_code=409, detail="só heartbeat tem link")
    token = secrets.token_urlsafe(24)
    m.token_hash = token_hash(token)  # o link antigo para de valer na hora
    log(dbs, user, "infra.token", project=m.project, subject=m.name)
    dbs.commit()
    return {"heartbeat_url": heartbeat_link(request, token)}


@router.post("/monitors/{monitor_id}/check")
async def check_now(monitor_id: int, request: Request, background: BackgroundTasks, user: User = Depends(require_admin), dbs=Depends(get_db)):
    m = get_monitor(dbs, monitor_id)
    if m.kind != "HTTP":
        raise HTTPException(status_code=409, detail="heartbeat não se checa daqui: é o serviço que avisa o Lab")
    result = await probe(m.url or "")
    change = record(dbs, m, *result)
    dbs.commit()
    if change:
        background.add_task(notify, request.app.state.settings.alert_webhook, change, m.name, result[3])
    return monitor_out(dbs, m, stats(dbs, [m.id])[m.id])


@router.delete("/monitors/{monitor_id}", status_code=204)
def delete_monitor(monitor_id: int, user: User = Depends(require_admin), dbs=Depends(get_db)):
    m = get_monitor(dbs, monitor_id)
    log(dbs, user, "infra.removed", project=m.project, subject=m.name)
    dbs.delete(m)
    dbs.commit()
    return Response(status_code=204)


@hooks.api_route("/heartbeat/{token}", methods=["GET", "POST"])
def heartbeat(token: str, request: Request, background: BackgroundTasks, dbs=Depends(get_db)):
    m = dbs.scalar(select(Monitor).where(Monitor.token_hash == token_hash(token[:100]), Monitor.kind == "HEARTBEAT")) if len(token) <= 100 else None
    if not m:
        raise HTTPException(status_code=404, detail="heartbeat não encontrado")
    if not m.paused:
        change = record(dbs, m, True, None, None, "")
        dbs.commit()
        if change:
            background.add_task(notify, request.app.state.settings.alert_webhook, change, m.name, "")
    return {"ok": True}
