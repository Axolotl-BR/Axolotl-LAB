"""Tasks da 0.5.0: permissões do SPEC-0.5.0 §1, validação e ordem."""
import pytest
from fastapi.testclient import TestClient

from test_projects import admin, app, env, lab, login, manager, member  # noqa: F401  (fixtures)


@pytest.fixture
def outsider(app, monkeypatch):
    return login(app, monkeypatch, "444", ["999"])


def ids(c):
    return {m["name"]: m["id"] for m in c.get("/api/members").json()}


@pytest.fixture
def projeto(manager, member, outsider):
    # 333 colabora no projeto; 444 está no Lab mas fora do projeto; o manager não participa
    manager.post("/api/projects", json={"name": "ALT Bot", "member_ids": [ids(manager)["User 333"]]})
    return "alt-bot"


def nova(c, slug, **body):
    return c.post(f"/api/projects/{slug}/tasks", json={"title": "T", **body})


def test_sem_login_da_401(app):
    c = TestClient(app)
    assert c.get("/api/projects/x/tasks").status_code == 401
    assert c.get("/api/tasks/mine").status_code == 401
    assert c.patch("/api/tasks/1", json={"status": "DONE"}).status_code == 401
    assert c.delete("/api/tasks/1").status_code == 401


def test_colaborador_cria_e_move_a_propria_mas_nao_apaga(projeto, manager, member):
    t = nova(member, projeto, title="Comando /rank", assignee_id=ids(member)["User 333"])
    assert t.status_code == 201
    t = t.json()
    assert t["status"] == "TODO" and t["assignee"]["name"] == "User 333" and t["created_by"]["name"] == "User 333"
    assert t["project"]["slug"] == projeto
    assert member.patch(f"/api/tasks/{t['id']}", json={"status": "IN_PROGRESS"}).json()["status"] == "IN_PROGRESS"
    assert member.delete(f"/api/tasks/{t['id']}").status_code == 403
    assert manager.delete(f"/api/tasks/{t['id']}").status_code == 204
    assert manager.get(f"/api/projects/{projeto}/tasks").json() == []


def test_membro_so_edita_as_proprias(projeto, manager, member):
    alheia = nova(manager, projeto).json()["id"]
    assert member.patch(f"/api/tasks/{alheia}", json={"status": "DONE"}).status_code == 403
    # vira própria quando é atribuída a ele
    manager.patch(f"/api/tasks/{alheia}", json={"assignee_id": ids(manager)["User 333"]})
    assert member.patch(f"/api/tasks/{alheia}", json={"status": "DONE"}).status_code == 200


def test_quem_nao_participa_le_mas_nao_cria(projeto, manager, outsider):
    tid = nova(manager, projeto).json()["id"]
    assert len(outsider.get(f"/api/projects/{projeto}/tasks").json()) == 1
    assert nova(outsider, projeto).status_code == 403
    assert outsider.patch(f"/api/tasks/{tid}", json={"status": "DONE"}).status_code == 403
    assert manager.get(f"/api/projects/{projeto}/tasks").json()[0]["status"] == "TODO"


def test_responsavel_precisa_participar_do_projeto(projeto, manager):
    p = ids(manager)
    assert nova(manager, projeto, assignee_id=p["User 444"]).status_code == 422
    assert nova(manager, projeto, assignee_id=p["User 333"]).status_code == 201
    tid = nova(manager, projeto).json()["id"]
    assert manager.patch(f"/api/tasks/{tid}", json={"assignee_id": p["User 444"]}).status_code == 422


def test_projeto_arquivado_e_so_leitura(projeto, manager):
    tid = nova(manager, projeto).json()["id"]
    manager.patch(f"/api/projects/{projeto}", json={"status": "ARCHIVED"})
    assert nova(manager, projeto).status_code == 409
    assert manager.patch(f"/api/tasks/{tid}", json={"status": "DONE"}).status_code == 409
    assert manager.delete(f"/api/tasks/{tid}").status_code == 409


