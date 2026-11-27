"""Infrastructure (monitores, uptime, incidentes, heartbeat), releases/deploys e o Command Center."""
import asyncio
import socket
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from test_projects import admin, app, env, lab, login, manager, member  # noqa: F401  (fixtures)

import monitor
from models import Monitor, MonitorCheck, now

PUBLIC = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]


@pytest.fixture
def dns(monkeypatch):
    """DNS falso: todo host resolve para um IP público, exceto os que o teste mapear."""
    table: dict[str, str] = {}

    def fake(host, port, *a, **k):
        ip = table.get(host, "93.184.216.34")
        fam = socket.AF_INET6 if ":" in ip else socket.AF_INET
        return [(fam, socket.SOCK_STREAM, 6, "", (ip, port))]

    monkeypatch.setattr(monitor.socket, "getaddrinfo", fake)
    return table


@pytest.fixture
def probes(monkeypatch):
    """Resultado das checagens HTTP por URL (padrão: no ar em 120 ms)."""
    results: dict[str, tuple] = {}

    async def fake(url):
        return results.get(url, (True, 200, 120, ""))

    monkeypatch.setattr(monitor, "probe", fake)
    import routes_infra

    monkeypatch.setattr(routes_infra, "probe", fake)
    return results


def tick(app):
    asyncio.run(monitor.tick(app.state.Sessions))


def acts(c, **q):
    return [(a["action"], a["subject"]) for a in c.get("/api/activity", params=q).json()]


# ── SSRF ──

@pytest.mark.parametrize("url,ip", [
    ("ftp://site.com/", None),
    ("http://user:senha@site.com/", None),
    ("http://site.com:8080/", None),
    ("http://site.com:99999/", None),
    ("http://interno.local/", "127.0.0.1"),
    ("http://interno.local/", "10.0.0.5"),
    ("http://interno.local/", "192.168.1.10"),
    ("http://metadata.local/", "169.254.169.254"),
    ("http://interno.local/", "::1"),
    ("http://interno.local/", "::ffff:127.0.0.1"),
    ("http://interno.local/", "100.64.0.1"),
])
def test_ssrf_recusa_rede_interna_e_url_estranha(dns, url, ip):
    if ip:
        dns["interno.local"] = dns["metadata.local"] = ip
    with pytest.raises(monitor.Blocked):
        monitor.check_target(url)


def test_url_publica_passa(dns):
    monitor.check_target("https://axolotlbr.com.br/")
    monitor.check_target("http://axolotlbr.com.br:80/status")


def test_probe_bloqueado_nao_faz_requisicao(dns):
    dns["interno.local"] = "127.0.0.1"
    ok, code, ms, err = asyncio.run(monitor.probe("http://interno.local/"))
    assert (ok, code, ms) == (False, None, None) and "interna" in err


# ── cadastro e permissões ──

def test_so_admin_cadastra_e_todos_veem(dns, admin, manager, member):
    body = {"name": "Site", "kind": "HTTP", "url": "https://axolotlbr.com.br/", "interval_s": 60}
    assert member.post("/api/infra/monitors", json=body).status_code == 403
    assert manager.post("/api/infra/monitors", json=body).status_code == 403
    m = admin.post("/api/infra/monitors", json=body)
    assert m.status_code == 201 and m.json()["status"] == "UNKNOWN" and "heartbeat_url" not in m.json()
    data = member.get("/api/infra").json()
    assert [x["name"] for x in data["monitors"]] == ["Site"] and data["summary"]["unknown"] == 1
    assert ("infra.added", "Site") in acts(member)


def test_cadastro_valida_url_e_tipo(dns, admin):
    dns["interno.local"] = "10.1.2.3"
    r = admin.post("/api/infra/monitors", json={"name": "X", "url": "http://interno.local/"})
    assert r.status_code == 422 and "interna" in r.json()["detail"]
    assert admin.post("/api/infra/monitors", json={"name": "X", "kind": "HTTP"}).status_code == 422
    assert admin.post("/api/infra/monitors", json={"name": "X", "kind": "HEARTBEAT", "url": "https://a.com/"}).status_code == 422
    assert admin.post("/api/infra/monitors", json={"name": "X", "url": "https://a.com/", "interval_s": 5}).status_code == 422
    assert admin.post("/api/infra/monitors", json={"name": "X", "url": "https://a.com/", "headers": {}}).status_code == 422


# ── status, incidentes e alerta ──

