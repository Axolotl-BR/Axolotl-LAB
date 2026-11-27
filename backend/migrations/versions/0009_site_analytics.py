"""Site: visitas do axolotl-br por dia, agregadas pelo servidor do site (sem visitante individual)

Revision ID: 0009
Revises: 0008
"""
import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "site_days",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("pageviews", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sessions", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("discord_clicks", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("mobile", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("desktop", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("online", sa.Integer()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "site_pages",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("path", sa.String(100), primary_key=True),
        sa.Column("views", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "site_sources",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("source", sa.String(40), primary_key=True),
        sa.Column("campaign", sa.String(40), primary_key=True, server_default=""),
        sa.Column("sessions", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_table("site_sources")
    op.drop_table("site_pages")
    op.drop_table("site_days")