@pytest.mark.parametrize(
    "bad",
    [{"title": ""}, {"title": " "}, {"title": "a" * 201}, {"title": "x", "status": "DOING"},
     {"title": "x", "priority": "FOO"}, {"title": "x", "assignee_id": 999}, {"title": "x", "description": "a" * 5001}],
)
def test_entrada_invalida_da_422(projeto, manager, bad):
    assert manager.post(f"/api/projects/{projeto}/tasks", json=bad).status_code == 422


def test_inexistente_da_404(projeto, manager):
    assert manager.get("/api/projects/nada/tasks").status_code == 404
    assert manager.patch("/api/tasks/999", json={"status": "DONE"}).status_code == 404
    assert manager.delete("/api/tasks/999").status_code == 404


def test_patch_parcial_e_limpar(projeto, manager):
    quem = ids(manager)["User 333"]
    t = nova(manager, projeto, title="A", assignee_id=quem, due_date="2026-12-01").json()
    r = manager.patch(f"/api/tasks/{t['id']}", json={"assignee_id": None, "title": None}).json()
    assert r["assignee"] is None and r["title"] == "A" and r["due_date"] == "2026-12-01"


def test_completed_at_acompanha_o_done(projeto, manager):
    tid = nova(manager, projeto).json()["id"]
    feita = manager.patch(f"/api/tasks/{tid}", json={"status": "DONE"}).json()
    assert feita["completed_at"] is not None
    assert manager.patch(f"/api/tasks/{tid}", json={"title": "B"}).json()["completed_at"] == feita["completed_at"]
    assert manager.patch(f"/api/tasks/{tid}", json={"status": "IN_REVIEW"}).json()["completed_at"] is None
    assert nova(manager, projeto, status="DONE").json()["completed_at"] is not None


def test_ordem_prioridade_depois_prazo(projeto, manager):
    for title, prio, due in [("low", "LOW", None), ("urg", "URGENT", None), ("hi-tarde", "HIGH", "2026-12-20"), ("hi-cedo", "HIGH", "2026-12-01")]:
        nova(manager, projeto, title=title, priority=prio, due_date=due)
    assert [t["title"] for t in manager.get(f"/api/projects/{projeto}/tasks").json()] == ["urg", "hi-cedo", "hi-tarde", "low"]


def test_minhas_tarefas(projeto, manager, member):
    me = ids(member)["User 333"]
    nova(manager, projeto, title="minha", assignee_id=me)
    nova(manager, projeto, title="feita", assignee_id=me, status="DONE")
    nova(manager, projeto, title="de outro")
    assert [t["title"] for t in member.get("/api/tasks/mine").json()] == ["minha"]
    assert {t["title"] for t in member.get("/api/tasks/mine?done=true").json()} == {"minha", "feita"}
    manager.patch(f"/api/projects/{projeto}", json={"status": "ARCHIVED"})
    assert member.get("/api/tasks/mine").json() == []  # arquivado some da lista pessoal


def test_migration_pendente_copia_o_banco_antes(admin, monkeypatch, tmp_path):
    import os
    import sqlite3

    import db

    admin.post("/api/projects", json={"name": "ALT Bot"})
    path = os.environ["DATABASE_PATH"]
    con = sqlite3.connect(path)
    con.execute("update alembic_version set version_num='0003'")  # finge um banco da 0.4.x
    con.execute("drop table tasks")
    con.commit()
    con.close()
    for n in ("0001", "0002", "0003"):  # cópias antigas: só as 3 mais novas ficam
        (tmp_path / "backups").mkdir(exist_ok=True)
        (tmp_path / "backups" / f"pre-{n}.db").write_bytes(b"")
    db.migrate(db.make_engine(db.database_path()))
    copias = sorted(f.name for f in (tmp_path / "backups").glob("pre-*.db"))
    assert "pre-0004.db" in copias and len(copias) == 3
    con = sqlite3.connect(tmp_path / "backups" / "pre-0004.db")
    assert con.execute("select name from projects").fetchall() == [("ALT Bot",)]
    assert con.execute("select version_num from alembic_version").fetchone() == ("0003",)
    con.close()
    assert sqlite3.connect(path).execute("select version_num from alembic_version").fetchone() == ("0004",)


def test_banco_novo_nao_gera_copia(app, tmp_path):
    assert not (tmp_path / "backups").exists()
