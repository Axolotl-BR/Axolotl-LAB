"""Arquivos: upload, lista, download e exclusão. Conteúdo em data/files (fora do git, junto do banco).

Upload é o corpo cru (PUT) com o nome na query: sem dependência extra de multipart. Download sempre como
anexo, exceto imagens raster comuns (podem abrir no navegador). SVG/HTML nunca abrem inline (evita XSS).
"""
import os
import re
import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import func, select

from activity import log
from deps import aware, current_user, get_db
from models import StoredFile, User
from routes_projects import get_project, person

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])

MAX_FILE = 15 * 1024 * 1024
INLINE = {"image/png", "image/jpeg", "image/gif", "image/webp"}
MIME = re.compile(r"^[\w.+-]+/[\w.+-]+$")


def quota() -> int:
    return int(os.environ.get("LAB_FILES_MAX_MB", "500")) * 1024 * 1024


def folder(request: Request) -> Path:
    f = request.app.state.settings.db_path.parent / "files"
    f.mkdir(parents=True, exist_ok=True)
    return f


def file_out(f: StoredFile) -> dict:
    p = f.project
    return {
        "id": f.id, "name": f.name, "size": f.size, "mime": f.mime, "uploaded_by": person(f.uploaded_by),
        "project": p and {"slug": p.slug, "name": p.name, "color": p.color, "icon": p.icon},
        "previewable": f.mime in INLINE, "created_at": aware(f.created_at).isoformat(),
    }


def clean_name(name: str) -> str:
    name = re.sub(r"[\x00-\x1f/\\]", "", name).strip()[:200]
    if not name or name in (".", ".."):
        raise HTTPException(status_code=422, detail="nome de arquivo inválido")
    return name


def used_space(dbs) -> int:
    return dbs.scalar(select(func.coalesce(func.sum(StoredFile.size), 0)))


@router.get("/files")
def list_files(project: str = "", dbs=Depends(get_db)):
    stmt = select(StoredFile).order_by(StoredFile.created_at.desc(), StoredFile.id.desc())
    if project:
        stmt = stmt.where(StoredFile.project_id == get_project(dbs, project).id)
    return {"files": [file_out(f) for f in dbs.scalars(stmt)], "used": used_space(dbs), "quota": quota(), "max_file": MAX_FILE}


@router.put("/files", status_code=201)
async def upload(request: Request, name: str, project: str = "", user: User = Depends(current_user), dbs=Depends(get_db)):
    name = clean_name(name)
    proj = get_project(dbs, project) if project else None
    declared = int(request.headers.get("content-length") or 0)
    if declared > MAX_FILE:
        raise HTTPException(status_code=413, detail="arquivo maior que 15 MB")
    used = used_space(dbs)
    if used + declared > quota():
        raise HTTPException(status_code=507, detail="espaço de arquivos do Lab cheio")
    mime = request.headers.get("content-type", "").split(";")[0].strip().lower()
    stored = secrets.token_hex(16)
    path = folder(request) / stored
    size = 0
    try:
        with path.open("wb") as out:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_FILE or used + size > quota():  # content-length pode mentir: conta o que chegou
                    raise HTTPException(status_code=413, detail="arquivo maior que 15 MB ou espaço cheio")
                out.write(chunk)
        if size == 0:
            raise HTTPException(status_code=422, detail="arquivo vazio")
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    f = StoredFile(name=name, stored_name=stored, size=size, mime=mime if MIME.match(mime) else "application/octet-stream",
                   project=proj, uploaded_by_id=user.id)
    dbs.add(f)
    log(dbs, user, "file.uploaded", project=proj, subject=name)
    dbs.commit()
    return file_out(f)


def get_file(dbs, file_id: int) -> StoredFile:
    f = dbs.get(StoredFile, file_id)
    if not f:
        raise HTTPException(status_code=404, detail="arquivo não encontrado")
    return f


@router.get("/files/{file_id}/download")
def download(file_id: int, request: Request, inline: bool = False, dbs=Depends(get_db)):
    f = get_file(dbs, file_id)
    path = folder(request) / f.stored_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="arquivo sumiu do disco")
    show = inline and f.mime in INLINE
    return FileResponse(
        path, media_type=f.mime if show else "application/octet-stream", filename=f.name,
        content_disposition_type="inline" if show else "attachment",
    )


@router.delete("/files/{file_id}", status_code=204)
def delete_file(file_id: int, request: Request, user: User = Depends(current_user), dbs=Depends(get_db)):
    f = get_file(dbs, file_id)
    if user.role not in ("ADMIN", "MANAGER") and f.uploaded_by_id != user.id:
        raise HTTPException(status_code=403, detail="só quem enviou ou um gestor apaga")
    log(dbs, user, "file.deleted", project=f.project, subject=f.name)
    dbs.delete(f)
    dbs.commit()
    (folder(request) / f.stored_name).unlink(missing_ok=True)  # depois do commit: falha no banco não deixa registro sem arquivo
    return Response(status_code=204)
