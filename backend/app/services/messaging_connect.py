"""Connect Telegram, TikTok, Viber, LINE, and WeChat after a live provider check."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from base64 import b64encode
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID
from xml.etree import ElementTree

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.encryption import decrypt_secret, encrypt_secret
from app.models.channel import Channel, ChannelStatus, ChannelType
from app.models.contact import Contact
from app.models.conversation import Conversation, ConversationStatus
from app.models.message import Message, MessageDirection, MessageStatus, MessageType
from app.models.messaging_account import MessagingAccount, MessagingAccountStatus
from app.realtime.event_bus import publish_event
from app.schemas.messaging import MessagingAccountCreateRequest

PROVIDER_CHANNEL = {
    "telegram": ChannelType.TELEGRAM,
    "tiktok": ChannelType.TIKTOK,
    "viber": ChannelType.VIBER,
    "line": ChannelType.LINE,
    "wechat": ChannelType.WECHAT,
}
MESSAGING_CHANNEL_TYPES = frozenset(PROVIDER_CHANNEL.values())


@dataclass
class ProviderProbe:
    ready: bool
    external_id: str | None = None
    display_name: str | None = None
    detail: str = ""
    access_token: str | None = None
    expires_in: int | None = None


def messaging_webhook_url(provider: str, channel_id: UUID) -> str:
    base = settings.public_api_base_url.rstrip("/")
    return f"{base}/api/v1/messaging/{provider}/webhook/{channel_id}"


def _clip(value: str | None, limit: int = 240) -> str:
    text = " ".join(str(value or "").split())
    return text[:limit]


def assess_telegram(payload: dict) -> ProviderProbe:
    if payload.get("ok") and isinstance(payload.get("result"), dict):
        result = payload["result"]
        username = result.get("username")
        name = username or result.get("first_name") or "Telegram"
        return ProviderProbe(
            ready=True,
            external_id=str(result.get("id") or "") or None,
            display_name=str(name)[:160],
            detail=f"البوت @{username} جاهز للاستقبال." if username else "البوت جاهز للاستقبال.",
        )
    return ProviderProbe(ready=False, detail="رمز بوت تيليجرام غير صالح.")


def assess_tiktok(payload: dict) -> ProviderProbe:
    error = payload.get("error") if isinstance(payload.get("error"), dict) else {}
    code = str(error.get("code") or "")
    user = (payload.get("data") or {}).get("user") if isinstance(payload.get("data"), dict) else None
    if code in {"ok", "0", ""} and isinstance(user, dict) and user.get("open_id"):
        name = str(user.get("display_name") or user.get("open_id"))[:160]
        return ProviderProbe(
            ready=True,
            external_id=str(user["open_id"])[:255],
            display_name=name,
            detail=f"حساب تيك توك {name} جاهز. الصق رابط الاستقبال في لوحة المطوّر.",
        )
    return ProviderProbe(ready=False, detail="رمز تيك توك غير صالح أو لا يملك صلاحية قراءة الحساب.")


def assess_viber(payload: dict) -> ProviderProbe:
    if payload.get("status") == 0 and payload.get("id"):
        name = str(payload.get("name") or payload.get("uri") or "Viber")[:160]
        return ProviderProbe(
            ready=True,
            external_id=str(payload["id"])[:255],
            display_name=name,
            detail=f"حساب فايبر {name} جاهز للاستقبال.",
        )
    return ProviderProbe(ready=False, detail="رمز فايبر غير صالح.")


def assess_line(payload: dict, status_code: int) -> ProviderProbe:
    if status_code == 200 and payload.get("userId"):
        name = str(payload.get("displayName") or payload.get("basicId") or "LINE")[:160]
        return ProviderProbe(
            ready=True,
            external_id=str(payload["userId"])[:255],
            display_name=name,
            detail=f"حساب LINE {name} جاهز. الصق رابط الاستقبال وسر القناة في وحدة LINE.",
        )
    return ProviderProbe(ready=False, detail="رمز قناة LINE غير صالح.")


def assess_wechat(payload: dict) -> ProviderProbe:
    if payload.get("access_token"):
        return ProviderProbe(
            ready=True,
            detail="حساب وي تشات جاهز. ضع رابط الاستقبال ورمز التحقق في لوحة الحساب الرسمي.",
            access_token=str(payload["access_token"]),
            expires_in=int(payload.get("expires_in") or 7200),
        )
    return ProviderProbe(ready=False, detail="معرف تطبيق وي تشات أو سرّه غير صالح.")


def _telegram_token_ok(token: str) -> bool:
    head, _, tail = token.partition(":")
    return bool(head.isdigit() and tail and all(ch.isalnum() or ch in "_-" for ch in tail))


async def probe_provider(
    provider: str,
    *,
    access_token: str,
    app_id: str | None,
    app_secret: str | None,
    client: httpx.AsyncClient | None = None,
) -> ProviderProbe:
    owns = client is None
    client = client or httpx.AsyncClient(timeout=12)
    try:
        if provider == "telegram":
            if not _telegram_token_ok(access_token):
                return ProviderProbe(ready=False, detail="صيغة رمز بوت تيليجرام غير صحيحة.")
            response = await client.get(f"https://api.telegram.org/bot{access_token}/getMe")
            return assess_telegram(response.json())
        if provider == "tiktok":
            response = await client.get(
                "https://open.tiktokapis.com/v2/user/info/",
                params={"fields": "open_id,display_name"},
                headers={"Authorization": f"Bearer {access_token}"},
            )
            return assess_tiktok(response.json())
        if provider == "viber":
            response = await client.post(
                "https://chatapi.viber.com/pa/get_account_info",
                headers={"X-Viber-Auth-Token": access_token},
            )
            return assess_viber(response.json())
        if provider == "line":
            response = await client.get(
                "https://api.line.me/v2/bot/info",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            body = response.json() if response.content else {}
            return assess_line(body if isinstance(body, dict) else {}, response.status_code)
        if provider == "wechat":
            if not app_id or not app_secret:
                return ProviderProbe(ready=False, detail="أدخل معرف تطبيق وي تشات وسرّه.")
            response = await client.get(
                "https://api.weixin.qq.com/cgi-bin/token",
                params={"grant_type": "client_credential", "appid": app_id, "secret": app_secret},
            )
            return assess_wechat(response.json())
        return ProviderProbe(ready=False, detail="هذه القناة غير مدعومة.")
    except (httpx.HTTPError, ValueError):
        return ProviderProbe(ready=False, detail="تعذر الوصول إلى مزود القناة للتحقق من الجاهزية.")
    finally:
        if owns:
            await client.aclose()


async def _register_webhook(
    provider: str,
    *,
    access_token: str,
    channel_id: UUID,
    webhook_secret: str,
    client: httpx.AsyncClient,
) -> str | None:
    url = messaging_webhook_url(provider, channel_id)
    if not url.startswith("https://"):
        return "الحساب جاهز. رابط الاستقبال يحتاج عنوانًا عامًا يبدأ بـ https."
    try:
        if provider == "telegram":
            response = await client.post(
                f"https://api.telegram.org/bot{access_token}/setWebhook",
                json={"url": url, "secret_token": webhook_secret, "allowed_updates": ["message"]},
            )
            data = response.json()
            if not data.get("ok"):
                return "البوت جاهز، وتعذر تسجيل رابط الاستقبال لدى تيليجرام."
        elif provider == "viber":
            response = await client.post(
                "https://chatapi.viber.com/pa/set_webhook",
                headers={"X-Viber-Auth-Token": access_token},
                json={"url": url, "event_types": ["message", "subscribed", "conversation_started"]},
            )
            data = response.json()
            if data.get("status") not in (0, None):
                return "الحساب جاهز، وتعذر تسجيل رابط الاستقبال لدى فايبر."
    except httpx.HTTPError:
        return "الحساب جاهز، وتعذر تسجيل رابط الاستقبال."
    return None


def _as_str(value) -> str:
    return value.value if isinstance(value, ChannelType) else str(value)


def _public_account(item: MessagingAccount, *, verify_token: str | None = None) -> dict:
    return {
        "id": item.id,
        "channel_id": item.channel_id,
        "provider": item.provider,
        "external_id": item.external_id,
        "display_name": item.display_name,
        "status": item.status,
        "ready": item.ready,
        "readiness_detail": item.readiness_detail,
        "webhook_url": messaging_webhook_url(item.provider, item.channel_id),
        "verify_token": verify_token if item.provider == "wechat" else None,
        "checked_at": item.checked_at,
    }


async def connect_messaging_account(
    db: AsyncSession,
    *,
    account_id: UUID,
    payload: MessagingAccountCreateRequest,
) -> dict:
    provider = payload.provider
    channel = await db.get(Channel, payload.channel_id)
    if channel is None or channel.account_id != account_id or channel.deleted_at is not None:
        raise ValueError("INVALID_CHANNEL")
    if channel.type != PROVIDER_CHANNEL[provider]:
        raise ValueError("CHANNEL_TYPE_MISMATCH")

    access_token = (payload.access_token or "").strip()
    app_id = (payload.app_id or "").strip() or None
    app_secret = (payload.app_secret or "").strip() or None
    if provider == "wechat":
        if not app_id or not app_secret:
            raise ValueError("أدخل معرف تطبيق وي تشات وسرّه.")
    elif provider == "line":
        if not access_token or not app_secret:
            raise ValueError("أدخل رمز قناة LINE وسر القناة.")
    elif not access_token:
        raise ValueError("أدخل رمز الوصول قبل الحفظ.")

    async with httpx.AsyncClient(timeout=12) as client:
        probe = await probe_provider(
            provider,
            access_token=access_token,
            app_id=app_id,
            app_secret=app_secret,
            client=client,
        )
        if not probe.ready:
            raise ValueError(probe.detail or "فشل فحص جاهزية الربط.")
        webhook_secret = secrets.token_urlsafe(24)
        warning = await _register_webhook(
            provider,
            access_token=access_token,
            channel_id=channel.id,
            webhook_secret=webhook_secret,
            client=client,
        )

    stored_token = probe.access_token or access_token or app_secret or ""
    expires_at = None
    if probe.expires_in:
        expires_at = datetime.now(UTC) + timedelta(seconds=max(probe.expires_in - 120, 60))
    detail = probe.detail
    if warning:
        detail = f"{detail} {warning}"

    existing = (
        await db.execute(select(MessagingAccount).where(MessagingAccount.channel_id == channel.id))
    ).scalar_one_or_none()
    if existing is None:
        item = MessagingAccount(
            account_id=account_id,
            organization_id=channel.organization_id,
            channel_id=channel.id,
            provider=provider,
            access_token_encrypted=encrypt_secret(stored_token),
        )
        db.add(item)
    else:
        item = existing
        item.access_token_encrypted = encrypt_secret(stored_token)
    item.provider = provider
    item.external_id = probe.external_id
    item.display_name = probe.display_name
    item.app_id = app_id
    item.app_secret_encrypted = encrypt_secret(app_secret) if app_secret else None
    item.webhook_secret_encrypted = encrypt_secret(webhook_secret)
    item.status = MessagingAccountStatus.ACTIVE
    item.ready = True
    item.readiness_detail = _clip(detail, 500)
    item.checked_at = datetime.now(UTC)
    item.token_expires_at = expires_at
    channel.status = ChannelStatus.ACTIVE
    if probe.external_id:
        channel.external_id = probe.external_id
    await db.commit()
    await db.refresh(item)
    return _public_account(item, verify_token=webhook_secret if provider == "wechat" else None)


async def get_messaging_account_for_channel(
    db: AsyncSession, *, account_id: UUID, channel_id: UUID
) -> MessagingAccount | None:
    return (
        await db.execute(
            select(MessagingAccount).where(
                MessagingAccount.account_id == account_id,
                MessagingAccount.channel_id == channel_id,
            )
        )
    ).scalar_one_or_none()


def _secret_matches(stored: str | None, provided: str | None) -> bool:
    if not stored or not provided:
        return False
    return hmac.compare_digest(stored, provided)


def extract_telegram_inbound(payload: dict) -> tuple[str, str, str] | None:
    message = payload.get("message") if isinstance(payload, dict) else None
    if not isinstance(message, dict):
        return None
    text = str(message.get("text") or "").strip()
    chat = message.get("chat") if isinstance(message.get("chat"), dict) else {}
    sender = message.get("from") if isinstance(message.get("from"), dict) else {}
    sender_id = str(chat.get("id") or sender.get("id") or "").strip()
    if not text or not sender_id:
        return None
    name = " ".join(
        part for part in (sender.get("first_name"), sender.get("last_name")) if part
    ).strip() or sender.get("username")
    return sender_id[:120], text[:4000], str(name or "")[:160] or None


def extract_viber_inbound(payload: dict) -> tuple[str, str, str] | None:
    if not isinstance(payload, dict) or payload.get("event") != "message":
        return None
    sender = payload.get("sender") if isinstance(payload.get("sender"), dict) else {}
    message = payload.get("message") if isinstance(payload.get("message"), dict) else {}
    text = str(message.get("text") or "").strip()
    sender_id = str(sender.get("id") or "").strip()
    if message.get("type") not in (None, "text") or not text or not sender_id:
        return None
    return sender_id[:120], text[:4000], str(sender.get("name") or "")[:160] or None


def extract_line_inbound(payload: dict) -> list[tuple[str, str, str | None]]:
    events = payload.get("events") if isinstance(payload, dict) else None
    found: list[tuple[str, str, str | None]] = []
    for event in events or []:
        if not isinstance(event, dict) or event.get("type") != "message":
            continue
        message = event.get("message") if isinstance(event.get("message"), dict) else {}
        source = event.get("source") if isinstance(event.get("source"), dict) else {}
        text = str(message.get("text") or "").strip()
        sender_id = str(source.get("userId") or "").strip()
        if message.get("type") == "text" and text and sender_id:
            found.append((sender_id[:120], text[:4000], None))
    return found


def extract_wechat_inbound(body: bytes) -> tuple[str, str] | None:
    try:
        root = ElementTree.fromstring(body)
    except ElementTree.ParseError:
        return None
    if (root.findtext("MsgType") or "").strip() != "text":
        return None
    sender = (root.findtext("FromUserName") or "").strip()
    text = (root.findtext("Content") or "").strip()
    if not sender or not text:
        return None
    return sender[:120], text[:4000]


def extract_tiktok_inbound(payload: dict) -> tuple[str, str, str | None] | None:
    if not isinstance(payload, dict):
        return None
    content = payload.get("content") if isinstance(payload.get("content"), dict) else payload
    if isinstance(content, dict) and isinstance(content.get("data"), dict):
        content = content["data"]
    if not isinstance(content, dict):
        return None
    text = str(content.get("text") or content.get("message") or "").strip()
    sender = str(
        content.get("from_user_id")
        or content.get("user_openid")
        or content.get("open_id")
        or content.get("sender_id")
        or ""
    ).strip()
    if not text or not sender:
        return None
    name = content.get("display_name") or content.get("username")
    return sender[:120], text[:4000], str(name)[:160] if name else None


def line_signature_ok(secret: str, body: bytes, signature: str | None) -> bool:
    if not signature:
        return False
    digest = b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
    return hmac.compare_digest(digest, signature.strip())


def wechat_signature_ok(token: str, signature: str | None, timestamp: str | None, nonce: str | None) -> bool:
    if not signature or not timestamp or not nonce:
        return False
    raw = "".join(sorted((token, timestamp, nonce)))
    digest = hashlib.sha1(raw.encode()).hexdigest()
    return hmac.compare_digest(digest, signature.strip())


async def _load_ready_account(
    db: AsyncSession, *, provider: str, channel_id: UUID
) -> tuple[Channel, MessagingAccount] | None:
    channel = await db.get(Channel, channel_id)
    if channel is None or channel.deleted_at is not None or channel.status != ChannelStatus.ACTIVE:
        return None
    if channel.type != PROVIDER_CHANNEL.get(provider):
        return None
    item = (
        await db.execute(
            select(MessagingAccount).where(
                MessagingAccount.channel_id == channel.id,
                MessagingAccount.provider == provider,
                MessagingAccount.ready.is_(True),
                MessagingAccount.status == MessagingAccountStatus.ACTIVE,
            )
        )
    ).scalar_one_or_none()
    if item is None:
        return None
    return channel, item


async def ingest_messaging_text(
    db: AsyncSession,
    *,
    channel: Channel,
    sender_id: str,
    text: str,
    display_name: str | None,
) -> None:
    from app.services.assignments import auto_assign_conversation

    contact = (
        await db.execute(
            select(Contact).where(
                Contact.organization_id == channel.organization_id,
                Contact.channel_id == channel.id,
                Contact.external_address == sender_id,
                Contact.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if contact is None:
        contact = Contact(
            account_id=channel.account_id,
            organization_id=channel.organization_id,
            channel_id=channel.id,
            external_address=sender_id,
            display_name=display_name or sender_id,
        )
        db.add(contact)
        await db.flush()
    elif display_name and not contact.display_name:
        contact.display_name = display_name
    conversation = (
        await db.execute(
            select(Conversation).where(
                Conversation.contact_id == contact.id,
                Conversation.channel_id == channel.id,
                Conversation.status == ConversationStatus.OPEN,
                Conversation.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if conversation is None:
        conversation = Conversation(
            account_id=channel.account_id,
            organization_id=channel.organization_id,
            channel_id=channel.id,
            contact_id=contact.id,
            status=ConversationStatus.OPEN,
        )
        db.add(conversation)
        await db.flush()
        await auto_assign_conversation(db, conversation=conversation)
    message = Message(
        account_id=channel.account_id,
        organization_id=channel.organization_id,
        channel_id=channel.id,
        conversation_id=conversation.id,
        contact_id=contact.id,
        direction=MessageDirection.INBOUND,
        type=MessageType.TEXT,
        status=MessageStatus.RECEIVED,
        from_address=sender_id[:80],
        to_address=(channel.external_id or _as_str(channel.type))[:80],
        text_body=text,
        provider_payload={"source": channel.type.value},
    )
    db.add(message)
    now = datetime.now(UTC)
    conversation.last_message_at = now
    conversation.status = ConversationStatus.OPEN
    contact.last_inbound_at = now
    await db.commit()
    await publish_event(
        channel.account_id,
        {"type": "message.received", "conversation_id": str(conversation.id), "message_id": str(message.id)},
    )


async def accept_provider_webhook(
    db: AsyncSession,
    *,
    provider: str,
    channel_id: UUID,
    body: bytes,
    payload: dict | None,
    headers: dict[str, str],
) -> bool:
    loaded = await _load_ready_account(db, provider=provider, channel_id=channel_id)
    if loaded is None:
        return False
    channel, item = loaded
    webhook_secret = decrypt_secret(item.webhook_secret_encrypted) if item.webhook_secret_encrypted else ""
    app_secret = decrypt_secret(item.app_secret_encrypted) if item.app_secret_encrypted else ""
    if provider == "telegram":
        if not _secret_matches(webhook_secret, headers.get("x-telegram-bot-api-secret-token")):
            return False
        inbound = extract_telegram_inbound(payload or {})
        if inbound:
            await ingest_messaging_text(db, channel=channel, sender_id=inbound[0], text=inbound[1], display_name=inbound[2])
        return True
    if provider == "viber":
        inbound = extract_viber_inbound(payload or {})
        if inbound:
            await ingest_messaging_text(db, channel=channel, sender_id=inbound[0], text=inbound[1], display_name=inbound[2])
        return True
    if provider == "line":
        if not line_signature_ok(app_secret, body, headers.get("x-line-signature")):
            return False
        for sender_id, text, name in extract_line_inbound(payload or {}):
            await ingest_messaging_text(db, channel=channel, sender_id=sender_id, text=text, display_name=name)
        return True
    if provider == "wechat":
        inbound = extract_wechat_inbound(body)
        if inbound:
            await ingest_messaging_text(db, channel=channel, sender_id=inbound[0], text=inbound[1], display_name=None)
        return True
    if provider == "tiktok":
        inbound = extract_tiktok_inbound(payload or {})
        if inbound:
            await ingest_messaging_text(db, channel=channel, sender_id=inbound[0], text=inbound[1], display_name=inbound[2])
        return True
    return False


def verify_wechat_echo(
    *,
    token: str,
    signature: str | None,
    timestamp: str | None,
    nonce: str | None,
    echo: str | None,
) -> str | None:
    if not echo or not wechat_signature_ok(token, signature, timestamp, nonce):
        return None
    return echo


async def _refresh_wechat_token(item: MessagingAccount, client: httpx.AsyncClient) -> str:
    now = datetime.now(UTC)
    current = decrypt_secret(item.access_token_encrypted)
    if item.token_expires_at and item.token_expires_at > now and current:
        return current
    secret = decrypt_secret(item.app_secret_encrypted) if item.app_secret_encrypted else ""
    response = await client.get(
        "https://api.weixin.qq.com/cgi-bin/token",
        params={"grant_type": "client_credential", "appid": item.app_id or "", "secret": secret},
    )
    data = response.json()
    token = data.get("access_token")
    if not token:
        raise ValueError("انتهت صلاحية وي تشات وتعذر تجديدها.")
    item.access_token_encrypted = encrypt_secret(str(token))
    item.token_expires_at = now + timedelta(seconds=max(int(data.get("expires_in") or 7200) - 120, 60))
    return str(token)


async def _deliver_provider_text(item: MessagingAccount, channel: Channel, contact: Contact, text: str, token: str) -> None:
    provider = item.provider
    async with httpx.AsyncClient(timeout=12) as client:
        if provider == "telegram":
            response = await client.post(
                f"https://api.telegram.org/bot{token}/sendMessage",
                json={"chat_id": contact.external_address, "text": text},
            )
            data = response.json()
            if not data.get("ok"):
                raise ValueError("تعذر إرسال الرسالة عبر تيليجرام.")
        elif provider == "viber":
            response = await client.post(
                "https://chatapi.viber.com/pa/send_message",
                headers={"X-Viber-Auth-Token": token},
                json={
                    "receiver": contact.external_address,
                    "type": "text",
                    "text": text,
                    "sender": {"name": (channel.name or "Watesly")[:28]},
                },
            )
            data = response.json()
            if data.get("status") not in (0, None):
                raise ValueError("تعذر إرسال الرسالة عبر فايبر.")
        elif provider == "line":
            response = await client.post(
                "https://api.line.me/v2/bot/message/push",
                headers={"Authorization": f"Bearer {token}"},
                json={"to": contact.external_address, "messages": [{"type": "text", "text": text}]},
            )
            if response.status_code >= 300:
                raise ValueError("تعذر إرسال الرسالة عبر LINE.")
        elif provider == "wechat":
            fresh = await _refresh_wechat_token(item, client)
            response = await client.post(
                "https://api.weixin.qq.com/cgi-bin/message/custom/send",
                params={"access_token": fresh},
                json={"touser": contact.external_address, "msgtype": "text", "text": {"content": text}},
            )
            data = response.json()
            if data.get("errcode") not in (0, None):
                raise ValueError("تعذر إرسال الرسالة عبر وي تشات.")
        elif provider == "tiktok":
            if not item.app_id:
                raise ValueError("أدخل معرف النشاط التجاري في تيك توك لتفعيل الرد من الوارد.")
            response = await client.post(
                "https://business-api.tiktok.com/open_api/v1.3/business/message/send/",
                headers={"Access-Token": token},
                json={
                    "business_id": item.app_id,
                    "recipient": contact.external_address,
                    "message_type": "text",
                    "text": text,
                },
            )
            data = response.json() if response.content else {}
            code = data.get("code", response.status_code)
            if response.status_code >= 300 or code not in (0, "0", None):
                raise ValueError("تعذر إرسال الرسالة عبر تيك توك.")
        else:
            raise ValueError("هذه القناة لا ترسل من الوارد.")


async def send_messaging_text(
    db: AsyncSession,
    *,
    account_id: UUID,
    channel: Channel,
    contact: Contact,
    conversation: Conversation,
    text: str,
) -> Message:
    if channel.account_id != account_id or channel.type not in MESSAGING_CHANNEL_TYPES:
        raise ValueError("القناة غير مربوطة.")
    item = await get_messaging_account_for_channel(db, account_id=account_id, channel_id=channel.id)
    if item is None or not item.ready or item.status != MessagingAccountStatus.ACTIVE:
        raise ValueError("جاهزية الربط غير مكتملة.")
    token = decrypt_secret(item.access_token_encrypted)
    try:
        await _deliver_provider_text(item, channel, contact, text, token)
    except httpx.HTTPError as exc:
        raise ValueError("تعذر الوصول إلى مزود القناة لإرسال الرسالة.") from exc
    message = Message(
        account_id=account_id,
        organization_id=channel.organization_id,
        channel_id=channel.id,
        conversation_id=conversation.id,
        contact_id=contact.id,
        direction=MessageDirection.OUTBOUND,
        type=MessageType.TEXT,
        status=MessageStatus.SENT,
        from_address=(channel.name or item.provider)[:80],
        to_address=contact.external_address[:80],
        text_body=text,
        provider_payload={"source": item.provider},
    )
    db.add(message)
    conversation.last_message_at = datetime.now(UTC)
    conversation.status = ConversationStatus.OPEN
    await db.commit()
    await db.refresh(message)
    return message
