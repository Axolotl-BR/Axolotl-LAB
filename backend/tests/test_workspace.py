"""Calendário, arquivos, finanças e reports."""
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from test_projects import admin, app, env, lab, login, manager, member  # noqa: F401  (fixtures)

import routes_files


def ids(c):
    return {m["name"]: m["id"] for m in c.get("/api/members").json()}


@pytest.fixture
def projeto(manager, member):
    manager.post("/api/projects", json={"name": "ALT Bot", "member_ids": [ids(manager)["User 333"]], "due_date": "2026-12-20"})
    return "alt-bot"


def put(c, name, data: bytes, **q):
    return c.put("/api/files", params={"name": name, **q}, content=data, headers={"content-type": "image/png"})


# ── calendário ──

def test_calendario_junta_tarefas_e_projetos_do_mes(projeto, manager):
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "dez", "due_date": "2026-12-05"})
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "jan", "due_date": "2027-01-02"})
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "sem prazo"})
    def prazos(month):  # feriados têm teste próprio (test_alpha4.py)
        return [(i["kind"], i["title"], i["date"]) for i in manager.get(f"/api/calendar?month={month}").json() if i["kind"] != "holiday"]

    assert prazos("2026-12") == [("task", "dez", "2026-12-05"), ("project", "ALT Bot", "2026-12-20")]
    assert prazos("2027-01") == [("task", "jan", "2027-01-02")]
    manager.patch(f"/api/projects/{projeto}", json={"status": "ARCHIVED"})
    assert prazos("2026-12") == []


@pytest.mark.parametrize("bad", ["2026", "2026-13", "abc", "2026-00"])
def test_calendario_mes_invalido(manager, bad):
    assert manager.get(f"/api/calendar?month={bad}").status_code == 422


def test_calendario_exige_login(app):
    assert TestClient(app).get("/api/calendar?month=2026-12").status_code == 401


# ── arquivos ──

def test_upload_lista_baixa_e_apaga(projeto, member, manager):
    r = put(member, "logo final.png", b"\x89PNGdados", project=projeto)
    assert r.status_code == 201
    f = r.json()
    assert (f["name"], f["size"], f["mime"], f["previewable"], f["project"]["slug"]) == ("logo final.png", 9, "image/png", True, projeto)
    lst = member.get("/api/files").json()
    assert [x["id"] for x in lst["files"]] == [f["id"]] and lst["used"] == 9
    assert [x["id"] for x in member.get(f"/api/files?project={projeto}").json()["files"]] == [f["id"]]
    d = member.get(f"/api/files/{f['id']}/download")
    assert d.content == b"\x89PNGdados" and d.headers["content-type"] == "application/octet-stream"
    assert d.headers["content-disposition"].startswith("attachment")
    inline = member.get(f"/api/files/{f['id']}/download?inline=1")
    assert inline.headers["content-type"] == "image/png" and inline.headers["content-disposition"].startswith("inline")
    assert member.delete(f"/api/files/{f['id']}").status_code == 204
    assert member.get("/api/files").json()["files"] == []


def test_html_e_svg_nunca_abrem_inline(member):
    for mime in ("text/html", "image/svg+xml"):
        f = member.put("/api/files", params={"name": "x"}, content=b"<script>alert(1)</script>", headers={"content-type": mime}).json()
        d = member.get(f"/api/files/{f['id']}/download?inline=1")
        assert d.headers["content-type"] == "application/octet-stream" and d.headers["content-disposition"].startswith("attachment")


def test_so_quem_enviou_ou_gestor_apaga(app, admin, member, monkeypatch):
    outro = login(app, monkeypatch, "444", ["999"])
    fid = put(member, "a.png", b"x").json()["id"]
    assert outro.delete(f"/api/files/{fid}").status_code == 403
    assert admin.delete(f"/api/files/{fid}").status_code == 204


def test_limites_de_upload(member, monkeypatch):
    monkeypatch.setattr(routes_files, "MAX_FILE", 10)
    assert put(member, "grande.bin", b"x" * 11).status_code == 413
    assert put(member, "vazio.bin", b"").status_code == 422
    assert put(member, "../", b"x").status_code == 422
    assert member.get("/api/files").json()["files"] == []  # nada ficou pela metade
    monkeypatch.setenv("LAB_FILES_MAX_MB", "0")
    assert put(member, "a.bin", b"x").status_code == 507


def test_nome_com_barra_vira_nome_simples(member):
    assert put(member, "pasta/../etc/passwd", b"x").json()["name"] == "pasta..etcpasswd"


def test_arquivos_exigem_login(app):
    c = TestClient(app)
    assert c.get("/api/files").status_code == 401
    assert c.put("/api/files", params={"name": "a"}, content=b"x").status_code == 401


# ── finanças ──

def test_financas_so_para_gestores(app, member):
    assert member.get("/api/finance?month=2026-11").status_code == 403
    assert member.post("/api/finance", json={"kind": "IN", "amount_cents": 100, "description": "x", "date": "2026-11-01"}).status_code == 403
    assert TestClient(app).get("/api/finance?month=2026-11").status_code == 401


