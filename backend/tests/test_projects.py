import os
import sqlite3
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app as lab  # noqa: E402


@pytest.fixture(autouse=True)
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "lab.db"))
    monkeypatch.setenv("SECRET_KEY", "x" * 40)
    monkeypatch.setenv("DISCORD_CLIENT_ID", "1")
    monkeypatch.setenv("DISCORD_CLIENT_SECRET", "s")
    monkeypatch.setenv("LAB_ALLOWED_IDS", "111")  # 111 = admin
    monkeypatch.setenv("LAB_ALLOWED_ROLE_IDS", "999")  # cargo 999 = membro
    monkeypatch.setenv("LAB_MONITORS", "0")  # sem o loop do monitor nos testes (eles chamam monitor.tick direto)


@pytest.fixture
def app():
    return lab.create_app()


def login(app, monkeypatch, uid, roles, role=None):
    c = TestClient(app, follow_redirects=False)
    monkeypatch.setattr(
        lab, "discord_profile", lambda s, code: ({"id": uid, "username": f"u{uid}", "global_name": f"User {uid}", "avatar": None}, roles)
    )
    state = c.get("/auth/login").headers["location"].split("state=")[1].split("&")[0]
    c.get(f"/auth/callback?code=x&state={state}")
    if role:  # promoção feita por um admin no banco
        con = sqlite3.connect(os.environ["DATABASE_PATH"])
        con.execute("update users set role=? where discord_id=?", (role, uid))
        con.commit()
        con.close()
    return c


@pytest.fixture
def admin(app, monkeypatch):
    return login(app, monkeypatch, "111", [])


@pytest.fixture
def manager(app, monkeypatch):
    return login(app, monkeypatch, "222", ["999"], role="MANAGER")


@pytest.fixture
def member(app, monkeypatch):
    return login(app, monkeypatch, "333", ["999"])


def test_sem_login_tudo_da_401(app):
    c = TestClient(app)
    for path in ("/api/projects", "/api/projects/x", "/api/overview", "/api/members"):
        assert c.get(path).status_code == 401
    assert c.post("/api/projects", json={"name": "x"}).status_code == 401


def test_membro_le_mas_nao_escreve(admin, member):
    admin.post("/api/projects", json={"name": "ALT Bot"})
    assert len(member.get("/api/projects").json()) == 1
    assert member.get("/api/projects/alt-bot").status_code == 200
    assert member.post("/api/projects", json={"name": "Novo"}).status_code == 403
    assert member.patch("/api/projects/alt-bot", json={"status": "ACTIVE"}).status_code == 403
    assert admin.get("/api/projects/alt-bot").json()["status"] == "PLANNING"


def test_manager_cria_e_slug_nao_colide(manager):
    a = manager.post("/api/projects", json={"name": "Site Axolotl BR!"})
    b = manager.post("/api/projects", json={"name": "Site Axolotl BR!"})
    assert a.status_code == 201 and a.json()["slug"] == "site-axolotl-br"
    assert b.json()["slug"] == "site-axolotl-br-2"
    assert manager.post("/api/projects", json={"name": "Ação"}).json()["slug"] == "acao"


@pytest.mark.parametrize(
    "bad",
    [
        {"name": ""},
        {"name": "x", "color": "roxo"},
        {"name": "x", "status": "FOO"},
        {"name": "x", "category": "FOO"},
        {"name": "x", "icon": "../x"},
        {"name": "x", "repo_url": "https://evil.com/a/b"},
        {"name": "x", "repo_url": "javascript:alert(1)"},
        {"name": "x", "owner_id": 999},
        {"name": "x", "member_ids": [999]},
        {"name": "x", "description": "a" * 501},
        {"name": "x", "tech": ["a"] * 13},
    ],
)
def test_entrada_invalida_da_422(manager, bad):
    assert manager.post("/api/projects", json=bad).status_code == 422


def test_patch_parcial_e_limpar_campos(manager):
    manager.post("/api/projects", json={"name": "Prism", "repo_url": "https://github.com/Axolotl-BR/prism", "tech": ["React"]})
    r = manager.patch("/api/projects/prism", json={"status": "ACTIVE", "repo_url": None}).json()
    assert r["status"] == "ACTIVE" and r["repo_url"] is None and r["tech"] == ["React"] and r["name"] == "Prism"
    assert manager.patch("/api/projects/prism", json={"slug": "outro"}).status_code == 422  # slug é imutável: campo recusado
    assert manager.get("/api/projects/prism").json()["slug"] == "prism"


