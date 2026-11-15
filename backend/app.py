"""Axolotl Lab: backend com login por Discord OAuth2.

Só entra quem é da equipe: ID do Discord em LAB_ALLOWED_IDS ou algum cargo do servidor em
LAB_ALLOWED_ROLE_IDS. Sem nenhuma das duas listas ninguém entra (falha fechada).
O token do Discord é usado uma vez para ler o perfil e jogado fora; a sessão é só um cookie assinado.
"""
import os
import secrets
from pathlib import Path
from urllib.parse import urlencode

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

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

    @property
    def redirect_uri(self) -> str:
        return f"{self.public_url}/auth/callback"


def is_team(settings: Settings, user_id: str, roles: list[str]) -> bool:
    return user_id in settings.allowed_ids or bool(settings.allowed_roles & set(roles))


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
        request.session["user"] = {
            "id": user["id"],
            "name": user.get("global_name") or user["username"],
            "avatar": user.get("avatar"),
        }
        return RedirectResponse("/", status_code=303)

    @app.post("/auth/logout")
    def logout(request: Request):
        request.session.clear()
        return JSONResponse({"ok": True})

    @app.get("/api/me")
    def me(request: Request):
        user = request.session.get("user")
        if not user:
            raise HTTPException(status_code=401, detail="não autenticado")
        return user

    # frontend compilado (produção): um processo só. Em dev o Vite serve e faz proxy.
    dist = Path(__file__).resolve().parent.parent / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="web")
    return app


app = create_app() if os.environ.get("SECRET_KEY") else None
