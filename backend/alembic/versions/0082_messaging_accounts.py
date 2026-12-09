"""Store Telegram, TikTok, Viber, LINE, and WeChat connections."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0082_messaging_accounts"
down_revision = "0081_contact_avatar_url"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "messaging_accounts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("account_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("channel_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("channels.id", ondelete="CASCADE"), nullable=False),
        sa.Column("provider", sa.String(30), nullable=False),
        sa.Column("external_id", sa.String(255), nullable=True),
        sa.Column("display_name", sa.String(160), nullable=True),
        sa.Column("app_id", sa.String(160), nullable=True),
        sa.Column("access_token_encrypted", sa.Text(), nullable=False),
        sa.Column("app_secret_encrypted", sa.Text(), nullable=True),
        sa.Column("webhook_secret_encrypted", sa.Text(), nullable=True),
        sa.Column("status", sa.String(30), nullable=False, server_default="pending"),
        sa.Column("ready", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("readiness_detail", sa.Text(), nullable=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("token_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_messaging_accounts_account_id", "messaging_accounts", ["account_id"])
    op.create_index("ix_messaging_accounts_organization_id", "messaging_accounts", ["organization_id"])
    op.create_index("ix_messaging_accounts_channel_id", "messaging_accounts", ["channel_id"], unique=True)
    op.create_index("ix_messaging_accounts_provider", "messaging_accounts", ["provider"])


def downgrade() -> None:
    op.drop_index("ix_messaging_accounts_provider", table_name="messaging_accounts")
    op.drop_index("ix_messaging_accounts_channel_id", table_name="messaging_accounts")
    op.drop_index("ix_messaging_accounts_organization_id", table_name="messaging_accounts")
    op.drop_index("ix_messaging_accounts_account_id", table_name="messaging_accounts")
    op.drop_table("messaging_accounts")
