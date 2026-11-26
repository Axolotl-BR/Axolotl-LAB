"""0.5.0-alpha.4: feriados e datas no calendário, lista pessoal, nome próprio, papéis pela tela,
histórico (Activity) com visibilidade por papel e o menu de busca."""
from datetime import date

import pytest
from fastapi.testclient import TestClient

from test_projects import admin, app, env, lab, login, manager, member  # noqa: F401  (fixtures)

import routes_calendar
import routes_todos


def ids(c):
    return {m["name"]: m["id"] for m in c.get("/api/members").json()}


def acts(c, **q):
    return [(a["action"], a["subject"]) for a in c.get("/api/activity", params=q).json()]


# ── feriados ──

@pytest.mark.parametrize("year,sunday", [(2024, date(2024, 3, 31)), (2025, date(2025, 4, 20)), (2026, date(2026, 4, 5)), (2027, date(2027, 3, 28)), (2038, date(2038, 4, 25))])
def test_pascoa(year, sunday):
    assert routes_calendar.easter(year) == sunday


def test_natal_e_feriados_no_calendario(member):
    dez = {(i["date"], i["title"], i["national"]) for i in member.get("/api/calendar?month=2026-12").json() if i["kind"] == "holiday"}
    assert dez == {("2026-12-24", "Véspera de Natal", False), ("2026-12-25", "Natal", True), ("2026-12-31", "Véspera de Ano-Novo", False)}
    fev = [(i["date"], i["title"]) for i in member.get("/api/calendar?month=2026-02").json() if i["kind"] == "holiday"]
    assert fev == [("2026-02-16", "Carnaval"), ("2026-02-17", "Carnaval")]
    abril = [i["title"] for i in member.get("/api/calendar?month=2026-04").json() if i["kind"] == "holiday"]
    assert abril == ["Sexta-feira Santa", "Páscoa", "Tiradentes"]


def test_consciencia_negra_so_vira_feriado_em_2024():
    assert "Consciência Negra" not in [n for _, n, _ in routes_calendar.holidays(2023)]
    assert (date(2024, 11, 20), "Consciência Negra", True) in routes_calendar.holidays(2024)


# ── datas importantes (postas pela equipe) ──

def test_datas_do_calendario(manager, member):
    assert member.post("/api/calendar/events", json={"title": "Live de Natal", "date": "2026-12-20"}).status_code == 403
    e = manager.post("/api/calendar/events", json={"title": "  Live de Natal  ", "date": "2026-12-20"})
    assert e.status_code == 201 and e.json()["title"] == "Live de Natal"
    dez = member.get("/api/calendar?month=2026-12").json()
    assert [(i["kind"], i["title"]) for i in dez if i["date"] == "2026-12-20"] == [("event", "Live de Natal")]
    assert manager.post("/api/calendar/events", json={"title": "x" * 121, "date": "2026-12-20"}).status_code == 422
    assert member.delete(f"/api/calendar/events/{e.json()['id']}").status_code == 403
    assert manager.delete(f"/api/calendar/events/{e.json()['id']}").status_code == 204
    assert manager.delete(f"/api/calendar/events/{e.json()['id']}").status_code == 404
    assert acts(member)[:2] == [("calendar.deleted", "Live de Natal"), ("calendar.created", "Live de Natal")]


# ── lista pessoal ──

def test_lista_pessoal_e_so_do_dono(manager, member):
    a = member.post("/api/todos", json={"title": "Revisar a release"}).json()
    b = member.post("/api/todos", json={"title": "Responder o ALT"}).json()
    assert [t["title"] for t in member.get("/api/todos").json()] == ["Revisar a release", "Responder o ALT"]
    assert member.patch(f"/api/todos/{a['id']}", json={"done": True}).json()["done"] is True
    assert [(t["title"], t["done"]) for t in member.get("/api/todos").json()] == [("Responder o ALT", False), ("Revisar a release", True)]
    # outra pessoa não vê, não marca, não apaga (404, nem confirma que existe)
    assert manager.get("/api/todos").json() == []
    assert manager.patch(f"/api/todos/{b['id']}", json={"done": True}).status_code == 404
    assert manager.delete(f"/api/todos/{b['id']}").status_code == 404
    assert member.delete("/api/todos/done").status_code == 204
    assert [t["title"] for t in member.get("/api/todos").json()] == ["Responder o ALT"]
    assert member.delete(f"/api/todos/{b['id']}").status_code == 204
    assert member.get("/api/todos").json() == []
    assert acts(manager) == []  # anotação pessoal não vai para o histórico


def test_lista_pessoal_tem_limite(monkeypatch, member):
    monkeypatch.setattr(routes_todos, "MAX_TODOS", 2)
    assert [member.post("/api/todos", json={"title": "x"}).status_code for _ in range(3)] == [201, 201, 409]
    assert member.post("/api/todos", json={"title": "   "}).status_code == 422


# ── nome próprio ──

def test_trocar_o_proprio_nome(app, monkeypatch, admin):
    assert admin.patch("/api/me", json={"name": "  Fabi "}).json() == {"name": "Fabi"}
    assert admin.get("/api/me").json()["name"] == "Fabi"
    for bad in ("", "   ", "Fa‮bi", "Fa\nbi", "x" * 101):
        assert admin.patch("/api/me", json={"name": bad}).status_code == 422
    again = login(app, monkeypatch, "111", [])  # entrar de novo pelo Discord não volta o nome antigo
    assert again.get("/api/me").json()["name"] == "Fabi"
    assert ("team.renamed", "Fabi") in acts(admin)


