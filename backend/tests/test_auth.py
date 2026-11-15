import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app as lab  # noqa: E402


@pytest.fixture(autouse=True)
def isolated_db(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "lab.db"))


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
    me = client.get("/api/me").json()
    assert (me["discord_id"], me["name"], me["avatar"], me["role"]) == ("111", "Fabi", "h", "ADMIN")


def test_cargo_da_equipe_entra(client, monkeypatch):
    fake_discord(monkeypatch, "222", ["999"])
    state = start(client)
    client.get(f"/auth/callback?code=abc&state={state}")
    assert client.get("/api/me").json()["role"] == "MEMBER"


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


def test_login_sem_credenciais_do_discord_volta_para_a_tela_de_login(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "x" * 40)
    monkeypatch.delenv("DISCORD_CLIENT_ID", raising=False)
    monkeypatch.delenv("DISCORD_CLIENT_SECRET", raising=False)
    c = TestClient(lab.create_app(), follow_redirects=False)
    r = c.get("/auth/login")
    assert r.status_code == 303 and r.headers["location"] == "/?erro=config"


def test_secret_key_curta_derruba_o_app(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "curta")
    with pytest.raises(RuntimeError):
        lab.create_app()



def login_as(client, monkeypatch, uid="111"):
    fake_discord(monkeypatch, uid, [])
    client.get(f"/auth/callback?code=abc&state={start(client)}")


def test_logout_revoga_a_sessao_no_servidor(client, monkeypatch):
    login_as(client, monkeypatch)
    sid = client.cookies.get("lab_sid")
    client.post("/auth/logout")
    client.cookies.set("lab_sid", sid)  # cookie roubado/antigo não vale mais
    assert client.get("/api/me").status_code == 401


def test_cookie_forjado_e_recusado(client):
    client.cookies.set("lab_sid", "qualquer-coisa")
    assert client.get("/api/me").status_code == 401


def test_sessao_expirada_e_recusada(client, monkeypatch):
    login_as(client, monkeypatch)
    import sqlite3
    con = sqlite3.connect(os.environ["DATABASE_PATH"])
    con.execute("update sessions set expires_at = '2000-01-01 00:00:00'")
    con.commit()
    con.close()
    assert client.get("/api/me").status_code == 401


def test_so_o_hash_do_token_vai_para_o_banco(client, monkeypatch):
    import sqlite3
    login_as(client, monkeypatch)
    con = sqlite3.connect(os.environ["DATABASE_PATH"])
    stored = con.execute("select token_hash from sessions").fetchone()[0]
    con.close()
    assert stored != client.cookies.get("lab_sid") and len(stored) == 64


def test_relogin_nao_duplica_usuario(client, monkeypatch):
    import sqlite3
    login_as(client, monkeypatch)
    login_as(client, monkeypatch)
    con = sqlite3.connect(os.environ["DATABASE_PATH"])
    assert con.execute("select count(*) from users").fetchone()[0] == 1
    con.close()


def test_headers_de_seguranca(client):
    r = client.get("/api/me")
    assert "script-src 'self'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"


def test_post_de_outra_origem_e_recusado(client):
    assert client.post("/auth/logout", headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/auth/logout", headers={"origin": "http://localhost:5174"}).status_code == 200


def test_rate_limit_nas_rotas_de_auth(client):
    last = [client.get("/auth/callback") for _ in range(35)][-1]
    assert last.status_code == 303 and last.headers["location"] == "/?erro=limite"
    assert client.post("/auth/logout").status_code == 429  # fora de navegação continua JSON


def test_usuario_nega_no_discord_volta_para_login_com_erro(client):
    state = start(client)
    r = client.get(f"/auth/callback?error=access_denied&state={state}")
    assert r.headers["location"] == "/?erro=login"
    assert client.get("/api/me").status_code == 401


def test_falha_de_rede_no_discord_nao_cria_sessao(client, monkeypatch):
    import httpx

    def boom(settings, code):
        raise httpx.ConnectError("discord fora do ar")

    monkeypatch.setattr(lab, "discord_profile", boom)
    r = client.get(f"/auth/callback?code=abc&state={start(client)}")
    assert r.headers["location"] == "/?erro=login"
    assert client.get("/api/me").status_code == 401


def test_discord_responde_erro_http_no_token(client, monkeypatch):
    import httpx

    def recusa(settings, code):
        raise httpx.HTTPStatusError("429", request=httpx.Request("POST", "http://x"), response=httpx.Response(429))

    monkeypatch.setattr(lab, "discord_profile", recusa)
    r = client.get(f"/auth/callback?code=abc&state={start(client)}")
    assert r.headers["location"] == "/?erro=login"


def test_login_negado_registra_o_id_no_log(client, monkeypatch, caplog):
    import logging

    fake_discord(monkeypatch, "333", [])
    with caplog.at_level(logging.WARNING, logger="uvicorn.error"):
        client.get(f"/auth/callback?code=abc&state={start(client)}")
    assert "discord_id=333" in caplog.text
