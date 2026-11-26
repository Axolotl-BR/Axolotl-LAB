"""Camada de segurança: SQL injection, corpo estrito (mass assignment), limites de requisição e headers."""
import ast
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from test_projects import admin, app, env, lab, login, manager, member  # noqa: F401  (fixtures)

import security

BACKEND = Path(__file__).resolve().parent.parent
PAYLOADS = [
    "' OR '1'='1",
    "'; DROP TABLE projects; --",
    '" OR 1=1 --',
    "1); DELETE FROM users; --",
    "' UNION SELECT password_hash FROM users --",
    "%",
    "_",
    "\\",
]


# ── SQL injection ──

def test_nenhum_sql_montado_com_texto():
    """Guarda de regressão: SQL cru só com texto fixo. Valor de usuário vai sempre como parâmetro (ORM)."""
    sinks = {"execute", "executemany", "executescript", "exec_driver_sql", "text"}
    bad = []
    for f in BACKEND.rglob("*.py"):
        if "tests" in f.parts or ".venv" in f.parts:
            continue
        for node in ast.walk(ast.parse(f.read_text(encoding="utf-8"))):
            if not (isinstance(node, ast.Call) and node.args):
                continue
            name = getattr(node.func, "attr", None) or getattr(node.func, "id", None)
            arg = node.args[0]
            built = isinstance(arg, (ast.JoinedStr, ast.BinOp)) or (isinstance(arg, ast.Call) and getattr(arg.func, "attr", "") == "format")
            if name in sinks and built:
                bad.append(f"{f.relative_to(BACKEND)}:{node.lineno}")
    assert bad == [], f"SQL montado com texto: {bad}"


@pytest.mark.parametrize("p", PAYLOADS)
def test_payload_de_sql_injection_vira_texto(app, manager, p):
    manager.post("/api/projects", json={"name": "ALT Bot"})
    assert manager.get("/api/projects", params={"q": p}).json() == []  # nada bate, nem o curinga % pega tudo
    assert manager.get(f"/api/projects/{quote(p, safe='')}").status_code == 404
    assert manager.get("/api/calendar", params={"month": p}).status_code == 422
    assert manager.get("/api/files", params={"project": p}).status_code == 404
    assert manager.get("/api/activity", params={"project": p}).status_code == 404
    t = manager.post("/api/projects/alt-bot/tasks", json={"title": p}).json()
    assert t["title"] == p  # guardado ao pé da letra
    assert TestClient(app).post("/auth/password", json={"email": p, "password": p}).status_code == 401
    # o banco continua inteiro
    assert [x["name"] for x in manager.get("/api/projects").json()] == ["ALT Bot"]
    assert len(manager.get("/api/members").json()) == 1


def test_curinga_do_like_e_escapado_na_busca(manager):
    manager.post("/api/projects", json={"name": "ALT Bot"})
    for q in ("%%", "__", "%_"):
        assert manager.get("/api/search", params={"q": q}).json() == {"projects": [], "tasks": [], "people": []}
    assert [p["name"] for p in manager.get("/api/search", params={"q": "alt"}).json()["projects"]] == ["ALT Bot"]


# ── corpo estrito: campo desconhecido nunca é aceito em silêncio ──

@pytest.mark.parametrize("method,path,body", [
    ("post", "/api/projects", {"name": "X", "id": 99}),
    ("patch", "/api/projects/alt-bot", {"owner": {"id": 1}}),
    ("post", "/api/projects/alt-bot/tasks", {"title": "T", "project_id": 2}),
    ("post", "/api/finance", {"kind": "IN", "amount_cents": 100, "description": "x", "date": "2026-12-01", "created_by_id": 1}),
    ("post", "/api/calendar/events", {"title": "Natal", "date": "2026-12-25", "id": 1}),
    ("post", "/api/todos", {"title": "x", "user_id": 1}),
    ("patch", "/api/me", {"name": "Fabi", "role": "ADMIN"}),
    ("put", "/api/me/lab-id", {"email": "a@b.co", "password": "senha-forte-123", "role": "ADMIN"}),
    ("post", "/api/admin/invites", {"role": "MEMBER", "created_by_id": 9}),
])
def test_campo_desconhecido_da_422(admin, method, path, body):
    admin.post("/api/projects", json={"name": "ALT Bot"})
    r = getattr(admin, method)(path, json=body)
    assert r.status_code == 422, r.text


def test_admin_nao_promove_ninguem_a_admin_pela_api(admin, member):
    uid = next(u["id"] for u in admin.get("/api/admin/users").json() if u["name"] == "User 333")
    assert admin.patch(f"/api/admin/users/{uid}", json={"role": "ADMIN"}).status_code == 422
    assert member.get("/api/me").json()["role"] == "MEMBER"


# ── limites ──

def test_corpo_sem_tamanho_e_recusado(manager):
    def chunks():
        yield b'{"name": "x"}'

    r = manager.post("/api/projects", content=chunks(), headers={"content-type": "application/json"})
    assert r.status_code == 411


def test_limite_de_escrita_por_ip(monkeypatch, member):
    monkeypatch.setattr(security, "API_WRITE_LIMIT", 3)
    codes = [member.post("/api/todos", json={"title": f"t{i}"}).status_code for i in range(5)]
    assert codes == [201, 201, 201, 429, 429]
    assert member.get("/api/todos").status_code == 200  # leitura tem limite próprio, bem maior


def test_rate_limiter_esquece_chaves_velhas():
    rl = security.RateLimiter()
    for i in range(10_001):
        rl.hits[f"ip{i}"].append(-10_000.0)  # vistos há muito tempo
    assert rl.allow("novo", 1, 60)
    assert len(rl.hits) == 1


# ── headers ──

def test_headers_novos(app):
    r = TestClient(app).get("/api/me")
    csp = r.headers["content-security-policy"]
    assert "object-src 'none'" in csp and "frame-ancestors 'none'" in csp and "script-src 'self';" in csp
    assert r.headers["x-permitted-cross-domain-policies"] == "none"
    assert r.headers["cache-control"] == "no-store"
