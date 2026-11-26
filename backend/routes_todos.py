"""Lista pessoal (to-do): afazeres rápidos de cada pessoa, fora dos projetos.

Só o dono vê e mexe: toda consulta filtra por user_id, então o id de outra pessoa dá 404 (sem IDOR).
Fica fora do histórico de propósito: é anotação pessoal.
"""
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import StringConstraints
from sqlalchemy import delete, func, select

from deps import aware, current_user, get_db
from models import Todo, User, now
from security import StrictModel

router = APIRouter(prefix="/api/todos", dependencies=[Depends(current_user)])

MAX_TODOS = 200  # por pessoa: lista de afazeres, não depósito
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class TodoIn(StrictModel):
    title: Title


class TodoPatch(StrictModel):
    title: Title | None = None
    done: bool | None = None


def todo_out(t: Todo) -> dict:
    return {
        "id": t.id, "title": t.title, "done": t.done_at is not None,
        "done_at": aware(t.done_at).isoformat() if t.done_at else None, "created_at": aware(t.created_at).isoformat(),
    }


def own(dbs, user: User, todo_id: int) -> Todo:
    t = dbs.scalar(select(Todo).where(Todo.id == todo_id, Todo.user_id == user.id))
    if not t:
        raise HTTPException(status_code=404, detail="item não encontrado")
    return t


@router.get("")
def list_todos(user: User = Depends(current_user), dbs=Depends(get_db)):
    # abertos na ordem em que entraram; feitos depois, o mais recente primeiro
    rows = dbs.scalars(select(Todo).where(Todo.user_id == user.id).order_by(Todo.done_at.is_not(None), Todo.done_at.desc(), Todo.id))
    return [todo_out(t) for t in rows]


@router.post("", status_code=201)
def create_todo(body: TodoIn, user: User = Depends(current_user), dbs=Depends(get_db)):
    if dbs.scalar(select(func.count()).where(Todo.user_id == user.id)) >= MAX_TODOS:
        raise HTTPException(status_code=409, detail=f"a lista chegou a {MAX_TODOS} itens: limpe os feitos antes")
    t = Todo(user_id=user.id, title=body.title)
    dbs.add(t)
    dbs.commit()
    return todo_out(t)


@router.patch("/{todo_id}")
def update_todo(todo_id: int, body: TodoPatch, user: User = Depends(current_user), dbs=Depends(get_db)):
    t = own(dbs, user, todo_id)
    if body.title is not None:
        t.title = body.title
    if body.done is not None and body.done != (t.done_at is not None):
        t.done_at = now() if body.done else None
    dbs.commit()
    return todo_out(t)


@router.delete("/done", status_code=204)
def clear_done(user: User = Depends(current_user), dbs=Depends(get_db)):
    dbs.execute(delete(Todo).where(Todo.user_id == user.id, Todo.done_at.is_not(None)))
    dbs.commit()
    return Response(status_code=204)


@router.delete("/{todo_id}", status_code=204)
def delete_todo(todo_id: int, user: User = Depends(current_user), dbs=Depends(get_db)):
    dbs.delete(own(dbs, user, todo_id))
    dbs.commit()
    return Response(status_code=204)
