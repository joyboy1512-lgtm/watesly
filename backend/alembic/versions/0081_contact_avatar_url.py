"""Add avatar_url to contacts for manual customer photos."""

import sqlalchemy as sa
from alembic import op

revision = "0081_contact_avatar_url"
down_revision = "0080_team_shift_hours"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("contacts", sa.Column("avatar_url", sa.String(length=1000), nullable=True))


def downgrade() -> None:
    op.drop_column("contacts", "avatar_url")
