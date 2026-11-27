"""Infrastructure: monitores dos serviços do ecossistema (site, bot, API, servidores).

HTTP: o Lab chama a URL de tempos em tempos. HEARTBEAT: o serviço (bot, cron, servidor) chama
/hooks/heartbeat/<token>; se o sinal some por mais de 1,5 intervalo, conta falha.
Um loop no próprio processo (a ShardCloud roda uma instância só) acorda a cada 30 s e checa quem venceu o intervalo.
Duas falhas seguidas derrubam o status e abrem um incidente; o primeiro sucesso fecha. Queda e volta vão para o
histórico (Activity) e, com LAB_ALERT_WEBHOOK definido, para o Discord ou o n8n.

SSRF (o servidor faz requisição para uma URL cadastrada): só ADMIN cadastra; só http/https nas portas 80/443 e sem
usuário na URL; o host não pode resolver para rede interna (checado no cadastro e antes de cada checagem); redirect
não é seguido; o corpo da resposta nunca é lido nem mostrado, só o código e o tempo.
"""
import asyncio
import ipaddress
import logging
import socket
import time
from datetime import datetime, timedelta
from urllib.parse import urlsplit

import httpx
from sqlalchemy import delete, select

from activity import log
from deps import aware
from models import Incident, Monitor, MonitorCheck, now
from routes_community import BRT

TICK = 30
FAILS_TO_DOWN = 2
TIMEOUT = 10
KEEP_DAYS = 35
GRACE = 1.5  # heartbeat: atraso de meio intervalo ainda é tolerado
UA = {"User-Agent": "AxolotlLab-Monitor/1.0"}
LOG = logging.getLogger("uvicorn.error")


class Blocked(ValueError):
    pass


