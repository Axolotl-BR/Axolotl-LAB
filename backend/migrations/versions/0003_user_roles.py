"""cargos do discord no usuário (revalidação de acesso)

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as b:
        # quem já existia fica sem cargos guardados: só passa se estiver em LAB_ALLOWED_IDS até o próximo login
        b.add_column(sa.Column("discord_roles", sa.JSON(), nullable=False, server_default="[]"))
        b.add_column(sa.Column("roles_checked_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    with op.batch_alter_table("users") as b:
        b.drop_column("roles_checked_at")
        b.drop_column("discord_roles")
