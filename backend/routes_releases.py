"""Releases e deploys dos projetos.

Ver: qualquer logado. Registrar e apagar: ADMIN e MANAGER. Automação (n8n, GitHub Actions): POST /hooks/deploy com
"Authorization: Bearer <LAB_INGEST_TOKEN>"; sem a variável definida, o gancho fica desligado.
"""
import secrets
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import StringConstraints
from sqlalchemy import select

from activity import log
from deps import aware, current_user, get_db, require_manager
from models import Release, User, now
from routes_projects import get_project, person
from routes_tasks import check_open
from security import StrictModel

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])
hooks = APIRouter(prefix="/hooks")

Version = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]
Notes = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Env = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)]


class ReleaseIn(StrictModel):
    kind: Literal["RELEASE", "DEPLOY"] = "RELEASE"
    version: Version
    title: Title = ""
    notes: Notes = ""
    environment: Env = ""
    at: datetime | None = None  # padrão: agora


class DeployIn(StrictModel):
    project: Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,60}$")]
    version: Version
    environment: Env = "produção"
    title: Title = ""
    notes: Notes = ""


def release_out(r: Release) -> dict:
    p = r.project
    return {
        "id": r.id, "kind": r.kind, "version": r.version, "title": r.title, "notes": r.notes, "environment": r.environment,
        "at": aware(r.at).isoformat(), "source": r.source, "created_by": person(r.created_by),
        "project": {"slug": p.slug, "name": p.name, "icon": p.icon, "color": p.color},
    }


def add_release(dbs, project, actor: User | None, body, kind: str, source: str) -> Release:
    r = Release(project=project, kind=kind, version=body.version, title=body.title, notes=body.notes,
                environment=body.environment, at=getattr(body, "at", None) or now(), source=source,
                created_by_id=actor.id if actor else None)
    dbs.add(r)
    action = "release.deployed" if kind == "DEPLOY" else "release.created"
    log(dbs, actor, action, project=project, subject=f"{project.name} {r.version}",
        detail={"version": r.version, "environment": r.environment, "source": source})
    dbs.commit()
    return r


@router.get("/releases")
def list_releases(project: str = "", limit: int = Query(20, ge=1, le=100), dbs=Depends(get_db)):
    stmt = select(Release).order_by(Release.at.desc(), Release.id.desc()).limit(limit)
    if project:
        stmt = stmt.where(Release.project_id == get_project(dbs, project).id)
    return [release_out(r) for r in dbs.scalars(stmt)]


@router.post("/projects/{slug}/releases", status_code=201)
def create_release(slug: str, body: ReleaseIn, user: User = Depends(require_manager), dbs=Depends(get_db)):
    p = get_project(dbs, slug)
    check_open(p)
    return release_out(add_release(dbs, p, user, body, body.kind, "manual"))


@router.delete("/releases/{release_id}", status_code=204)
def delete_release(release_id: int, user: User = Depends(require_manager), dbs=Depends(get_db)):
    r = dbs.get(Release, release_id)
    if not r:
        raise HTTPException(status_code=404, detail="release não encontrada")
    log(dbs, user, "release.deleted", project=r.project, subject=f"{r.project.name} {r.version}")
    dbs.delete(r)
    dbs.commit()
    return Response(status_code=204)


@hooks.post("/deploy", status_code=201)
def ingest_deploy(body: DeployIn, request: Request, dbs=Depends(get_db)):
    expected = request.app.state.settings.ingest_token
    got = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    if not expected or not secrets.compare_digest(got.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="token inválido ou gancho desligado")
    p = get_project(dbs, body.project)
    return release_out(add_release(dbs, p, None, body, "DEPLOY", "api"))
