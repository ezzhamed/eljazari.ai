"""Per-user language-model settings with encrypted API keys

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-23 00:00:00
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_llm_settings",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("provider", sa.String(32), nullable=False, server_default=""),
        sa.Column("models", sa.JSON, nullable=False, server_default="{}"),
        sa.Column("api_keys", sa.JSON, nullable=False, server_default="{}"),
        sa.Column("custom_base_url", sa.String(500), nullable=False, server_default=""),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_table("user_llm_settings")