def test_owner_e_membros(manager, member):
    ids = {m["name"]: m["id"] for m in manager.get("/api/members").json()}
    r = manager.post("/api/projects", json={"name": "Comet", "owner_id": ids["User 222"], "member_ids": [ids["User 333"]]}).json()
    assert r["owner"]["name"] == "User 222" and [m["name"] for m in r["members"]] == ["User 333"]
    assert manager.patch("/api/projects/comet", json={"member_ids": []}).json()["members"] == []


def test_arquivar_some_da_lista_mas_nao_e_apagado(manager):
    manager.post("/api/projects", json={"name": "Velho"})
    manager.patch("/api/projects/velho", json={"status": "ARCHIVED"})
    assert manager.get("/api/projects").json() == []
    assert len(manager.get("/api/projects?status=ARCHIVED").json()) == 1
    manager.patch("/api/projects/velho", json={"status": "ACTIVE"})  # restaurar
    assert len(manager.get("/api/projects").json()) == 1


def test_busca_e_filtros(manager):
    manager.post("/api/projects", json={"name": "ALT Bot", "category": "BOT", "description": "economia"})
    manager.post("/api/projects", json={"name": "Prism", "category": "DESIGN_SYSTEM", "status": "ACTIVE"})
    names = lambda qs: [p["name"] for p in manager.get(f"/api/projects{qs}").json()]  # noqa: E731
    assert names("?q=alt") == ["ALT Bot"]
    assert names("?q=ECONOMIA") == ["ALT Bot"]
    assert names("?category=DESIGN_SYSTEM") == ["Prism"]
    assert names("?status=ACTIVE") == ["Prism"]
    assert names("?q=%25") == []  # % é texto, não curinga


def test_projeto_inexistente_da_404(manager):
    assert manager.get("/api/projects/nada").status_code == 404
    assert manager.patch("/api/projects/nada", json={"status": "ACTIVE"}).status_code == 404


def test_overview_conta_do_banco(manager):
    ontem, amanha = date.today() - timedelta(days=1), date.today() + timedelta(days=1)
    manager.post("/api/projects", json={"name": "A", "status": "ACTIVE", "due_date": ontem.isoformat()})
    manager.post("/api/projects", json={"name": "B", "status": "ACTIVE", "due_date": amanha.isoformat()})
    manager.post("/api/projects", json={"name": "C", "status": "COMPLETED", "due_date": ontem.isoformat()})
    o = manager.get("/api/overview").json()
    assert o["projects"]["ACTIVE"] == 2 and o["projects"]["COMPLETED"] == 1
    assert o["overdue"] == 1  # concluído não conta como atrasado
    assert [p["name"] for p in o["attention"]["late_projects"]] == ["A"]


def test_csrf_origem_externa_no_post(manager):
    r = manager.post("/api/projects", json={"name": "X"}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403


def test_backup_so_para_admin(admin, manager, member):
    assert member.get("/api/admin/backup").status_code == 403
    assert manager.get("/api/admin/backup").status_code == 403
    assert TestClient(lab.create_app()).get("/api/admin/backup").status_code == 401
    r = admin.get("/api/admin/backup")
    assert r.status_code == 200 and r.content.startswith(b"SQLite format 3")
    assert "lab-backup-" in r.headers["content-disposition"]


def test_backup_restaura_dados_e_nao_leva_sessoes(admin, monkeypatch, tmp_path):
    admin.post("/api/projects", json={"name": "ALT Bot", "tech": ["Python"]})
    saved = tmp_path / "restore.db"
    saved.write_bytes(admin.get("/api/admin/backup").content)

    # restaurar = apontar o app para o arquivo do backup
    monkeypatch.setenv("DATABASE_PATH", str(saved))
    novo = TestClient(lab.create_app())
    con = sqlite3.connect(saved)
    assert con.execute("select count(*) from sessions").fetchone()[0] == 0
    assert con.execute("select name from projects").fetchall() == [("ALT Bot",)]
    assert con.execute("select count(*) from users").fetchone()[0] == 1
    con.close()
    assert novo.get("/api/projects").status_code == 401  # login antigo não vem junto