def check_target(url: str) -> None:
    """Recusa a URL que faria o Lab falar com a rede interna dele (SSRF). Faz DNS: chamar fora do event loop."""
    p = urlsplit(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise Blocked("use uma URL http:// ou https://")
    if p.username or p.password:
        raise Blocked("a URL não pode ter usuário ou senha")
    try:
        port = p.port
    except ValueError:
        raise Blocked("porta inválida") from None
    if port not in (None, 80, 443):
        raise Blocked("só as portas padrão (80 e 443)")
    try:
        infos = socket.getaddrinfo(p.hostname, port or (443 if p.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError):
        raise Blocked("o endereço não existe (DNS)") from None
    for *_, addr in infos:
        try:
            ip = ipaddress.ip_address(addr[0])
        except ValueError:
            raise Blocked("endereço de rede não reconhecido") from None
        if ip.version == 6 and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        if not ip.is_global:
            raise Blocked("endereço de rede interna não pode ser monitorado")


async def probe(url: str) -> tuple[bool, int | None, int | None, str]:
    """(ok, código HTTP, latência em ms, erro). 2xx e 3xx contam como no ar."""
    try:
        await asyncio.to_thread(check_target, url)
    except Blocked as e:
        return False, None, None, str(e)
    # shortcut: o httpx resolve o DNS de novo ao conectar (rebinding entre a checagem e a conexão); upgrade: conectar no IP checado
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False, headers=UA) as client:
            async with client.stream("GET", url) as r:
                code = r.status_code  # o corpo não é lido
    except httpx.TimeoutException:
        return False, None, None, f"sem resposta em {TIMEOUT} s"
    except httpx.HTTPError as e:
        return False, None, None, f"falha de conexão ({type(e).__name__})"
    ms = round((time.perf_counter() - t0) * 1000)
    return code < 400, code, ms, "" if code < 400 else f"HTTP {code}"


def open_incident(dbs, m: Monitor) -> Incident | None:
    return dbs.scalar(select(Incident).where(Incident.monitor_id == m.id, Incident.ended_at.is_(None)))


def record(dbs, m: Monitor, ok: bool, code: int | None, ms: int | None, error: str, at: datetime | None = None) -> str | None:
    """Grava a checagem e atualiza status e incidente. Devolve "down" ou "up" quando o serviço cai ou volta."""
    at = at or now()
    dbs.add(MonitorCheck(monitor_id=m.id, at=at, ok=ok, latency_ms=ms, code=code, error=error[:200]))
    m.last_check_at, m.last_latency_ms = at, ms
    if ok:
        was = m.status
        m.fails, m.last_ok_at, m.last_error, m.status = 0, at, "", "UP"
        if was != "DOWN":
            return None
        inc = open_incident(dbs, m)
        if inc:
            inc.ended_at = at
        down = int((at - aware(inc.started_at)).total_seconds()) if inc else None
        log(dbs, None, "infra.up", project=m.project, subject=m.name, detail={"down_s": down})
        return "up"
    m.fails += 1
    m.last_error = error[:200]
    if m.fails < FAILS_TO_DOWN or m.status == "DOWN":
        return None
    m.status = "DOWN"
    dbs.add(Incident(monitor_id=m.id, started_at=at, cause=error[:200]))
    log(dbs, None, "infra.down", project=m.project, subject=m.name, detail={"cause": error[:200]})
    return "down"


def due(m: Monitor, at: datetime) -> bool:
    if m.paused:
        return False
    every = timedelta(seconds=m.interval_s)
    checked = aware(m.last_check_at) if m.last_check_at else None
    if m.kind == "HEARTBEAT":  # sem sinal dentro do intervalo + folga: uma falha por intervalo
        late = at - aware(m.last_ok_at or m.created_at) > every * GRACE
        return late and (checked is None or at - checked >= every)
    return checked is None or at - checked >= every


def silence(m: Monitor) -> str:
    # o motivo fica gravado no incidente: "desde <hora>" continua verdadeiro enquanto durar a queda
    if m.last_ok_at is None:
        return "nenhum sinal desde o cadastro"
    return f"sem sinal desde {aware(m.last_ok_at).astimezone(BRT):%d/%m às %H:%M}"


async def notify(url: str, change: str, name: str, cause: str) -> None:
    """Avisa fora do Lab (Discord ou n8n). A URL vem do ambiente (LAB_ALERT_WEBHOOK), nunca do usuário."""
    if not url:
        return
    text = f"[Axolotl Lab] {name} " + (f"fora do ar: {cause}" if change == "down" else "voltou ao ar")
    discord = "discord.com/api/webhooks/" in url or "discordapp.com/api/webhooks/" in url
    body = {"content": text} if discord else {"content": text, "event": f"infra.{change}", "service": name, "cause": cause}
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            (await client.post(url, json=body)).raise_for_status()
    except httpx.HTTPError as e:
        LOG.warning("monitor: alerta não enviado (%s)", type(e).__name__)


_last_prune: list[datetime] = []


def prune(dbs, at: datetime) -> None:
    if _last_prune and at - _last_prune[0] < timedelta(hours=1):
        return
    _last_prune[:] = [at]
    dbs.execute(delete(MonitorCheck).where(MonitorCheck.at < at - timedelta(days=KEEP_DAYS)))


async def tick(Sessions, webhook: str = "") -> None:
    at = now()
    with Sessions() as dbs:
        todo = [(m.id, m.kind, m.url) for m in dbs.scalars(select(Monitor)) if due(m, at)]
    gate = asyncio.Semaphore(5)

    async def check(kind: str, url: str | None):
        if kind == "HEARTBEAT":
            return None  # a falha do heartbeat é o silêncio; a mensagem sai na gravação
        async with gate:
            return await probe(url or "")

    results = await asyncio.gather(*(check(k, u) for _, k, u in todo))
    alerts = []
    with Sessions() as dbs:
        for (mid, kind, _), res in zip(todo, results):
            m = dbs.get(Monitor, mid)
            if m is None or m.paused:
                continue
            res = res or (False, None, None, silence(m))
            change = record(dbs, m, *res, at=at)
            if change:
                alerts.append((change, m.name, res[3]))
        prune(dbs, at)
        dbs.commit()
    for change, name, cause in alerts:
        await notify(webhook, change, name, cause)


async def run(app) -> None:
    """Loop do monitor. Nunca derruba o Lab: erro numa rodada vai para o log e a próxima segue."""
    while True:
        await asyncio.sleep(TICK)
        try:
            await tick(app.state.Sessions, app.state.settings.alert_webhook)
        except Exception:  # noqa: BLE001
            LOG.exception("monitor: falha na rodada")