def test_duas_falhas_derrubam_e_a_volta_fecha_o_incidente(app, dns, probes, admin, member, monkeypatch):
    sent = []

    async def fake_notify(url, change, name, cause):
        sent.append((change, name, cause))

    monkeypatch.setattr(monitor, "notify", fake_notify)
    url = "https://alt.axolotlbr.com.br/"
    mid = admin.post("/api/infra/monitors", json={"name": "ALT", "url": url, "interval_s": 60}).json()["id"]
    probes[url] = (False, None, None, "sem resposta em 10 s")

    def run_at(minutes):  # avança o relógio do monitor sem esperar
        with app.state.Sessions() as dbs:
            m = dbs.get(Monitor, mid)
            m.last_check_at = now() - timedelta(minutes=minutes) if m.last_check_at else None
            dbs.commit()
        tick(app)

    run_at(0)
    assert member.get("/api/infra").json()["monitors"][0]["status"] == "UNKNOWN"  # 1 falha só: ainda não é queda
    tick(app)  # intervalo não venceu: não checa de novo
    with app.state.Sessions() as dbs:
        assert dbs.query(MonitorCheck).count() == 1
    run_at(2)
    m = member.get("/api/infra").json()["monitors"][0]
    assert m["status"] == "DOWN" and m["incident"]["cause"] == "sem resposta em 10 s"
    assert sent == [("down", "ALT", "sem resposta em 10 s")]
    probes[url] = (True, 200, 90, "")
    run_at(2)
    data = member.get("/api/infra").json()
    assert data["monitors"][0]["status"] == "UP" and data["monitors"][0]["incident"] is None
    assert data["incidents"][0]["ended_at"] and data["monitors"][0]["uptime"]["24h"] == pytest.approx(33.33, abs=0.01)
    assert sent[-1] == ("up", "ALT", "")
    assert [a for a, _ in acts(member, group="ops")][:2] == ["infra.up", "infra.down"]
    assert acts(member, actor="system")[0] == ("infra.up", "ALT")  # o Lab é quem registra a queda e a volta


def test_checar_agora_e_pausar(dns, probes, admin, manager):
    mid = admin.post("/api/infra/monitors", json={"name": "Site", "url": "https://axolotlbr.com.br/"}).json()["id"]
    assert manager.post(f"/api/infra/monitors/{mid}/check").status_code == 403
    r = admin.post(f"/api/infra/monitors/{mid}/check").json()
    assert r["status"] == "UP" and r["last_latency_ms"] == 120
    assert admin.patch(f"/api/infra/monitors/{mid}", json={"paused": True}).json()["status"] == "PAUSED"
    assert admin.delete(f"/api/infra/monitors/{mid}").status_code == 204
    assert admin.get("/api/infra").json()["monitors"] == []


# ── heartbeat ──

def test_heartbeat_liga_e_o_silencio_derruba(app, admin, member):
    r = admin.post("/api/infra/monitors", json={"name": "ALT (bot)", "kind": "HEARTBEAT", "interval_s": 60}).json()
    url = r["heartbeat_url"]
    path = url.split("http://localhost:5174")[1]
    assert path.startswith("/hooks/heartbeat/") and r["url"] is None
    assert "heartbeat_url" not in member.get("/api/infra").json()["monitors"][0]  # o link só aparece uma vez
    hook = TestClient(app)  # sem login: é o bot chamando
    assert hook.post(path).json() == {"ok": True} and hook.get(path).status_code == 200
    assert hook.post("/hooks/heartbeat/errado").status_code == 404
    assert member.get("/api/infra").json()["monitors"][0]["status"] == "UP"
    with app.state.Sessions() as dbs:  # bot sumiu há 10 min
        m = dbs.get(Monitor, r["id"])
        m.last_ok_at = m.last_check_at = sumiu = now() - timedelta(minutes=10)
        dbs.commit()
    tick(app)
    with app.state.Sessions() as dbs:
        m = dbs.get(Monitor, r["id"])
        m.last_check_at = now() - timedelta(minutes=2)
        dbs.commit()
    tick(app)
    m = member.get("/api/infra").json()["monitors"][0]
    assert m["status"] == "DOWN" and m["incident"]["cause"] == f"sem sinal desde {sumiu.astimezone(monitor.BRT):%d/%m às %H:%M}"
    novo = admin.post(f"/api/infra/monitors/{r['id']}/token").json()["heartbeat_url"].split("http://localhost:5174")[1]
    assert hook.post(path).status_code == 404 and hook.post(novo).status_code == 200  # link antigo para de valer
    assert member.get("/api/infra").json()["monitors"][0]["status"] == "UP"


