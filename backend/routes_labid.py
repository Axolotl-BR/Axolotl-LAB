"""Lab ID: login próprio do Lab (e-mail + senha), com cadastro fechado.

- Conta só nasce de convite: um ADMIN gera um link de uso único (7 dias) já com o papel (MANAGER ou MEMBER).
- Esqueceu a senha: um ADMIN gera um link de redefinição (24 h). O Lab não envia e-mail; o admin repassa o link.
- Primeiro acesso do admin sem Discord: `python backend/lab_admin.py admin-link` no servidor gera o mesmo link.
- ADMIN continua nascendo só de LAB_ALLOWED_IDS (SPEC-0.5.0 §2): quem é admin pelo Discord pode criar o
  próprio Lab ID em "Meu Lab ID" e passar a entrar sem o Discord.
- Senha com scrypt (biblioteca padrão), sal aleatório; o token do link só existe na URL, aqui fica o hash.
- /auth/* já tem rate limit por IP (security.py).
"""
import base64
import logging
import hashlib
import hmac
import re
import secrets
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import AfterValidator, StringConstraints, field_validator

from activity import log
from deps import aware, current_user, find_session, get_db, open_session, require_admin, set_session_cookie, token_hash
from security import StrictModel, client_ip
from models import INVITE_ROLES, Invite, Session, User, now

auth_router = APIRouter(prefix="/auth")
router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])

INVITE_DAYS = 7
RESET_HOURS = 24
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
Password = Annotated[str, StringConstraints(min_length=10, max_length=128)]
# controle e marcas de direção (U+202E etc.) deixariam um nome se passar por outro na tela
HIDDEN = re.compile(r"[\x00-\x1f\x7f​-‏‪-‮⁦-⁩﻿]")


def visible(v: str) -> str:
    if HIDDEN.search(v):
        raise ValueError("o nome tem caracteres invisíveis")
    return v


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100), AfterValidator(visible)]
SCRYPT = {"n": 2**14, "r": 8, "p": 1}  # ~16 MB por verificação: cabe nos 512 MB da ShardCloud


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, dklen=32, **SCRYPT)
    b64 = lambda b: base64.b64encode(b).decode()  # noqa: E731
    return f"scrypt${SCRYPT['n']}${SCRYPT['r']}${SCRYPT['p']}${b64(salt)}${b64(key)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, key = stored.split("$")
        got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), dklen=32)
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(got, base64.b64decode(key))


DUMMY = hash_password(secrets.token_urlsafe(16))  # e-mail inexistente custa o mesmo tempo que senha errada


def clean_email(v: str) -> str:
    v = v.strip().lower()
    if len(v) > 254 or not EMAIL.match(v):
        raise ValueError("e-mail inválido")
    return v


class Credentials(StrictModel):
    email: str
    password: Annotated[str, StringConstraints(max_length=128)]

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return v.strip().lower()[:254]


class Signup(StrictModel):
    name: Name | None = None  # obrigatório no convite; ignorado na redefinição
    email: str | None = None
    password: Password

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return None if v in (None, "") else clean_email(v)


class LabIdIn(StrictModel):
    email: str
    password: Password
    current_password: str | None = None

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return clean_email(v)


class InviteIn(StrictModel):
    email: str | None = None
    role: Literal[INVITE_ROLES] = "MEMBER"  # type: ignore[valid-type]

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return None if v in (None, "") else clean_email(v)


class UserPatch(StrictModel):
    """O que o ADMIN muda em outra pessoa. ADMIN segue nascendo só de LAB_ALLOWED_IDS, por isso não está aqui."""

    active: bool | None = None
    role: Literal[INVITE_ROLES] | None = None  # type: ignore[valid-type]


class NameIn(StrictModel):
    name: Name


def link(request: Request, token: str) -> str:
    return f"{request.app.state.settings.public_url}/#/convite/{token}"


def new_link(dbs, request: Request, **fields) -> tuple[Invite, str]:
    token = secrets.token_urlsafe(32)
    inv = Invite(token_hash=token_hash(token), **fields)
    dbs.add(inv)
    dbs.commit()
    return inv, link(request, token)


def valid_invite(dbs, token: str) -> Invite:
    inv = dbs.query(Invite).filter_by(token_hash=token_hash(token)).one_or_none()
    if not inv or inv.used_at or aware(inv.expires_at) < now() or (inv.kind == "RESET" and not (inv.user and inv.user.active)):
        raise HTTPException(status_code=410, detail="link inválido, usado ou expirado: peça outro a um admin")
    return inv


