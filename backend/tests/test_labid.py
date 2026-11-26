"""Lab ID: convite, login por senha, redefinição, desativação e as travas de papel."""
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from test_projects import admin, app, env, lab, login, manager, member  # noqa: F401  (fixtures)

import routes_labid


def token(url: str) -> str:
    return url.split("#/convite/")[1]


def invite(admin, **body):
    r = admin.post("/api/admin/invites", json=body)
    assert r.status_code == 201, r.text
    return token(r.json()["url"])


def signup(app, tok, **body):
    c = TestClient(app, follow_redirects=False)
    return c, c.post(f"/auth/invite/{tok}", json={"name": "Nova Pessoa", "password": "senha-forte-123", **body})


def test_hash_de_senha():
    h = routes_labid.hash_password("senha-forte-123")
    assert h.startswith("scrypt$") and "senha" not in h
    assert routes_labid.verify_password("senha-forte-123", h)
    assert not routes_labid.verify_password("senha-forte-124", h)
    assert not routes_labid.verify_password("x", "lixo")
    assert routes_labid.hash_password("a" * 10) != routes_labid.hash_password("a" * 10)  # sal aleatório


def test_convite_cria_conta_e_ja_entra(app, admin):
    tok = invite(admin, email="Nova@Axolotl.BR", role="MANAGER")
    assert TestClient(app).get(f"/auth/invite/{tok}").json() == {"kind": "INVITE", "role": "MANAGER", "email": "nova@axolotl.br", "name": None}
    c, r = signup(app, tok)
    assert r.status_code == 200
    me = c.get("/api/me").json()
    assert (me["name"], me["email"], me["role"], me["has_lab_id"], me["discord_id"]) == ("Nova Pessoa", "nova@axolotl.br", "MANAGER", True, None)
    # uso único
    assert signup(app, tok)[1].status_code == 410


def test_login_por_senha(app, admin):
    signup(app, invite(admin, email="a@b.co"))
    c = TestClient(app)
    assert c.post("/auth/password", json={"email": "a@b.co", "password": "errada-errada"}).status_code == 401
    assert c.post("/auth/password", json={"email": "x@b.co", "password": "senha-forte-123"}).status_code == 401
    assert c.post("/auth/password", json={"email": " A@B.CO ", "password": "senha-forte-123"}).status_code == 200
    assert c.get("/api/me").json()["role"] == "MEMBER"


def test_convite_sem_email_pede_email(app, admin):
    tok = invite(admin)
    assert signup(app, tok)[1].status_code == 422
    assert signup(app, tok, email="nao-e-email")[1].status_code == 422
    assert signup(app, tok, email="livre@b.co")[1].status_code == 200


def test_convite_com_email_nao_aceita_outro(app, admin):
    tok = invite(admin, email="certo@b.co")
    assert signup(app, tok, email="outro@b.co")[1].status_code == 422


@pytest.mark.parametrize("pw", ["curta", "x" * 129])
def test_senha_fora_do_tamanho(app, admin, pw):
    assert signup(app, invite(admin, email="a@b.co"), password=pw)[1].status_code == 422


def test_email_repetido(app, admin):
    signup(app, invite(admin, email="a@b.co"))
    assert admin.post("/api/admin/invites", json={"email": "a@b.co"}).status_code == 409
    assert signup(app, invite(admin), email="a@b.co")[1].status_code == 409


def test_convite_expirado(app, admin, monkeypatch):
    monkeypatch.setattr(routes_labid, "INVITE_DAYS", -1)
    assert signup(app, invite(admin, email="a@b.co"))[1].status_code == 410


def test_convite_nao_da_admin_e_so_admin_convida(admin, manager, member):
    assert admin.post("/api/admin/invites", json={"role": "ADMIN"}).status_code == 422
    assert manager.post("/api/admin/invites", json={}).status_code == 403
    assert member.post("/api/admin/invites", json={}).status_code == 403
    assert member.get("/api/admin/users").status_code == 403


