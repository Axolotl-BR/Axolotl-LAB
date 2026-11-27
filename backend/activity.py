"""Activity: histórico do Lab e registro de auditoria (quem fez o quê, quando e em qual projeto).

Cada rota que muda algo chama log() antes do próprio commit: a mudança e o registro entram juntos.
Quem vê cada registro sai do prefixo da ação (models.SCOPES): trabalho do time é de todos, dinheiro de
ADMIN/MANAGER, acesso e contas só de ADMIN. O IP só é guardado em evento de login e só ADMIN vê.
"""
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select

from deps import aware, current_user, get_db
from models import SCOPES, Activity, User, now

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])

PREFIX_SCOPE = {"auth.": "ADMIN", "access.": "ADMIN", "finance.": "MANAGER", "community.": "MANAGER"}
GROUPS = {
    "work": ("project.", "task.", "file.", "calendar.", "team."),
    "ops": ("infra.", "release."),
    "access": ("auth.", "access."),
    "finance": ("finance.",),
    "community": ("community.",),
}
# falha de login e aviso de erro do bot: um loop ou ataque não enche o histórico
CAPPED, CAP, CAP_WINDOW = ("auth.login_failed", "auth.denied", "community.alert"), 100, timedelta(minutes=10)


def scope_of(action: str) -> str:
    return next((s for prefix, s in PREFIX_SCOPE.items() if action.startswith(prefix)), "TEAM")


def log(dbs, actor: User | None, action: str, *, project=None, subject: str = "", detail: dict | None = None, ip: str | None = None) -> None:
    """Anota no histórico. Quem chama faz o commit, junto com a mudança."""
    if action in CAPPED:
        recent = dbs.scalar(select(func.count()).where(Activity.action == action, Activity.at > now() - CAP_WINDOW))
        if recent >= CAP:
            # shortcut: sob força bruta, só as 100 primeiras falhas de cada 10 min vão para o histórico; os limites por IP e e-mail seguem valendo
            return
    dbs.add(Activity(
        actor=actor, action=action, scope=scope_of(action), project=project,
        subject=(subject or "")[:200], detail=detail or {}, ip=ip,
    ))


def activity_out(a: Activity, viewer: User) -> dict:
    from routes_projects import person  # import tardio: routes_projects importa este módulo

    p = a.project
    return {
        "id": a.id, "at": aware(a.at).isoformat(), "action": a.action, "actor": person(a.actor),
        "project": p and {"slug": p.slug, "name": p.name, "icon": p.icon, "color": p.color},
        "subject": a.subject, "detail": a.detail, "ip": a.ip if viewer.role == "ADMIN" else None,
    }


@router.get("/activity")
def list_activity(
    project: str = "",
    group: str = "",
    actor: str = Query("", pattern=r"^(|system|\d{1,9})$"),  # id da pessoa, ou "system" para o que o Lab fez sozinho
    before: int | None = None,
    limit: int = Query(50, ge=1, le=100),
    user: User = Depends(current_user),
    dbs=Depends(get_db),
):
    from routes_projects import get_project  # import tardio: routes_projects importa este módulo

    stmt = select(Activity).where(Activity.scope.in_(SCOPES.get(user.role, ("TEAM",))))
    if project:
        stmt = stmt.where(Activity.project_id == get_project(dbs, project).id)
    if actor:
        stmt = stmt.where(Activity.actor_id.is_(None) if actor == "system" else Activity.actor_id == int(actor))
    if group in GROUPS:
        stmt = stmt.where(or_(*(Activity.action.startswith(p, autoescape=True) for p in GROUPS[group])))
    if before:
        stmt = stmt.where(Activity.id < before)
    return [activity_out(a, user) for a in dbs.scalars(stmt.order_by(Activity.id.desc()).limit(limit))]
