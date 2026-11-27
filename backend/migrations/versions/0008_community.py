"""Comunidade: números diários do Discord mandados pelo ALT

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "community_days",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("members", sa.Integer()),
        sa.Column("joins", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("leaves", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("community_days")
