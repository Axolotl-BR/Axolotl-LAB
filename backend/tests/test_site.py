"""Site: o servidor do axolotl-br manda os totais do minuto; o Lab soma por dia e mostra 30 dias."""
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from test_projects import admin, app, env, login, member  # noqa: F401  (fixtures)

import routes_site
from models import SiteDay

AUTH = {"Authorization": "Bearer segredo-do-site-123"}
MINUTE = {
    "pageviews": 5, "sessions": 2, "discord_clicks": 1, "mobile": 1, "desktop": 1, "online": 3,
    "pages": {"/": 4, "/smp.html": 1},
    "sources": [{"source": "google", "sessions": 1}, {"source": "discord", "campaign": "volta-2026", "sessions": 1}],
}


@pytest.fixture
def site(app):
    app.state.settings.ingest_token = "segredo-do-site-123"
    return TestClient(app)


def test_gancho_exige_token(app):
    c = TestClient(app)
    assert c.post("/hooks/site", json=MINUTE).status_code == 401  # desligado sem a variável
    app.state.settings.ingest_token = "segredo-do-site-123"
    assert c.post("/hooks/site", json=MINUTE, headers={"Authorization": "Bearer x"}).status_code == 401


def test_sem_login_nao_le(app):
    assert TestClient(app).get("/api/site").status_code == 401


def test_soma_os_minutos_do_dia(site, member):
    assert member.get("/api/site").json()["updated_at"] is None  # o site ainda não mandou nada
    assert site.post("/hooks/site", json=MINUTE, headers=AUTH).json() == {"ok": True}
    site.post("/hooks/site", json=MINUTE | {"online": 7}, headers=AUTH)
    s = member.get("/api/site").json()
    assert s["today"] == {"pageviews": 10, "sessions": 4, "discord_clicks": 2} and s["week"]["pageviews"] == 10
    assert s["online"] == 7 and s["conversion"] == 0.5 and s["devices"] == {"mobile": 2, "desktop": 2}
    assert s["pages"] == [{"path": "/", "views": 8}, {"path": "/smp.html", "views": 2}]
    assert {"source": "discord", "campaign": "volta-2026", "sessions": 2} in s["sources"]
    assert len(s["days"]) == 30 and s["days"][-1]["pageviews"] == 10 and s["days"][0]["pageviews"] == 0


def test_online_some_quando_o_site_para_de_mandar(site, member, app):
    site.post("/hooks/site", json=MINUTE, headers=AUTH)
    with app.state.Sessions() as dbs:
        row = dbs.get(SiteDay, routes_site.today())
        row.updated_at -= timedelta(minutes=10)
        dbs.commit()
    assert member.get("/api/site").json()["online"] is None


@pytest.mark.parametrize("body", [
    {"pageviews": -1},
    {"pages": {"https://evil.com": 1}},
    {"pages": {"/<script>": 1}},
    {"sources": [{"source": "Google Ads!", "sessions": 1}]},
    {"ip": "1.2.3.4"},  # campo desconhecido é recusado: nada de identificador entrando pelo gancho
    {"pages": {f"/p{i}": 1 for i in range(101)}},
])
def test_envio_invalido_da_422(site, body):
    assert site.post("/hooks/site", json=body, headers=AUTH).status_code == 422
