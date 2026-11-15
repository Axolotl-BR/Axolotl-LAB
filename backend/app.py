"""Axolotl Lab: backend com login por Discord OAuth2.

Só entra quem é da equipe: ID do Discord em LAB_ALLOWED_IDS ou algum cargo do servidor em
LAB_ALLOWED_ROLE_IDS. Sem nenhuma das duas listas ninguém entra (falha fechada).
O token do Discord é usado uma vez para ler o perfil e jogado fora. A sessão de login fica no banco
(cookie com token aleatório, só o hash é guardado), então dá para revogar. O cookie assinado do
SessionMiddleware serve apenas para o `state` do OAuth.
"""
import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

import db
import security
from models import Session, User, now

SESSION_DAYS = 7
COOKIE = "lab_sid"

DISCORD = "https://discord.com/api/v10"


def env_list(name: str) -> set[str]:
    return {x.strip() for x in os.environ.get(name, "").split(",") if x.strip()}


class Settings:
    """Lê o ambiente na hora de criar o app, para os testes poderem trocar valores."""

    def __init__(self) -> None:
        self.client_id = os.environ.get("DISCORD_CLIENT_ID", "")
        self.client_secret = os.environ.get("DISCORD_CLIENT_SECRET", "")
        self.secret_key = os.environ.get("SECRET_KEY", "")
        self.public_url = os.environ.get("PUBLIC_URL", "http://localhost:5174").rstrip("/")
        # servidor Axolotl BR (id público do guild)
        self.guild_id = os.environ.get("DISCORD_GUILD_ID", "994118849731506306")
        self.allowed_ids = env_list("LAB_ALLOWED_IDS")
        self.allowed_roles = env_list("LAB_ALLOWED_ROLE_IDS")
        self.cookie_secure = os.environ.get("COOKIE_SECURE", "0") == "1"
        self.db_path = db.database_path()

    @property
    def redirect_uri(self) -> str:
        return f"{self.public_url}/auth/callback"


def is_team(settings: Settings, user_id: str, roles: list[str]) -> bool:
    return user_id in settings.allowed_ids or bool(settings.allowed_roles & set(roles))


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)  # SQLite devolve datas sem fuso


def discord_profile(settings: Settings, code: str) -> tuple[dict, list[str]]:
    """Troca o code por token, lê perfil e cargos no servidor. O token não sai daqui."""
    with httpx.Client(timeout=10) as http:
        tok = http.post(
            f"{DISCORD}/oauth2/token",
            data={
                "client_id": settings.client_id,
                "client_secret": settings.client_secret,
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": settings.redirect_uri,
            },
        )
        tok.raise_for_status()
        auth = {"Authorization": f"Bearer {tok.json()['access_token']}"}
        user = http.get(f"{DISCORD}/users/@me", headers=auth)
        user.raise_for_status()
        member = http.get(f"{DISCORD}/users/@me/guilds/{settings.guild_id}/member", headers=auth)
        # 404 = a pessoa não está no servidor: sem cargos, e só o allowlist de IDs vale
        roles = member.json().get("roles", []) if member.status_code == 200 else []
        return user.json(), roles


def create_app() -> FastAPI:
    settings = Settings()
    if len(settings.secret_key) < 32:
        raise RuntimeError("SECRET_KEY ausente ou curta demais (mínimo 32 caracteres)")

    app = FastAPI(title="Axolotl Lab", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.secret_key,
        session_cookie="lab_session",
        max_age=60 * 60 * 24 * 7,
        same_site="lax",
        https_only=settings.cookie_secure,
    )
    security.install(app, settings.public_url)

    engine = db.make_engine(settings.db_path)
    db.migrate(engine)
    Sessions = db.make_session_factory(engine)

    def current_session(request: Request, dbs) -> Session | None:
        token = request.cookies.get(COOKIE)
        if not token:
            return None
        s = dbs.query(Session).filter_by(token_hash=token_hash(token)).one_or_none()
        return s if s and aware(s.expires_at) > now() else None

    @app.get("/auth/login")
    def login(request: Request):
        if not settings.client_id or not settings.client_secret:
            raise HTTPException(status_code=503, detail="login ainda não configurado")
        state = secrets.token_urlsafe(24)
        request.session["state"] = state
        query = urlencode(
            {
                "client_id": settings.client_id,
                "redirect_uri": settings.redirect_uri,
                "response_type": "code",
                "scope": "identify guilds.members.read",
                "state": state,
                "prompt": "none",
            }
        )
        return RedirectResponse(f"{DISCORD}/oauth2/authorize?{query}")

    @app.get("/auth/callback")
    def callback(request: Request, code: str = "", state: str = ""):
        expected = request.session.pop("state", "")
        if not code or not expected or not secrets.compare_digest(state, expected):
            return RedirectResponse("/?erro=login", status_code=303)
        try:
            user, roles = discord_profile(settings, code)
        except httpx.HTTPError:
            return RedirectResponse("/?erro=login", status_code=303)
        if not is_team(settings, user["id"], roles):
            return RedirectResponse("/?erro=sem_acesso", status_code=303)
        with Sessions() as dbs:
            u = dbs.query(User).filter_by(discord_id=user["id"]).one_or_none()
            if u is None:
                u = User(discord_id=user["id"], name="", role="MEMBER")
                dbs.add(u)
            u.name = user.get("global_name") or user["username"]
            u.avatar = user.get("avatar")
            u.last_login_at = now()
            # IDs do LAB_ALLOWED_IDS são os admins; o cargo de quem já existe nunca é rebaixado aqui
            if user["id"] in settings.allowed_ids:
                u.role = "ADMIN"
            token = secrets.token_urlsafe(32)
            dbs.add(
                Session(
                    user=u,
                    token_hash=token_hash(token),
                    expires_at=now() + timedelta(days=SESSION_DAYS),
                    user_agent=request.headers.get("user-agent", "")[:200] or None,
                )
            )
            dbs.query(Session).filter(Session.expires_at < now()).delete()
            dbs.commit()
        response = RedirectResponse("/", status_code=303)
        response.set_cookie(
            COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True,
            samesite="lax", secure=settings.cookie_secure,
        )
        return response

    @app.post("/auth/logout")
    def logout(request: Request):
        request.session.clear()
        with Sessions() as dbs:
            s = current_session(request, dbs)
            if s:
                dbs.delete(s)
                dbs.commit()
        response = JSONResponse({"ok": True})
        response.delete_cookie(COOKIE)
        return response

    @app.get("/api/me")
    def me(request: Request):
        with Sessions() as dbs:
            s = current_session(request, dbs)
            if not s:
                raise HTTPException(status_code=401, detail="não autenticado")
            u = s.user
            return {"id": u.id, "discord_id": u.discord_id, "name": u.name, "avatar": u.avatar, "role": u.role}

    # frontend compilado (produção): um processo só. Em dev o Vite serve e faz proxy.
    dist = Path(__file__).resolve().parent.parent / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="web")
    return app


app = create_app() if os.environ.get("SECRET_KEY") else None