def test_lancamentos_e_saldos(projeto, manager):
    hoje = date.today()
    mes = hoje.strftime("%Y-%m")
    ent = {"kind": "IN", "amount_cents": 150_00, "description": "Doação", "category": "Comunidade", "date": hoje.isoformat()}
    assert manager.post("/api/finance", json=ent).status_code == 201
    sai = manager.post("/api/finance", json={"kind": "OUT", "amount_cents": 39_90, "description": "ShardCloud", "date": hoje.isoformat(), "project": projeto}).json()
    assert sai["project"]["slug"] == projeto
    antigo = (hoje.replace(day=1) - timedelta(days=1)).isoformat()
    manager.post("/api/finance", json={"kind": "OUT", "amount_cents": 10_00, "description": "mês passado", "date": antigo})
    r = manager.get(f"/api/finance?month={mes}").json()
    assert r["month"] == {"in": 150_00, "out": 39_90, "balance": 110_10}
    assert r["total"] == {"in": 150_00, "out": 49_90, "balance": 100_10}
    assert [e["description"] for e in r["entries"]] == ["ShardCloud", "Doação"]
    assert len(r["history"]) == 12 and r["history"][-1]["month"] == mes and r["history"][-1]["balance"] == 110_10
    assert manager.delete(f"/api/finance/{sai['id']}").status_code == 204
    assert manager.get(f"/api/finance?month={mes}").json()["month"]["out"] == 0


@pytest.mark.parametrize(
    "bad",
    [{"amount_cents": 0}, {"amount_cents": -5}, {"amount_cents": 1.5}, {"kind": "X"}, {"description": ""}, {"date": "ontem"},
     {"project": "nao-existe"}],
)
def test_lancamento_invalido(manager, bad):
    body = {"kind": "IN", "amount_cents": 100, "description": "x", "date": "2026-11-01"} | bad
    assert manager.post("/api/finance", json=body).status_code in (404, 422)


# ── reports ──

def test_reports_contam_do_banco(projeto, manager, member):
    p = ids(manager)
    t = manager.post(f"/api/projects/{projeto}/tasks", json={"title": "a", "assignee_id": p["User 333"]}).json()
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "b", "assignee_id": p["User 333"], "due_date": "2020-01-01"})
    manager.patch(f"/api/tasks/{t['id']}", json={"status": "DONE"})
    r = manager.get("/api/reports").json()
    assert r["tasks_by_status"]["DONE"] == 1 and r["tasks_by_status"]["TODO"] == 1
    assert r["overdue_tasks"] == 1
    assert r["projects"] == [{"slug": projeto, "name": "ALT Bot", "color": "#8F00FF", "icon": "folder", "total": 2, "done": 1}]
    assert r["people"] == [{"name": "User 333", "open": 1}]
    assert r["weeks"][-1]["created"] == 2 and r["weeks"][-1]["completed"] == 1 and len(r["weeks"]) == 8
    assert len(r["finance"]) == 6
    assert member.get("/api/reports").json()["finance"] is None  # membro não vê dinheiro


def test_mapa_de_calor_do_overview(projeto, manager):
    t = manager.post(f"/api/projects/{projeto}/tasks", json={"title": "a"}).json()
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "b"})
    manager.patch(f"/api/tasks/{t['id']}", json={"status": "DONE"})
    manager.post("/api/projects", json={"name": "Sem tarefas"})
    heat = manager.get("/api/overview").json()["heat"]
    assert len(heat["weeks"]) == 12 and date.fromisoformat(heat["weeks"][-1]).weekday() == 0
    assert [(r["name"], r["counts"][-1], sum(r["counts"])) for r in heat["rows"]] == [("ALT Bot", 3, 3)]  # 2 criadas + 1 concluída
    manager.patch(f"/api/projects/{projeto}", json={"status": "ARCHIVED"})
    assert manager.get("/api/overview").json()["heat"]["rows"] == []


def test_overview_feed_prazos_e_progresso(projeto, manager):
    hoje = date.today()
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "atrasada", "due_date": (hoje - timedelta(days=2)).isoformat()})
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "logo", "due_date": (hoje + timedelta(days=3)).isoformat()})
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "longe", "due_date": (hoje + timedelta(days=30)).isoformat()})
    feita = manager.post(f"/api/projects/{projeto}/tasks", json={"title": "feita", "due_date": hoje.isoformat()}).json()
    manager.patch(f"/api/tasks/{feita['id']}", json={"status": "DONE"})
    o = manager.get("/api/overview").json()
    assert [t["title"] for t in o["due_tasks"]] == ["atrasada", "logo"]  # 7 dias, sem as concluídas
    assert o["recent"][0]["tasks"] == {"total": 4, "done": 1}
    assert o["recent"][0]["open"] == ["atrasada", "logo", "longe"]  # checklist do card: só abertas, por urgência
    kinds = [(e["kind"], e["text"]) for e in o["feed"]]
    assert ("task_done", "feita") in kinds and ("project", "ALT Bot") in kinds
    novo = next(e for e in o["feed"] if e["kind"] == "task_new")
    assert novo["who"]["name"] and novo["project"]["slug"] == projeto
    assert next(e for e in o["feed"] if e["kind"] == "task_done")["who"] is None  # o banco não sabe quem concluiu
    manager.patch(f"/api/projects/{projeto}", json={"status": "ARCHIVED"})
    o = manager.get("/api/overview").json()
    assert o["due_tasks"] == [] and o["feed"] == []


def test_feed_agrupa_eventos_seguidos_e_overview_traz_minhas_tarefas(projeto, manager):
    eu = manager.get("/api/me").json()["id"]
    for i in range(3):
        manager.post(f"/api/projects/{projeto}/tasks", json={"title": f"t{i}", "assignee_id": None})
    manager.patch(f"/api/projects/{projeto}", json={"owner_id": eu})
    manager.post(f"/api/projects/{projeto}/tasks", json={"title": "minha", "assignee_id": eu, "priority": "URGENT"})
    o = manager.get("/api/overview").json()
    novas = [e for e in o["feed"] if e["kind"] == "task_new"]
    assert len(novas) == 1 and novas[0]["count"] == 4  # 4 criações seguidas do mesmo autor no mesmo projeto = 1 linha
    assert o["mine"]["total"] == 1 and o["mine"]["tasks"][0]["title"] == "minha"
