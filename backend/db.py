"""Banco embutido: SQLite em modo WAL, sem servidor (a conta da ShardCloud não tem RAM para um Postgres).

O arquivo vive em DATABASE_PATH (padrão: data/lab.db na raiz). Fica fora do git de propósito:
um deploy não pode sobrescrever dados vivos. Sem backup automático: copie o arquivo (veja o README).
"""
import os
import sqlite3
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, event
from sqlalchemy.engine import URL
from sqlalchemy.orm import sessionmaker

ROOT = Path(__file__).resolve().parent.parent


def database_path() -> Path:
    return Path(os.environ.get("DATABASE_PATH") or ROOT / "data" / "lab.db")


def make_engine(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    # URL.create (e não f-string): caminho com "#" quebra a URL em texto
    engine = create_engine(URL.create("sqlite", database=str(path)), connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi, _):
        cur = dbapi.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")  # SQLite ignora FK sem isso
        cur.execute("PRAGMA busy_timeout=5000")
        cur.close()

    return engine


KEEP_BACKUPS = 3


def migrate(engine) -> None:
    """Aplica as migrations pendentes (Alembic). Roda a cada subida do app.

    Se há migration pendente num banco que já existe, copia o banco antes para data/backups/pre-<revisão>.db
    (guarda as 3 últimas). Banco novo não tem o que perder, então não gera cópia.
    """
    cfg = Config(str(Path(__file__).resolve().parent / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parent / "migrations"))
    cfg.attributes["engine"] = engine
    head = ScriptDirectory.from_config(cfg).get_current_head()
    with engine.connect() as conn:
        current = MigrationContext.configure(conn).get_current_revision()
    if current is not None and current != head:
        folder = Path(engine.url.database).parent / "backups"
        folder.mkdir(parents=True, exist_ok=True)
        backup(engine, folder / f"pre-{head}.db")
        for old in sorted(folder.glob("pre-*.db"), key=lambda f: f.stat().st_mtime)[:-KEEP_BACKUPS]:
            old.unlink()
    command.upgrade(cfg, "head")


def make_session_factory(engine):
    return sessionmaker(engine, expire_on_commit=False)


def backup(engine, dest: Path) -> None:
    """Cópia consistente do banco em andamento (API de backup do SQLite, segura com o WAL ativo).

    Sai sem a tabela de sessões: o backup não deve carregar logins ativos. Restaurar = parar o app,
    trocar data/lab.db pelo arquivo (apagando lab.db-wal e lab.db-shm) e subir de novo.
    """
    raw = engine.raw_connection()
    try:
        out = sqlite3.connect(dest)
        raw.driver_connection.backup(out)
        out.execute("DELETE FROM sessions")
        out.commit()
        out.execute("VACUUM")
        out.close()
    finally:
        raw.close()
