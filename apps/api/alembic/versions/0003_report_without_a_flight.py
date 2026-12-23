"""Reports of runs whose simulation was blocked, which have no simulation row

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-23 00:00:00
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column(
        "monitor_reports",
        "simulation_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=True,
    )
    # The model has always declared this index; 0001 did not create it.
    op.create_index("ix_monitor_reports_analysis_type", "monitor_reports", ["analysis_type"])


def downgrade() -> None:
    op.drop_index("ix_monitor_reports_analysis_type", table_name="monitor_reports")
    # The old schema cannot hold these rows.
    op.execute(sa.text("DELETE FROM monitor_reports WHERE simulation_id IS NULL"))
    op.alter_column(
        "monitor_reports",
        "simulation_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
    )