def test_uptime_e_barras_de_24h(app, dns, admin):
    mid = admin.post("/api/infra/monitors", json={"name": "Site", "url": "https://a.com/"}).json()["id"]
    with app.state.Sessions() as dbs:
        for minutes, ok in ((30, True), (90, True), (150, True), (200, False), (60 * 26, False)):
            dbs.add(MonitorCheck(monitor_id=mid, at=now() - timedelta(minutes=minutes), ok=ok, error=""))
        dbs.commit()
    m = admin.get("/api/infra").json()["monitors"][0]
    assert m["uptime"]["24h"] == 75.0 and m["uptime"]["7d"] == 60.0
    assert m["bars"][-1] == 1.0 and m["bars"][0] is None and len(m["bars"]) == 24


# ── releases e deploys ──

@pytest.fixture
def projeto(manager):
    manager.post("/api/projects", json={"name": "ALT Bot"})
    return "alt-bot"


def test_releases_por_projeto(projeto, manager, member):
    body = {"version": "v1.4.0", "title": "Ranking novo", "notes": "Comando /rank com página"}
    assert member.post(f"/api/projects/{projeto}/releases", json=body).status_code == 403
    r = manager.post(f"/api/projects/{projeto}/releases", json=body)
    assert r.status_code == 201 and r.json()["kind"] == "RELEASE" and r.json()["created_by"]["name"] == "User 222"
    manager.post(f"/api/projects/{projeto}/releases", json={"version": "v1.4.0", "kind": "DEPLOY", "environment": "produção"})
    assert [x["kind"] for x in member.get("/api/releases", params={"project": projeto}).json()] == ["DEPLOY", "RELEASE"]
    assert acts(member, group="ops")[0] == ("release.deployed", "ALT Bot v1.4.0")
    o = member.get("/api/overview").json()
    assert o["shipped_7d"] == 2 and o["releases"][0]["version"] == "v1.4.0"
    rid = member.get("/api/releases").json()[0]["id"]
    assert member.delete(f"/api/releases/{rid}").status_code == 403
    assert manager.delete(f"/api/releases/{rid}").status_code == 204
    manager.patch(f"/api/projects/{projeto}", json={"status": "ARCHIVED"})
    assert manager.post(f"/api/projects/{projeto}/releases", json=body).status_code == 409


def test_gancho_de_deploy_exige_token(app, projeto, member, monkeypatch):
    hook = TestClient(app)
    body = {"project": projeto, "version": "v2.0.0"}
    assert hook.post("/hooks/deploy", json=body, headers={"Authorization": "Bearer x"}).status_code == 401  # desligado
    app.state.settings.ingest_token = "segredo-do-n8n-123"
    assert hook.post("/hooks/deploy", json=body, headers={"Authorization": "Bearer errado"}).status_code == 401
    ok = hook.post("/hooks/deploy", json=body, headers={"Authorization": "Bearer segredo-do-n8n-123"})
    assert ok.status_code == 201 and ok.json()["source"] == "api" and ok.json()["environment"] == "produção"
    bad = hook.post("/hooks/deploy", json=body | {"project": "nao-existe"}, headers={"Authorization": "Bearer segredo-do-n8n-123"})
    assert bad.status_code == 404
    assert hook.post("/hooks/deploy", json=body | {"extra": 1}, headers={"Authorization": "Bearer segredo-do-n8n-123"}).status_code == 422
    assert acts(member, actor="system")[0] == ("release.deployed", "ALT Bot v2.0.0")


# ── Command Center ──

def test_command_center_junta_servicos_e_atencao(app, dns, probes, admin):
    admin.post("/api/infra/monitors", json={"name": "Site", "url": "https://a.com/"})
    tick(app)
    o = admin.get("/api/overview").json()
    assert o["infra"]["summary"] == {"total": 1, "up": 1, "down": 0, "unknown": 0, "paused": 0}
    assert set(o["attention"]) == {"late_tasks", "late_total", "urgent", "late_projects"}


def test_heartbeat_que_nunca_mandou_sinal():
    assert monitor.silence(Monitor(name="ALT", kind="HEARTBEAT", interval_s=60)) == "nenhum sinal desde o cadastro"
