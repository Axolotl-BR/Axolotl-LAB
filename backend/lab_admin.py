"""Linha de comando do servidor para quando ninguém consegue entrar (ex.: login do Discord quebrado).

    python backend/lab_admin.py admin-link [--discord-id ID]
    python backend/lab_admin.py set-name NOME [--discord-id ID]

admin-link garante a conta ADMIN do primeiro ID de LAB_ALLOWED_IDS (ou do --discord-id, que precisa estar
na lista) e imprime um link de uso único, válido por 24 h, para definir e-mail e senha do Lab ID dessa conta.
set-name troca o nome de exibição dessa mesma conta (o mesmo que a pessoa faria em Settings).
Quem roda isto já tem acesso ao servidor; nada aqui dá além do que LAB_ALLOWED_IDS já dá.
"""
import argparse
import os
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import db  # noqa: E402
from activity import log  # noqa: E402
from deps import token_hash  # noqa: E402
from models import Invite, User, now  # noqa: E402
from routes_labid import RESET_HOURS, Name  # noqa: E402


def admin_target(discord_id: str | None) -> str:
    allowed = [x.strip() for x in os.environ.get("LAB_ALLOWED_IDS", "").split(",") if x.strip()]
    if not allowed:
        raise SystemExit("LAB_ALLOWED_IDS vazio: defina quem é admin antes")
    target = discord_id or allowed[0]
    if target not in allowed:
        raise SystemExit("esse discord_id não está em LAB_ALLOWED_IDS")
    return target


def open_db():
    engine = db.make_engine(db.database_path())
    db.migrate(engine)
    return db.make_session_factory(engine)()


def admin_link(discord_id: str | None = None) -> str:
    target = admin_target(discord_id)
    import secrets

    with open_db() as dbs:
        u = dbs.query(User).filter_by(discord_id=target).one_or_none()
        if u is None:
            u = User(discord_id=target, name="Admin", role="ADMIN", discord_roles=[])
            dbs.add(u)
        u.role, u.active = "ADMIN", True
        token = secrets.token_urlsafe(32)
        dbs.add(Invite(token_hash=token_hash(token), kind="RESET", role="ADMIN", user=u,
                       expires_at=now() + timedelta(hours=RESET_HOURS)))
        dbs.commit()
    base = os.environ.get("PUBLIC_URL", "http://localhost:5174").rstrip("/")
    return f"{base}/#/convite/{token}"


def set_name(name: str, discord_id: str | None = None) -> str:
    from pydantic import TypeAdapter, ValidationError

    try:
        name = TypeAdapter(Name).validate_python(name)  # mesma regra do Settings: 1 a 100 caracteres visíveis
    except ValidationError:
        raise SystemExit("nome inválido: use de 1 a 100 caracteres visíveis") from None
    target = admin_target(discord_id)
    with open_db() as dbs:
        u = dbs.query(User).filter_by(discord_id=target).one_or_none()
        if u is None:
            raise SystemExit("essa conta ainda não existe: rode admin-link antes")
        old, u.name = u.name, name
        log(dbs, u, "team.renamed", subject=name, detail={"from": old})
        dbs.commit()
    return f"nome trocado: {old} -> {name}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("admin-link").add_argument("--discord-id")
    rn = sub.add_parser("set-name")
    rn.add_argument("name")
    rn.add_argument("--discord-id")
    args = ap.parse_args()
    print(admin_link(args.discord_id) if args.cmd == "admin-link" else set_name(args.name, args.discord_id))
