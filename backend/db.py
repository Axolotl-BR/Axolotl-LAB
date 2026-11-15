"""Banco embutido: SQLite em modo WAL, sem servidor (a conta da ShardCloud não tem RAM para um Postgres).

O arquivo vive em DATABASE_PATH (padrão: data/lab.db na raiz). Fica fora do git de propósito:
um deploy não pode sobrescrever dados vivos. Sem backup automático: copie o arquivo (veja o README).
"""
import os
from pathlib import Path

from alembic import command
from alembic.config import Config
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


def migrate(engine) -> None:
    """Aplica as migrations pendentes (Alembic). Roda a cada subida do app."""
    cfg = Config(str(Path(__file__).resolve().parent / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parent / "migrations"))
    cfg.attributes["engine"] = engine
    command.upgrade(cfg, "head")


def make_session_factory(engine):
    return sessionmaker(engine, expire_on_commit=False)