def test_set_name_pela_linha_de_comando(app, admin):
    import lab_admin

    assert lab_admin.set_name("  Fabi ") == "nome trocado: User 111 -> Fabi"
    assert admin.get("/api/me").json()["name"] == "Fabi"
    with pytest.raises(SystemExit):
        lab_admin.set_name("‮")


# ── papéis pela tela ──

def test_admin_troca_papel_de_member_e_manager(admin, member, manager):
    uid = ids(admin)["User 333"]
    assert member.post("/api/projects", json={"name": "Nada"}).status_code == 403
    assert admin.patch(f"/api/admin/users/{uid}", json={"role": "MANAGER"}).json()["role"] == "MANAGER"
    assert member.post("/api/projects", json={"name": "Agora sim"}).status_code == 201  # vale na hora
    assert admin.patch(f"/api/admin/users/{uid}", json={}).status_code == 422
    assert manager.patch(f"/api/admin/users/{uid}", json={"role": "MEMBER"}).status_code == 403
    assert admin.patch(f"/api/admin/users/{ids(admin)['User 111']}", json={"role": "MEMBER"}).status_code == 403  # a si mesmo
    assert [(a, s) for a, s in acts(admin, group="access") if a == "access.role"] == [("access.role", "User 333")]


# ── histórico ──

def test_historico_das_tarefas_com_projeto(manager, member):
    manager.post("/api/projects", json={"name": "ALT Bot", "member_ids": [ids(manager)["User 333"]]})
    t = manager.post("/api/projects/alt-bot/tasks", json={"title": "Comando /rank"}).json()
    manager.patch(f"/api/tasks/{t['id']}", json={"status": "DONE", "assignee_id": ids(manager)["User 333"], "title": "Comando /rank", "priority": "HIGH"})
    manager.patch(f"/api/tasks/{t['id']}", json={"title": "Comando /rank"})  # nada mudou: nada anotado
    rows = member.get("/api/activity", params={"project": "alt-bot"}).json()
    assert [r["action"] for r in rows] == ["task.updated", "task.assigned", "task.status", "task.created", "project.created"]
    status = rows[2]
    assert status["detail"] == {"from": "TODO", "to": "DONE"} and status["actor"]["name"] == "User 222"
    assert status["project"]["slug"] == "alt-bot" and rows[1]["detail"] == {"to": "User 333"}
    assert rows[0]["detail"] == {"fields": ["priority"]}
    manager.patch("/api/projects/alt-bot", json={"status": "ARCHIVED"})
    assert acts(member, project="alt-bot")[0] == ("project.archived", "ALT Bot")
    # paginação por cursor
    older = member.get("/api/activity", params={"project": "alt-bot", "before": rows[1]["id"], "limit": 2}).json()
    assert [r["action"] for r in older] == ["task.status", "task.created"]


def test_quem_ve_o_que_no_historico(app, admin, manager, member):
    TestClient(app).post("/auth/password", json={"email": "ninguem@axolotl.br", "password": "errada-123456"})
    manager.post("/api/finance", json={"kind": "OUT", "amount_cents": 990, "description": "Domínio", "date": "2026-11-01"})
    manager.post("/api/projects", json={"name": "Site"})
    seen = lambda c: {a for a, _ in acts(c)}  # noqa: E731
    assert seen(member) == {"project.created"}
    assert seen(manager) == {"project.created", "finance.created"}
    assert {"project.created", "finance.created", "auth.login_failed"} <= seen(admin)
    fail = next(r for r in admin.get("/api/activity", params={"group": "access"}).json() if r["action"] == "auth.login_failed")
    assert fail["subject"] == "" and "ninguem" not in str(fail) and fail["ip"]  # o e-mail digitado não fica guardado
    assert all(r["ip"] is None for r in manager.get("/api/activity").json())


def test_falhas_de_login_tem_teto_no_historico(app, monkeypatch, admin):
    import activity

    monkeypatch.setattr(activity, "CAP", 2)
    c = TestClient(app)
    for _ in range(4):
        c.post("/auth/password", json={"email": "x@y.co", "password": "errada-123456"})
    assert [a for a, _ in acts(admin, group="access")].count("auth.login_failed") == 2


def test_historico_exige_login(app):
    assert TestClient(app).get("/api/activity").status_code == 401


# ── busca (menu de comandos) ──

def test_busca_projetos_tarefas_e_pessoas(manager, member):
    manager.post("/api/projects", json={"name": "ALT Bot"})
    manager.post("/api/projects/alt-bot/tasks", json={"title": "Alterar o prefixo"})
    r = member.get("/api/search", params={"q": "alt"}).json()
    assert [p["name"] for p in r["projects"]] == ["ALT Bot"]
    assert [(t["title"], t["project"]["slug"]) for t in r["tasks"]] == [("Alterar o prefixo", "alt-bot")]
    assert [p["name"] for p in member.get("/api/search", params={"q": "user 3"}).json()["people"]] == ["User 333"]
    assert member.get("/api/search", params={"q": "a"}).json() == {"projects": [], "tasks": [], "people": []}
