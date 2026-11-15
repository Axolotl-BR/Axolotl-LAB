"""Revalidação de acesso: perder a permissão derruba a sessão na hora, sem esperar a expiração."""
import os
import sqlite3
import sys
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import access  # noqa: E402
import app as lab  # noqa: E402


@pytest.fixture(autouse=True)
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "lab.db"))
    monkeypatch.setenv("SECRET_KEY", "x" * 40)
    monkeypatch.setenv("DISCORD_CLIENT_ID", "1")
    monkeypatch.setenv("DISCORD_CLIENT_SECRET", "s")
    monkeypatch.setenv("LAB_ALLOWED_IDS", "111")
    monkeypatch.setenv("LAB_ALLOWED_ROLE_IDS", "999")


def login(monkeypatch, uid, roles, bot=False):
    if bot:
        monkeypatch.setenv("DISCORD_BOT_TOKEN", "bot-token-de-teste")
    app = lab.create_app()
    c = TestClient(app, follow_redirects=False)
    monkeypatch.setattr(lab, "discord_profile", lambda s, code: ({"id": uid, "username": "u", "avatar": None}, roles))
    state = c.get("/auth/login").headers["location"].split("state=")[1].split("&")[0]
    c.get(f"/auth/callback?code=x&state={state}")
    assert c.get("/api/me").status_code == 200
    return c, app


def sql(query, *args):
    con = sqlite3.connect(os.environ["DATABASE_PATH"])
    out = con.execute(query, args).fetchall()
    con.commit()
    con.close()
    return out


def test_removido_de_allowed_ids_cai_na_proxima_requisicao(monkeypatch):
    c, app = login(monkeypatch, "111", [])
    app.state.settings.allowed_ids = set()  # equivale a tirar o ID do LAB_ALLOWED_IDS e reiniciar
    assert c.get("/api/me").status_code == 401
    assert sql("select count(*) from sessions") == [(0,)]  # todas as sessões da pessoa foram apagadas
    assert c.get("/api/projects").status_code == 401


def test_admin_sem_respaldo_na_lista_e_rebaixado(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"])  # entra por cargo, não por ID
    sql("update users set role='ADMIN' where discord_id='222'")
    assert c.get("/api/me").json()["role"] == "MEMBER"
    assert sql("select role from users where discord_id='222'") == [("MEMBER",)]
    assert c.get("/api/admin/backup").status_code == 403


def test_admin_da_lista_continua_admin(monkeypatch):
    c, _ = login(monkeypatch, "111", [])
    assert c.get("/api/me").json()["role"] == "ADMIN"


def test_manager_por_cargo_nao_e_rebaixado(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"])
    sql("update users set role='MANAGER' where discord_id='222'")
    assert c.get("/api/me").json()["role"] == "MANAGER"


def test_sessao_dura_um_dia(monkeypatch):
    login(monkeypatch, "111", [])
    (exp,) = sql("select (julianday(expires_at) - julianday(created_at)) from sessions")[0]
    assert 0.99 < exp < 1.01


# ── sincronização de cargos com o Discord (só com DISCORD_BOT_TOKEN) ──


def stale():
    sql("update users set roles_checked_at='2000-01-01 00:00:00'")


def test_cargo_removido_no_discord_derruba_o_acesso(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"], bot=True)
    monkeypatch.setattr(access, "discord_member_roles", lambda cfg, uid: [])  # perdeu o cargo
    stale()
    assert c.get("/api/me").status_code == 401
    assert sql("select count(*) from sessions") == [(0,)]


def test_cargo_mantido_no_discord_segue_com_acesso(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"], bot=True)
    monkeypatch.setattr(access, "discord_member_roles", lambda cfg, uid: ["999", "1"])
    stale()
    assert c.get("/api/me").status_code == 200
    assert sql("select discord_roles from users where discord_id='222'") == [('["999", "1"]',)]


def test_sync_respeita_o_intervalo_de_5_min(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"], bot=True)
    calls = []
    monkeypatch.setattr(access, "discord_member_roles", lambda cfg, uid: calls.append(uid) or ["999"])
    c.get("/api/me")
    c.get("/api/me")
    assert calls == []  # o login acabou de gravar os cargos: nada a reler
    stale()
    c.get("/api/me")
    c.get("/api/me")
    assert calls == ["222"]  # relê uma vez e volta a esperar


def test_discord_fora_do_ar_mantem_o_ultimo_valor_conhecido(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"], bot=True)

    def fora(cfg, uid):
        raise httpx.ConnectError("sem rede")

    monkeypatch.setattr(access, "discord_member_roles", fora)
    stale()
    assert c.get("/api/me").status_code == 200  # não trava a equipe por uma queda do Discord


def test_saiu_do_servidor_discord_404_perde_acesso(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"], bot=True)

    class R:
        status_code = 404

    monkeypatch.setattr(access.httpx, "get", lambda *a, **k: R())
    stale()
    assert c.get("/api/me").status_code == 401


def test_sem_token_de_bot_nao_chama_o_discord(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"])
    monkeypatch.setattr(access, "discord_member_roles", lambda *a: pytest.fail("não devia chamar"))
    stale()
    assert c.get("/api/me").status_code == 200


def test_token_do_bot_vai_no_header_certo(monkeypatch):
    c, _ = login(monkeypatch, "222", ["999"], bot=True)
    seen = {}

    class R:
        status_code = 200

        def raise_for_status(self):
            pass

        def json(self):
            return {"roles": ["999"]}

    def fake_get(url, headers=None, timeout=None):
        seen.update(url=url, auth=headers["Authorization"])
        return R()

    monkeypatch.setattr(access.httpx, "get", fake_get)
    stale()
    assert c.get("/api/me").status_code == 200
    assert seen["url"].endswith("/members/222") and seen["auth"] == "Bot bot-token-de-teste"


def test_token_do_bot_pode_vir_de_TOKEN(monkeypatch):
    monkeypatch.setenv("TOKEN", "token-do-env")
    monkeypatch.delenv("DISCORD_BOT_TOKEN", raising=False)
    assert lab.Settings().bot_token == "token-do-env"