def test_revogar_convite(app, admin):
    r = admin.post("/api/admin/invites", json={"email": "a@b.co"}).json()
    assert [i["email"] for i in admin.get("/api/admin/invites").json()] == ["a@b.co"]
    assert admin.delete(f"/api/admin/invites/{r['id']}").status_code == 204
    assert signup(app, token(r["url"]))[1].status_code == 410
    assert admin.get("/api/admin/invites").json() == []


def test_desativar_derruba_na_hora_e_bloqueia_login(app, admin):
    c, _ = signup(app, invite(admin, email="a@b.co"))
    uid = c.get("/api/me").json()["id"]
    assert admin.patch(f"/api/admin/users/{uid}", json={"active": False}).json()["active"] is False
    assert c.get("/api/me").status_code == 401
    assert TestClient(app).post("/auth/password", json={"email": "a@b.co", "password": "senha-forte-123"}).status_code == 401
    admin.patch(f"/api/admin/users/{uid}", json={"active": True})
    assert TestClient(app).post("/auth/password", json={"email": "a@b.co", "password": "senha-forte-123"}).status_code == 200


def test_desativar_conta_discord_tambem_vale(app, admin, member, monkeypatch):
    uid = member.get("/api/me").json()["id"]
    admin.patch(f"/api/admin/users/{uid}", json={"active": False})
    assert member.get("/api/me").status_code == 401
    # e não entra de novo pelo Discord
    c = login(app, monkeypatch, "333", ["999"])
    assert c.get("/api/me").status_code == 401


def test_admin_nao_mexe_em_admin_nem_em_si(admin):
    me = admin.get("/api/me").json()["id"]
    assert admin.patch(f"/api/admin/users/{me}", json={"active": False}).status_code == 403
    assert admin.post(f"/api/admin/users/{me}/reset").status_code == 403


def test_redefinicao_troca_senha_e_derruba_sessoes(app, admin):
    c, _ = signup(app, invite(admin, email="a@b.co"))
    uid = c.get("/api/me").json()["id"]
    url = admin.post(f"/api/admin/users/{uid}/reset").json()["url"]
    info = TestClient(app).get(f"/auth/invite/{token(url)}").json()
    assert (info["kind"], info["email"], info["name"]) == ("RESET", "a@b.co", "Nova Pessoa")
    c2, r = signup(app, token(url), password="outra-senha-456", name=None)
    assert r.status_code == 200
    assert c.get("/api/me").status_code == 401  # sessão antiga caiu
    assert c2.get("/api/me").json()["id"] == uid
    t = TestClient(app)
    assert t.post("/auth/password", json={"email": "a@b.co", "password": "senha-forte-123"}).status_code == 401
    assert t.post("/auth/password", json={"email": "a@b.co", "password": "outra-senha-456"}).status_code == 200


def test_meu_lab_id_para_conta_do_discord(app, admin):
    r = admin.put("/api/me/lab-id", json={"email": "dono@axolotl.br", "password": "senha-do-dono-1"})
    assert r.status_code == 200
    c = TestClient(app)
    assert c.post("/auth/password", json={"email": "dono@axolotl.br", "password": "senha-do-dono-1"}).status_code == 200
    assert c.get("/api/me").json()["role"] == "ADMIN"  # continua admin: vem do LAB_ALLOWED_IDS
    # trocar exige a senha atual
    assert admin.put("/api/me/lab-id", json={"email": "dono@axolotl.br", "password": "nova-senha-2222"}).status_code == 403
    assert admin.put("/api/me/lab-id", json={"email": "dono@axolotl.br", "password": "nova-senha-2222", "current_password": "senha-do-dono-1"}).status_code == 200


def test_role_no_corpo_e_recusado(app, admin):
    # mass assignment: campo que a rota não conhece dá 422 (antes era ignorado em silêncio)
    tok = invite(admin, email="a@b.co")
    c, r = signup(app, tok, role="ADMIN")
    assert r.status_code == 422 and c.get("/api/me").status_code == 401
    c, r = signup(app, tok)  # o convite não foi gasto
    assert r.status_code == 200
    r = c.put("/api/me/lab-id", json={"email": "a@b.co", "password": "senha-forte-999", "current_password": "senha-forte-123", "role": "ADMIN"})
    assert r.status_code == 422
    assert c.get("/api/me").json()["role"] == "MEMBER"


