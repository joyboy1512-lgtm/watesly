from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class MessagingAccountCreateRequest(BaseModel):
    channel_id: UUID
    provider: str = Field(pattern=r"^(telegram|tiktok|viber|line|wechat)$")
    access_token: str | None = Field(default=None, max_length=4000)
    app_id: str | None = Field(default=None, max_length=160)
    app_secret: str | None = Field(default=None, max_length=4000)


class MessagingAccountResponse(BaseModel):
    id: UUID
    channel_id: UUID
    provider: str
    external_id: str | None
    display_name: str | None
    status: str
    ready: bool
    readiness_detail: str | None
    webhook_url: str
    verify_token: str | None = None
    checked_at: datetime | None
