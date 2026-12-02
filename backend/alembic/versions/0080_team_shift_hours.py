"""Add shift hours to teams and team members for shift-aware assignment."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0080_team_shift_hours"
down_revision = "0079_messenger_accounts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "teams",
        sa.Column(
            "shift_hours_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )
    op.add_column(
        "team_members",
        sa.Column(
            "shift_hours_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("team_members", "shift_hours_json")
    op.drop_column("teams", "shift_hours_json")