def test_lista_de_pessoas(admin, member):
    rows = admin.get("/api/admin/users").json()
    assert {r["name"] for r in rows} == {"User 111", "User 333"}
    assert all("password_hash" not in r for r in rows)


def test_csrf_no_login_por_senha(app):
    r = TestClient(app).post("/auth/password", json={"email": "a@b.co", "password": "x"}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403


def test_link_expira_em_24h_na_redefinicao():
    assert routes_labid.RESET_HOURS == 24 and timedelta(days=routes_labid.INVITE_DAYS) == timedelta(days=7)


def test_admin_link_sem_discord(app, monkeypatch):
    import lab_admin

    url = lab_admin.admin_link()  # LAB_ALLOWED_IDS=111 nos testes
    tok = token(url)
    info = TestClient(app).get(f"/auth/invite/{tok}").json()
    assert (info["kind"], info["email"]) == ("RESET", None)
    c = TestClient(app)
    assert c.post(f"/auth/invite/{tok}", json={"password": "senha-do-dono-1"}).status_code == 422  # falta e-mail
    assert c.post(f"/auth/invite/{tok}", json={"password": "senha-do-dono-1", "email": "dono@axolotl.br"}).status_code == 200
    me = c.get("/api/me").json()
    assert (me["role"], me["discord_id"], me["email"], me["has_lab_id"]) == ("ADMIN", "111", "dono@axolotl.br", True)
    t = TestClient(app)
    assert t.post("/auth/password", json={"email": "dono@axolotl.br", "password": "senha-do-dono-1"}).status_code == 200


def test_admin_link_recusa_id_fora_da_lista(app):
    import lab_admin

    with pytest.raises(SystemExit):
        lab_admin.admin_link("999999")


def test_admin_link_reaproveita_conta_do_discord(app, admin):
    import lab_admin

    uid = admin.get("/api/me").json()["id"]
    c = TestClient(app)
    c.post(f"/auth/invite/{token(lab_admin.admin_link())}", json={"password": "senha-do-dono-1", "email": "dono@axolotl.br"})
    assert c.get("/api/me").json()["id"] == uid


# ── endurecimento ──

def test_limite_de_tentativas_por_email(app, admin):
    signup(app, invite(admin, email="a@b.co"))
    for _ in range(routes_labid.LOGIN_TRIES):
        TestClient(app).post("/auth/password", json={"email": "a@b.co", "password": "errada-errada"})
    # estourou: nem a senha certa passa até a janela acabar
    r = TestClient(app).post("/auth/password", json={"email": "a@b.co", "password": "senha-forte-123"})
    assert r.status_code == 429


def test_trocar_senha_derruba_outras_sessoes(app, admin):
    signup(app, invite(admin, email="a@b.co"))
    atual = TestClient(app)
    outra = TestClient(app)
    for c in (atual, outra):
        assert c.post("/auth/password", json={"email": "a@b.co", "password": "senha-forte-123"}).status_code == 200
    r = atual.put("/api/me/lab-id", json={"email": "a@b.co", "password": "outra-senha-456", "current_password": "senha-forte-123"})
    assert r.status_code == 200
    assert atual.get("/api/me").status_code == 200
    assert outra.get("/api/me").status_code == 401


def test_cabecalhos_e_recusas(app, admin):
    r = admin.get("/api/me")
    assert r.headers["cache-control"] == "no-store"
    assert r.headers["cross-origin-opener-policy"] == "same-origin"
    # requisição que muda estado vinda de outro site, mesmo sem Origin
    r = admin.post("/auth/logout", headers={"sec-fetch-site": "cross-site"})
    assert r.status_code == 403
    assert admin.get("/api/me").status_code == 200
    # corpo de API gigante
    r = admin.post("/api/projects", content=b"x" * (1024 * 1024 + 1), headers={"content-type": "application/json"})
    assert r.status_code == 413
