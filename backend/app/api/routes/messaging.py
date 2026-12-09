import json
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies.auth import AuthContext, require_permissions
from app.core.encryption import decrypt_secret
from app.core.permissions import Permission
from app.db.session import get_db
from app.schemas.messaging import MessagingAccountCreateRequest, MessagingAccountResponse
from app.services.messaging_connect import (
    _load_ready_account,
    accept_provider_webhook,
    connect_messaging_account,
    verify_wechat_echo,
    wechat_signature_ok,
)

router = APIRouter()


def _http_error(exc: ValueError) -> HTTPException:
    code = str(exc)
    if code == "INVALID_CHANNEL":
        return HTTPException(status_code=400, detail="القناة غير صالحة.")
    if code == "CHANNEL_TYPE_MISMATCH":
        return HTTPException(status_code=400, detail="نوع القناة لا يطابق مسار الربط.")
    return HTTPException(status_code=400, detail=code)


@router.post("/accounts", response_model=MessagingAccountResponse, status_code=status.HTTP_201_CREATED)
async def post_messaging_account(
    payload: MessagingAccountCreateRequest,
    context: AuthContext = Depends(require_permissions(Permission.CHANNELS_MANAGE, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        item = await connect_messaging_account(db, account_id=context.account_id, payload=payload)
    except ValueError as exc:
        raise _http_error(exc) from exc
    return item


@router.get("/webhook/{provider}/{channel_id}")
async def verify_messaging_webhook(
    provider: str,
    channel_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    if provider != "wechat":
        return {"status": "ok"}
    loaded = await _load_ready_account(db, provider=provider, channel_id=channel_id)
    account = loaded[1] if loaded else None
    if account is None or not account.webhook_secret_encrypted:
        raise HTTPException(status_code=403, detail="Webhook verification failed")
    token = decrypt_secret(account.webhook_secret_encrypted)
    echo = verify_wechat_echo(
        token=token,
        signature=request.query_params.get("signature"),
        timestamp=request.query_params.get("timestamp"),
        nonce=request.query_params.get("nonce"),
        echo=request.query_params.get("echostr"),
    )
    if echo is None:
        raise HTTPException(status_code=403, detail="Webhook verification failed")
    return Response(content=echo, media_type="text/plain")


@router.post("/webhook/{provider}/{channel_id}")
async def receive_messaging_webhook(
    provider: str,
    channel_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    if provider not in {"telegram", "tiktok", "viber", "line", "wechat"}:
        raise HTTPException(status_code=404, detail="Unknown provider")
    body = await request.body()
    if provider == "wechat":
        loaded = await _load_ready_account(db, provider=provider, channel_id=channel_id)
        account = loaded[1] if loaded else None
        token = decrypt_secret(account.webhook_secret_encrypted) if account and account.webhook_secret_encrypted else ""
        if not wechat_signature_ok(
            token,
            request.query_params.get("signature"),
            request.query_params.get("timestamp"),
            request.query_params.get("nonce"),
        ):
            raise HTTPException(status_code=403, detail="Webhook rejected")
    payload = None
    if provider != "wechat":
        try:
            parsed = json.loads(body.decode("utf-8") or "{}")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid JSON payload") from exc
        payload = parsed if isinstance(parsed, dict) else {}
    accepted = await accept_provider_webhook(
        db,
        provider=provider,
        channel_id=channel_id,
        body=body,
        payload=payload,
        headers={key.lower(): value for key, value in request.headers.items()},
    )
    if not accepted:
        raise HTTPException(status_code=403, detail="Webhook rejected")
    return {"status": "accepted"}
