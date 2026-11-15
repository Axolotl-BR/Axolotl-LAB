import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app as lab  # noqa: E402


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "x" * 40)
    monkeypatch.setenv("DISCORD_CLIENT_ID", "123")
    monkeypatch.setenv("DISCORD_CLIENT_SECRET", "segredo")
    monkeypatch.setenv("LAB_ALLOWED_IDS", "111")
    monkeypatch.setenv("LAB_ALLOWED_ROLE_IDS", "999")
    return TestClient(lab.create_app(), follow_redirects=False)


def fake_discord(monkeypatch, user_id, roles):
    monkeypatch.setattr(
        lab,
        "discord_profile",
        lambda settings, code: ({"id": user_id, "username": "u", "global_name": "Fabi", "avatar": "h"}, roles),
    )


def start(client):
    """Faz o /auth/login e devolve o state que ficou na sessão."""
    r = client.get("/auth/login")
    assert r.status_code == 307
    assert "discord.com/api/v10/oauth2/authorize" in r.headers["location"]
    return r.headers["location"].split("state=")[1].split("&")[0]


def test_me_sem_login_da_401(client):
    assert client.get("/api/me").status_code == 401


def test_login_pede_os_escopos_certos(client):
    loc = client.get("/auth/login").headers["location"]
    assert "scope=identify+guilds.members.read" in loc
    assert "redirect_uri=http%3A%2F%2Flocalhost%3A5174%2Fauth%2Fcallback" in loc


def test_membro_da_lista_de_ids_entra(client, monkeypatch):
    fake_discord(monkeypatch, "111", [])
    state = start(client)
    r = client.get(f"/auth/callback?code=abc&state={state}")
    assert r.headers["location"] == "/"
    assert client.get("/api/me").json() == {"id": "111", "name": "Fabi", "avatar": "h"}


def test_cargo_da_equipe_entra(client, monkeypatch):
    fake_discord(monkeypatch, "222", ["999"])
    state = start(client)
    client.get(f"/auth/callback?code=abc&state={state}")
    assert client.get("/api/me").status_code == 200


def test_quem_nao_e_da_equipe_nao_entra(client, monkeypatch):
    fake_discord(monkeypatch, "333", ["555"])
    state = start(client)
    r = client.get(f"/auth/callback?code=abc&state={state}")
    assert r.headers["location"] == "/?erro=sem_acesso"
    assert client.get("/api/me").status_code == 401


def test_state_errado_e_recusado(client, monkeypatch):
    fake_discord(monkeypatch, "111", [])
    start(client)
    r = client.get("/auth/callback?code=abc&state=forjado")
    assert r.headers["location"] == "/?erro=login"
    assert client.get("/api/me").status_code == 401


def test_callback_sem_passar_pelo_login_e_recusado(client, monkeypatch):
    fake_discord(monkeypatch, "111", [])
    r = client.get("/auth/callback?code=abc&state=qualquer")
    assert r.headers["location"] == "/?erro=login"


def test_state_so_vale_uma_vez(client, monkeypatch):
    fake_discord(monkeypatch, "333", [])
    state = start(client)
    client.get(f"/auth/callback?code=abc&state={state}")
    r = client.get(f"/auth/callback?code=abc&state={state}")
    assert r.headers["location"] == "/?erro=login"


def test_logout_limpa_a_sessao(client, monkeypatch):
    fake_discord(monkeypatch, "111", [])
    state = start(client)
    client.get(f"/auth/callback?code=abc&state={state}")
    assert client.post("/auth/logout").status_code == 200
    assert client.get("/api/me").status_code == 401


def test_sem_listas_configuradas_ninguem_entra(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "x" * 40)
    monkeypatch.delenv("LAB_ALLOWED_IDS", raising=False)
    monkeypatch.delenv("LAB_ALLOWED_ROLE_IDS", raising=False)
    s = lab.Settings()
    assert lab.is_team(s, "111", ["999"]) is False


def test_login_sem_credenciais_do_discord_da_503(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "x" * 40)
    monkeypatch.delenv("DISCORD_CLIENT_ID", raising=False)
    monkeypatch.delenv("DISCORD_CLIENT_SECRET", raising=False)
    c = TestClient(lab.create_app(), follow_redirects=False)
    assert c.get("/auth/login").status_code == 503


def test_secret_key_curta_derruba_o_app(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "curta")
    with pytest.raises(RuntimeError):
        lab.create_app()