def email_taken(dbs, email: str, but: int | None = None) -> bool:
    u = dbs.query(User).filter_by(email=email).one_or_none()
    return u is not None and u.id != but


def login_response(request: Request, dbs, user: User) -> JSONResponse:
    token = open_session(dbs, request, user)
    dbs.commit()
    return set_session_cookie(JSONResponse({"ok": True}), token, request.app.state.settings)


# ── público: entrar, abrir e aceitar link ──

LOGIN_TRIES, LOGIN_WINDOW = 10, 900  # por e-mail em 15 min: segura força bruta distribuída entre IPs


@auth_router.post("/password")
def login_password(body: Credentials, request: Request, dbs=Depends(get_db)):
    if not request.app.state.limiter.allow(f"login:{body.email}", LOGIN_TRIES, LOGIN_WINDOW):
        raise HTTPException(status_code=429, detail="muitas tentativas para este e-mail, aguarde alguns minutos")
    u = dbs.query(User).filter_by(email=body.email).one_or_none()
    ok = verify_password(body.password, u.password_hash if u and u.password_hash else DUMMY)
    if not (ok and u and u.password_hash and u.active):
        logging.getLogger("uvicorn.error").warning("login falhou: ip=%s", client_ip(request))
        # o e-mail digitado não é guardado (pode ser uma senha no campo errado); só a conta, quando ela existe
        log(dbs, u, "auth.login_failed", subject=u.name if u else "", ip=client_ip(request))
        dbs.commit()
        raise HTTPException(status_code=401, detail="e-mail ou senha incorretos")
    log(dbs, u, "auth.login", subject=u.name, detail={"method": "lab_id"}, ip=client_ip(request))
    return login_response(request, dbs, u)


@auth_router.get("/invite/{token}")
def read_invite(token: str, dbs=Depends(get_db)):
    inv = valid_invite(dbs, token)
    return {
        "kind": inv.kind, "role": inv.role,
        "email": inv.user.email if inv.kind == "RESET" else inv.email,
        "name": inv.user.name if inv.kind == "RESET" else None,
    }


@auth_router.post("/invite/{token}")
def accept_invite(token: str, body: Signup, request: Request, dbs=Depends(get_db)):
    inv = valid_invite(dbs, token)
    if inv.kind == "RESET":
        u = inv.user
        if not u.email:  # conta sem Lab ID ainda (ex.: admin do Discord pelo lab_admin.py): o link também define o e-mail
            if not body.email:
                raise HTTPException(status_code=422, detail="informe o e-mail")
            if email_taken(dbs, body.email):
                raise HTTPException(status_code=409, detail="já existe uma conta com este e-mail")
            u.email = body.email
        dbs.query(Session).filter_by(user_id=u.id).delete()  # senha nova derruba os logins antigos
        u.password_hash = hash_password(body.password)
        log(dbs, u, "auth.password_reset", subject=u.name, ip=client_ip(request))
    else:
        email = inv.email or body.email
        if not email or not body.name:
            raise HTTPException(status_code=422, detail="informe nome e e-mail")
        if inv.email and body.email and body.email != inv.email:
            raise HTTPException(status_code=422, detail="este convite é para outro e-mail")
        if email_taken(dbs, email):
            raise HTTPException(status_code=409, detail="já existe uma conta com este e-mail")
        u = User(name=body.name, email=email, password_hash=hash_password(body.password), role=inv.role)
        dbs.add(u)
        log(dbs, u, "team.joined", subject=u.name, detail={"role": inv.role})
    inv.used_at = now()
    return login_response(request, dbs, u)


# ── logado: o próprio Lab ID ──

@router.put("/me/lab-id")
def set_own_lab_id(body: LabIdIn, request: Request, user: User = Depends(current_user), dbs=Depends(get_db)):
    if user.password_hash and not verify_password(body.current_password or "", user.password_hash):
        raise HTTPException(status_code=403, detail="senha atual incorreta")
    if email_taken(dbs, body.email, but=user.id):
        raise HTTPException(status_code=409, detail="já existe uma conta com este e-mail")
    log(dbs, user, "auth.password_changed", subject=user.name, detail={"created": not user.password_hash}, ip=client_ip(request))
    user.email = body.email
    user.password_hash = hash_password(body.password)
    keep = find_session(request, dbs)  # trocou a senha: os outros logins (talvez de quem a roubou) caem
    dbs.query(Session).filter(Session.user_id == user.id, Session.id != (keep.id if keep else 0)).delete()
    dbs.commit()
    return {"email": user.email, "has_lab_id": True}


