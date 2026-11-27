"""Linha de comando do servidor para quando ninguém consegue entrar (ex.: login do Discord quebrado).

    python backend/lab_admin.py admin-link [--discord-id ID]
    python backend/lab_admin.py set-name NOME [--discord-id ID]
    python backend/lab_admin.py import ARQUIVO.json [--discord-id ID]

admin-link garante a conta ADMIN do primeiro ID de LAB_ALLOWED_IDS (ou do --discord-id, que precisa estar
na lista) e imprime um link de uso único, válido por 24 h, para definir e-mail e senha do Lab ID dessa conta.
set-name troca o nome de exibição dessa mesma conta (o mesmo que a pessoa faria em Settings).
import carrega projetos, tarefas, entregas e serviços de um JSON em nome dessa conta (formato em import_file).
Quem roda isto já tem acesso ao servidor; nada aqui dá além do que LAB_ALLOWED_IDS já dá.
"""
import argparse
import json
import os
import re
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import db  # noqa: E402
from activity import log  # noqa: E402
from deps import token_hash  # noqa: E402
from models import Invite, Monitor, Project, Release, Task, User, now  # noqa: E402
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


def import_file(path: str, discord_id: str | None = None) -> str:
    """Carrega {"projects": [{...projeto, "slug"?, "tasks": [...], "releases": [...], "monitors": [...]}]}.

    Só cria, nunca altera nem apaga: projeto que já existe (mesmo slug ou nome), tarefa com o mesmo título no
    projeto, entrega com a mesma versão e tipo e serviço com o mesmo nome ficam como estão. Rodar duas vezes não
    duplica. Tudo passa pelos mesmos modelos da API (campo desconhecido, URL interna e afins são recusados) e entra
    no histórico em nome do admin, que vira responsável dos projetos novos e das tarefas com "assign": true.
    """
    from routes_infra import MonitorIn, valid_url  # imports tardios: puxam o app inteiro
    from routes_projects import ProjectIn, slugify
    from routes_releases import ReleaseIn
    from routes_tasks import TaskIn

    data = json.loads(Path(path).read_text(encoding="utf-8"))
    target = admin_target(discord_id)
    made = {"projetos": 0, "tarefas": 0, "entregas": 0, "serviços": 0}
    with open_db() as dbs:
        admin = dbs.query(User).filter_by(discord_id=target).one_or_none()
        if admin is None:
            raise SystemExit("essa conta ainda não existe: rode admin-link antes")
        for raw in data["projects"]:
            raw = dict(raw)
            tasks, releases, monitors = raw.pop("tasks", []), raw.pop("releases", []), raw.pop("monitors", [])
            slug = raw.pop("slug", None) or slugify(raw["name"])
            if not re.fullmatch(r"[a-z0-9-]{1,60}", slug):
                raise SystemExit(f"slug inválido: {slug}")
            body = ProjectIn(**raw)
            p = dbs.query(Project).filter((Project.slug == slug) | (Project.name == body.name)).first()
            if p is None:
                p = Project(slug=slug, **body.model_dump(exclude={"member_ids", "owner_id"}), owner_id=admin.id)
                dbs.add(p)
                log(dbs, admin, "project.created", project=p, subject=p.name)
                made["projetos"] += 1
            dbs.flush()
            for t in tasks:
                t = dict(t)
                mine = t.pop("assign", False)
                tb = TaskIn(**t, assignee_id=admin.id if mine and p.owner_id == admin.id else None)
                if dbs.query(Task).filter_by(project_id=p.id, title=tb.title).first() is None:
                    dbs.add(Task(project=p, created_by_id=admin.id, **tb.model_dump()))
                    log(dbs, admin, "task.created", project=p, subject=tb.title)
                    made["tarefas"] += 1
            for r in releases:
                rb = ReleaseIn(**r)
                if dbs.query(Release).filter_by(project_id=p.id, version=rb.version, kind=rb.kind).first() is None:
                    dbs.add(Release(project=p, created_by_id=admin.id, source="manual", **rb.model_dump(exclude={"at"}), at=rb.at or now()))
                    log(dbs, admin, "release.created" if rb.kind == "RELEASE" else "release.deployed", project=p, subject=f"{p.name} {rb.version}")
                    made["entregas"] += 1
            for m in monitors:
                mb = MonitorIn(**m)
                if mb.kind != "HTTP" or not mb.url:
                    raise SystemExit("o import só cria monitor HTTP (o link do heartbeat é criado na tela, para aparecer uma vez)")
                if dbs.query(Monitor).filter_by(name=mb.name).first() is None:
                    dbs.add(Monitor(name=mb.name, kind="HTTP", url=valid_url(mb.url), interval_s=mb.interval_s, project=p,
                                    created_by_id=admin.id, status="UNKNOWN", fails=0, last_error=""))
                    log(dbs, admin, "infra.added", project=p, subject=mb.name, detail={"kind": "HTTP"})
                    made["serviços"] += 1
        dbs.commit()
    return "importado: " + ", ".join(f"{n} {k}" for k, n in made.items())


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("admin-link").add_argument("--discord-id")
    rn = sub.add_parser("set-name")
    rn.add_argument("name")
    rn.add_argument("--discord-id")
    im = sub.add_parser("import")
    im.add_argument("file")
    im.add_argument("--discord-id")
    args = ap.parse_args()
    if args.cmd == "admin-link":
        print(admin_link(args.discord_id))
    elif args.cmd == "set-name":
        print(set_name(args.name, args.discord_id))
    else:
        print(import_file(args.file, args.discord_id))
