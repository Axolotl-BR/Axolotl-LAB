"""Dependências de request: banco, usuário logado e checagem de papel (sempre no servidor)."""
import hashlib
from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request

from access import is_team, sync_roles
from models import Session, User, now

COOKIE = "lab_sid"


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)  # SQLite devolve datas sem fuso


def get_db(request: Request):
    with request.app.state.Sessions() as dbs:
        yield dbs


def find_session(request: Request, dbs) -> Session | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    s = dbs.query(Session).filter_by(token_hash=token_hash(token)).one_or_none()
    return s if s and aware(s.expires_at) > now() else None


def current_user(request: Request, dbs=Depends(get_db)) -> User:
    s = find_session(request, dbs)
    if not s:
        raise HTTPException(status_code=401, detail="não autenticado")
    u, cfg = s.user, request.app.state.settings
    sync_roles(cfg, u)
    if not is_team(cfg, u.discord_id or "", u.discord_roles or []):
        # perdeu o acesso (saiu da lista ou perdeu o cargo): derruba todas as sessões da pessoa agora
        dbs.query(Session).filter_by(user_id=u.id).delete()
        dbs.commit()
        raise HTTPException(status_code=401, detail="acesso revogado")
    # shortcut: ADMIN só nasce de LAB_ALLOWED_IDS (não há tela de cargos ainda); reavaliar na 0.8.0
    if u.role == "ADMIN" and u.discord_id not in cfg.allowed_ids:
        u.role = "MEMBER"
    dbs.commit()
    return u


def require_manager(user: User = Depends(current_user)) -> User:
    if user.role not in ("ADMIN", "MANAGER"):
        raise HTTPException(status_code=403, detail="sem permissão")
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if user.role != "ADMIN":
        raise HTTPException(status_code=403, detail="sem permissão")
    return user
