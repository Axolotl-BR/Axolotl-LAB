"""Comunidade (o ALT manda membros, entradas, saídas, moderação e erros) e o import de projetos do lab_admin."""
import json
import socket

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from test_projects import admin, app, env, lab, login, manager, member  # noqa: F401  (fixtures)

import monitor

AUTH = {"Authorization": "Bearer segredo-do-alt-123"}


@pytest.fixture
def bot(app):
    app.state.settings.ingest_token = "segredo-do-alt-123"
    return TestClient(app)


def acts(c, **q):
    return [(a["action"], a["subject"]) for a in c.get("/api/activity", params=q).json()]


def test_gancho_exige_token(app):
    c = TestClient(app)
    assert c.post("/hooks/community", json={"type": "stats", "members": 10}).status_code == 401  # desligado sem a variável
    app.state.settings.ingest_token = "segredo-do-alt-123"
    assert c.post("/hooks/community", json={"type": "stats", "members": 10}, headers={"Authorization": "Bearer x"}).status_code == 401


def test_conta_membros_entradas_e_saidas(bot, member):
    assert member.get("/api/community").json()["members"] is None  # o bot ainda não mandou nada
    assert bot.post("/hooks/community", json={"type": "stats", "members": 120}, headers=AUTH).json() == {"ok": True}
    for _ in range(3):
        bot.post("/hooks/community", json={"type": "join", "members": 121}, headers=AUTH)
    bot.post("/hooks/community", json={"type": "leave", "members": 122}, headers=AUTH)
    c = member.get("/api/community").json()
    assert c["members"] == 122 and c["today"] == {"joins": 3, "leaves": 1, "net": 2} and c["week"]["joins"] == 3
    assert len(c["days"]) == 30 and c["days"][-1]["joins"] == 3 and c["days"][0]["members"] is None
    assert c["mod"] is None  # membro não vê moderação
    assert member.get("/api/overview").json()["community"]["members"] == 122


def test_moderacao_e_erros_so_para_gestores(bot, manager, member):
    bot.post("/hooks/community", json={"type": "mod", "action": "ban", "target": "troll‮#1", "moderator": "Fabi", "reason": "spam"}, headers=AUTH)
    bot.post("/hooks/community", json={"type": "alert", "level": "error", "text": "github: HTTP 504 ao buscar eventos"}, headers=AUTH)
    mod = manager.get("/api/community").json()["mod"]
    assert [(m["action"], m["subject"]) for m in mod] == [("community.alert", "github: HTTP 504 ao buscar eventos"), ("community.mod", "troll#1")]
    assert mod[1]["detail"] == {"action": "ban", "moderator": "Fabi", "reason": "spam"}  # marca de direção tirada do nome
    assert acts(member) == [] and ("community.mod", "troll#1") in acts(manager, group="community")


@pytest.mark.parametrize("body", [
    {"type": "join", "members": -1},
    {"type": "mod", "action": "delete", "target": "x"},
    {"type": "alert", "text": ""},
    {"type": "stats", "members": 1, "extra": True},
    {"type": "nada"},
])
def test_evento_invalido_da_422(bot, body):
    assert bot.post("/hooks/community", json=body, headers=AUTH).status_code == 422


def test_avisos_do_bot_tem_teto(bot, manager, monkeypatch):
    import activity

    monkeypatch.setattr(activity, "CAP", 3)
    for i in range(5):
        bot.post("/hooks/community", json={"type": "alert", "text": f"erro {i}"}, headers=AUTH)
    assert len(manager.get("/api/community").json()["mod"]) == 3


# ── import de projetos (lab_admin.py import) ──

@pytest.fixture
def plano(tmp_path, monkeypatch):
    monkeypatch.setattr(monitor.socket, "getaddrinfo", lambda *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))])
    data = {"projects": [
        {"slug": "alt", "name": "ALT", "category": "BOT", "status": "ACTIVE", "repo_url": "https://github.com/OFabiano1/AltX",
         "tasks": [{"title": "Corrigir GUILD_ID", "priority": "HIGH", "assign": True}],
         "releases": [{"version": "3.0.6", "title": "discord novo no status", "at": "2026-11-18T12:00:00-03:00"}]},
        {"name": "Site Axolotl BR", "category": "WEBSITE", "status": "ACTIVE",
         "monitors": [{"name": "Site Axolotl BR", "url": "https://axolotl-br.shardweb.app/", "interval_s": 300}]},
    ]}
    f = tmp_path / "plano.json"
    f.write_text(json.dumps(data), encoding="utf-8")
    return f, data


def test_import_cria_uma_vez_e_nao_duplica(app, admin, plano):
    import lab_admin

    f, _ = plano
    assert lab_admin.import_file(str(f)) == "importado: 2 projetos, 1 tarefas, 1 entregas, 1 serviços"
    assert lab_admin.import_file(str(f)) == "importado: 0 projetos, 0 tarefas, 0 entregas, 0 serviços"
    projetos = {p["slug"]: p for p in admin.get("/api/projects").json()}
    assert set(projetos) == {"alt", "site-axolotl-br"} and projetos["alt"]["owner"]["name"] == "User 111"
    t = admin.get("/api/projects/alt/tasks").json()[0]
    assert t["assignee"]["name"] == "User 111" and t["priority"] == "HIGH"
    assert admin.get("/api/releases", params={"project": "alt"}).json()[0]["at"].startswith("2026-11-18")
    assert [m["name"] for m in admin.get("/api/infra").json()["monitors"]] == ["Site Axolotl BR"]
    assert ("project.created", "ALT") in acts(admin)


def test_import_recusa_o_que_a_api_recusa(app, admin, plano, tmp_path):
    import lab_admin

    _, data = plano
    ruim = tmp_path / "ruim.json"
    data["projects"][0]["owner_role"] = "ADMIN"  # campo que não existe
    ruim.write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(ValidationError):
        lab_admin.import_file(str(ruim))
    beat = tmp_path / "beat.json"
    beat.write_text(json.dumps({"projects": [{"name": "Bot", "monitors": [{"name": "Bot", "kind": "HEARTBEAT"}]}]}), encoding="utf-8")
    with pytest.raises(SystemExit):
        lab_admin.import_file(str(beat))
    assert admin.get("/api/projects").json() == []  # nada pela metade: nenhum commit
