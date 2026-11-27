"""Axolotl Lab: backend com login por Lab ID (e-mail + senha, ver routes_labid.py) ou Discord OAuth2.

Só entra quem é da equipe: ID do Discord em LAB_ALLOWED_IDS ou algum cargo do servidor em
LAB_ALLOWED_ROLE_IDS. Sem nenhuma das duas listas ninguém entra (falha fechada).
O token do Discord é usado uma vez para ler o perfil e jogado fora. A sessão de login fica no banco
(cookie com token aleatório, só o hash é guardado), então dá para revogar. O cookie assinado do
SessionMiddleware serve apenas para o `state` do OAuth.
"""
import asyncio
import logging
import os
import secrets
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlencode

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from starlette.background import BackgroundTask
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

import db
import monitor
import security
from access import DISCORD, is_team  # noqa: F401  (is_team é reexportado para os testes)
from activity import log, router as activity_router
from deps import COOKIE, current_user, find_session, open_session, require_admin, set_session_cookie
from models import User, now
from routes_community import hooks as community_hooks, router as community_router
from routes_infra import hooks as infra_hooks, router as infra_router
from routes_site import hooks as site_hooks, router as site_router
from routes_projects import router as projects_router
from routes_releases import hooks as release_hooks, router as releases_router
from routes_todos import router as todos_router
from routes_tasks import router as tasks_router
from routes_labid import auth_router as labid_auth_router, router as labid_router
from routes_calendar import router as calendar_router
from routes_files import router as files_router
from routes_finance import router as finance_router
from routes_reports import router as reports_router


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
        # opcional: com o token do bot (TOKEN, igual ao .env do ALT), os cargos são relidos do Discord a cada 5 min (revogação rápida)
        self.bot_token = os.environ.get("TOKEN") or os.environ.get("DISCORD_BOT_TOKEN", "")
        # seguro por padrão: Secure sempre que o endereço público é https; COOKIE_SECURE=0/1 força o contrário
        explicit = os.environ.get("COOKIE_SECURE")
        self.cookie_secure = explicit == "1" if explicit in ("0", "1") else self.public_url.startswith("https://")
        self.db_path = db.database_path()
        # Infrastructure: o loop do monitor (LAB_MONITORS=0 desliga), alerta fora do Lab e o gancho de deploy
        self.monitors = os.environ.get("LAB_MONITORS", "1") != "0"
        self.alert_webhook = os.environ.get("LAB_ALERT_WEBHOOK", "")
        self.ingest_token = os.environ.get("LAB_INGEST_TOKEN", "")

    @property
    def redirect_uri(self) -> str:
        return f"{self.public_url}/auth/callback"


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

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        task = asyncio.create_task(monitor.run(app)) if settings.monitors else None
        yield
        if task:
            task.cancel()

    app = FastAPI(title="Axolotl Lab", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.secret_key,
        session_cookie="lab_session",
        max_age=60 * 10,  # só guarda o state do OAuth durante o login
        same_site="lax",
        https_only=settings.cookie_secure,
    )
    app.state.settings = settings
    security.install(app, settings.public_url)

    engine = db.make_engine(settings.db_path)
    db.migrate(engine)
    Sessions = db.make_session_factory(engine)
    app.state.Sessions = Sessions
    app.include_router(projects_router)
    app.include_router(tasks_router)
    app.include_router(labid_auth_router)
    app.include_router(labid_router)
    app.include_router(calendar_router)
    app.include_router(files_router)
    app.include_router(finance_router)
    app.include_router(reports_router)
    app.include_router(activity_router)
    app.include_router(todos_router)
    app.include_router(infra_router)
    app.include_router(infra_hooks)
    app.include_router(releases_router)
    app.include_router(release_hooks)
    app.include_router(community_router)
    app.include_router(community_hooks)
    app.include_router(site_router)
    app.include_router(site_hooks)

    @app.get("/auth/login")
    def login(request: Request):
        if not settings.client_id or not settings.client_secret:
            # navegação direta: mostra o aviso na tela de login em vez de JSON cru
            return RedirectResponse("/?erro=config", status_code=303)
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
            # o ID do Discord é público; o log serve para o admin saber o que pôr em LAB_ALLOWED_IDS
            logging.getLogger("uvicorn.error").warning("login negado: discord_id=%s", user["id"])
            with Sessions() as dbs:
                log(dbs, None, "auth.denied", subject=f"discord {user['id']}", ip=security.client_ip(request))
                dbs.commit()
            return RedirectResponse("/?erro=sem_acesso", status_code=303)
        with Sessions() as dbs:
            u = dbs.query(User).filter_by(discord_id=user["id"]).one_or_none()
            if u is not None and not u.active:
                return RedirectResponse("/?erro=sem_acesso", status_code=303)
            if u is None:  # o nome do Discord só batiza a conta nova; depois quem manda é o Settings do Lab
                u = User(discord_id=user["id"], name=(user.get("global_name") or user["username"])[:100], role="MEMBER")
                dbs.add(u)
            u.avatar = user.get("avatar")
            u.last_login_at = now()
            u.discord_roles = roles
            u.roles_checked_at = now()
            # IDs do LAB_ALLOWED_IDS são os admins; o cargo de quem já existe nunca é rebaixado aqui
            if user["id"] in settings.allowed_ids:
                u.role = "ADMIN"
            token = open_session(dbs, request, u)
            log(dbs, u, "auth.login", subject=u.name, detail={"method": "discord"}, ip=security.client_ip(request))
            dbs.commit()
        return set_session_cookie(RedirectResponse("/", status_code=303), token, settings)

    @app.post("/auth/logout")
    def logout(request: Request):
        request.session.clear()
        with Sessions() as dbs:
            s = find_session(request, dbs)
            if s:
                dbs.delete(s)
                dbs.commit()
        response = JSONResponse({"ok": True})
        response.delete_cookie(COOKIE)
        return response

    @app.get("/api/me")
    def me(u: User = Depends(current_user)):
        return {
            "id": u.id, "discord_id": u.discord_id, "name": u.name, "avatar": u.avatar, "role": u.role,
            "email": u.email, "has_lab_id": bool(u.password_hash),
        }

    @app.get("/api/admin/backup", dependencies=[Depends(require_admin)])
    def download_backup():
        """Snapshot do banco para guardar fora da ShardCloud (só ADMIN). Ver db.backup."""
        tmp = Path(tempfile.mkdtemp()) / "lab-backup.db"
        db.backup(engine, tmp)
        stamp = now().strftime("%Y%m%d-%H%M%S")
        return FileResponse(
            tmp, media_type="application/octet-stream", filename=f"lab-backup-{stamp}.db",
            background=BackgroundTask(lambda: (tmp.unlink(missing_ok=True), tmp.parent.rmdir())),
        )

    # frontend compilado (produção): um processo só. Em dev o Vite serve e faz proxy.
    dist = Path(__file__).resolve().parent.parent / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="web")
    return app


app = create_app() if os.environ.get("SECRET_KEY") else None
