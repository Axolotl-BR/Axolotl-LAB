import sys
from pathlib import Path

from alembic import context

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from models import Base  # noqa: E402

config = context.config
target_metadata = Base.metadata

# render_as_batch: SQLite não tem ALTER TABLE completo; o batch recria a tabela quando precisa
with config.attributes["engine"].connect() as conn:
    context.configure(connection=conn, target_metadata=target_metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()