@router.patch("/me")
def rename(body: NameIn, user: User = Depends(current_user), dbs=Depends(get_db)):
    """O próprio nome no Lab. Vale para todos os logins (o do Discord não sobrescreve mais)."""
    if body.name != user.name:
        log(dbs, user, "team.renamed", subject=body.name, detail={"from": user.name})
        user.name = body.name
        dbs.commit()
    return {"name": user.name}


# ── ADMIN: pessoas, convites e redefinição ──

def user_out(u: User) -> dict:
    return {
        "id": u.id, "name": u.name, "email": u.email, "role": u.role, "active": u.active,
        "avatar": u.avatar, "discord_id": u.discord_id, "has_lab_id": bool(u.password_hash),
        "last_login_at": aware(u.last_login_at).isoformat() if u.last_login_at else None,
    }


@router.get("/admin/users", dependencies=[Depends(require_admin)])
def list_users(dbs=Depends(get_db)):
    return [user_out(u) for u in dbs.query(User).order_by(User.name)]


def target(dbs, user_id: int, me: User) -> User:
    u = dbs.get(User, user_id)
    if not u:
        raise HTTPException(status_code=404, detail="pessoa não encontrada")
    if u.id == me.id or u.role == "ADMIN":
        raise HTTPException(status_code=403, detail="admins são definidos em LAB_ALLOWED_IDS, não aqui")
    return u


@router.patch("/admin/users/{user_id}")
def update_user(user_id: int, body: UserPatch, me: User = Depends(require_admin), dbs=Depends(get_db)):
    u = target(dbs, user_id, me)
    if body.active is None and body.role is None:
        raise HTTPException(status_code=422, detail="nada para mudar")
    if body.role is not None and body.role != u.role:  # vale na próxima requisição: o papel é lido do banco a cada uma
        log(dbs, me, "access.role", subject=u.name, detail={"from": u.role, "to": body.role})
        u.role = body.role
    if body.active is not None and body.active != u.active:
        log(dbs, me, "access.reactivated" if body.active else "access.deactivated", subject=u.name)
        u.active = body.active
        if not body.active:
            dbs.query(Session).filter_by(user_id=u.id).delete()
    dbs.commit()
    return user_out(u)


@router.post("/admin/users/{user_id}/reset", status_code=201)
def reset_link(user_id: int, request: Request, me: User = Depends(require_admin), dbs=Depends(get_db)):
    u = target(dbs, user_id, me)
    if not u.active:
        raise HTTPException(status_code=409, detail="reative a conta antes")
    log(dbs, me, "access.reset_link", subject=u.name)
    _, url = new_link(dbs, request, kind="RESET", role=u.role, user_id=u.id, created_by_id=me.id,
                      expires_at=now() + timedelta(hours=RESET_HOURS))
    return {"url": url, "expires_hours": RESET_HOURS}


def invite_out(i: Invite) -> dict:
    return {"id": i.id, "email": i.email, "role": i.role, "expires_at": aware(i.expires_at).isoformat()}


@router.get("/admin/invites", dependencies=[Depends(require_admin)])
def list_invites(dbs=Depends(get_db)):
    q = dbs.query(Invite).filter(Invite.kind == "INVITE", Invite.used_at.is_(None), Invite.expires_at > now())
    return [invite_out(i) for i in q.order_by(Invite.created_at.desc())]


@router.post("/admin/invites", status_code=201)
def create_invite(body: InviteIn, request: Request, me: User = Depends(require_admin), dbs=Depends(get_db)):
    if body.email and email_taken(dbs, body.email):
        raise HTTPException(status_code=409, detail="já existe uma conta com este e-mail")
    log(dbs, me, "access.invite_created", subject=body.email or "", detail={"role": body.role})
    inv, url = new_link(dbs, request, kind="INVITE", email=body.email, role=body.role, created_by_id=me.id,
                        expires_at=now() + timedelta(days=INVITE_DAYS))
    return invite_out(inv) | {"url": url}  # o link só aparece aqui, uma vez


@router.delete("/admin/invites/{invite_id}", status_code=204)
def revoke_invite(invite_id: int, me: User = Depends(require_admin), dbs=Depends(get_db)):
    inv = dbs.get(Invite, invite_id)
    if not inv or inv.kind != "INVITE":
        raise HTTPException(status_code=404, detail="convite não encontrado")
    log(dbs, me, "access.invite_revoked", subject=inv.email or "", detail={"role": inv.role})
    dbs.delete(inv)
    dbs.commit()
    return Response(status_code=204)
