import hashlib
import json
from xml.etree import ElementTree

import httpx
import pytest

from app.models.channel import ChannelType
from app.services.messaging_connect import (
    assess_line,
    assess_telegram,
    assess_tiktok,
    assess_viber,
    assess_wechat,
    extract_line_inbound,
    extract_telegram_inbound,
    extract_tiktok_inbound,
    extract_viber_inbound,
    extract_wechat_inbound,
    line_signature_ok,
    probe_provider,
    wechat_signature_ok,
)


def test_channel_types_include_catalog_cards():
    assert ChannelType.TIKTOK.value == "tiktok"
    assert ChannelType.VIBER.value == "viber"
    assert ChannelType.LINE.value == "line"
    assert ChannelType.WECHAT.value == "wechat"
    assert "telegram" in {ChannelType.TELEGRAM}


def test_provider_assessments_accept_live_success_payloads():
    telegram = assess_telegram({"ok": True, "result": {"id": 7, "username": "olive_bot", "first_name": "Olive"}})
    assert telegram.ready and telegram.external_id == "7" and "olive_bot" in telegram.detail
    assert not assess_telegram({"ok": False, "description": "Unauthorized"}).ready

    tiktok = assess_tiktok({"data": {"user": {"open_id": "oid", "display_name": "Olive"}}, "error": {"code": "ok"}})
    assert tiktok.ready and tiktok.display_name == "Olive"
    assert not assess_tiktok({"error": {"code": "access_token_invalid"}}).ready

    viber = assess_viber({"status": 0, "id": "pa:1", "name": "Olive"})
    assert viber.ready and viber.display_name == "Olive"
    assert not assess_viber({"status": 1}).ready

    line = assess_line({"userId": "U1", "displayName": "Olive LINE"}, 200)
    assert line.ready
    assert not assess_line({"message": "no"}, 401).ready

    wechat = assess_wechat({"access_token": "tok", "expires_in": 7200})
    assert wechat.ready and wechat.access_token == "tok"
    assert not assess_wechat({"errcode": 40013, "errmsg": "invalid appid"}).ready


@pytest.mark.asyncio
async def test_probe_stops_before_a_bad_telegram_token_reaches_the_network():
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(500)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await probe_provider("telegram", access_token="not-a-token", app_id=None, app_secret=None, client=client)
    assert not result.ready
    assert called is False


@pytest.mark.asyncio
async def test_probe_reads_each_provider_success():
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/getMe"):
            return httpx.Response(200, json={"ok": True, "result": {"id": 9, "username": "shop_bot"}})
        if "user/info" in path:
            return httpx.Response(200, json={"data": {"user": {"open_id": "tt", "display_name": "Shop"}}, "error": {"code": "ok"}})
        if path.endswith("/get_account_info"):
            return httpx.Response(200, json={"status": 0, "id": "vb", "name": "Shop Viber"})
        if path.endswith("/bot/info"):
            return httpx.Response(200, json={"userId": "line", "displayName": "Shop LINE"})
        if path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "wx", "expires_in": 7200})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        telegram = await probe_provider("telegram", access_token="1000:abc_DEF-1", app_id=None, app_secret=None, client=client)
        tiktok = await probe_provider("tiktok", access_token="tt-token", app_id=None, app_secret=None, client=client)
        viber = await probe_provider("viber", access_token="vb-token", app_id=None, app_secret=None, client=client)
        line = await probe_provider("line", access_token="line-token", app_id=None, app_secret="secret", client=client)
        wechat = await probe_provider("wechat", access_token="", app_id="wxid", app_secret="secret", client=client)
    assert telegram.display_name == "shop_bot"
    assert tiktok.external_id == "tt"
    assert viber.external_id == "vb"
    assert line.display_name == "Shop LINE"
    assert wechat.access_token == "wx"


def test_inbound_extractors_keep_text_messages_only():
    assert extract_telegram_inbound({"message": {"text": "مرحبا", "chat": {"id": 5}, "from": {"first_name": "علي"}}})[0] == "5"
    assert extract_viber_inbound({"event": "message", "sender": {"id": "u", "name": "نورة"}, "message": {"type": "text", "text": "هلا"}})[1] == "هلا"
    assert extract_viber_inbound({"event": "delivered"}) is None
    assert extract_line_inbound({"events": [{"type": "message", "source": {"userId": "U"}, "message": {"type": "text", "text": "hi"}}]}) == [("U", "hi", None)]
    assert extract_tiktok_inbound({"content": {"text": "سلام", "user_openid": "oid", "display_name": "سارة"}})[0] == "oid"
    xml = b"<xml><MsgType><![CDATA[text]]></MsgType><FromUserName><![CDATA[openid]]></FromUserName><Content><![CDATA[hi]]></Content></xml>"
    assert extract_wechat_inbound(xml) == ("openid", "hi")
    assert extract_wechat_inbound(b"<xml><MsgType>image</MsgType></xml>") is None
    ElementTree.fromstring(xml)


def test_webhook_signatures():
    body = json.dumps({"events": []}).encode()
    secret = "line-secret"
    import hmac
    from base64 import b64encode

    signature = b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
    assert line_signature_ok(secret, body, signature)
    assert not line_signature_ok(secret, body, "nope")
    token, timestamp, nonce = "verify", "1", "2"
    raw = hashlib.sha1("".join(sorted((token, timestamp, nonce))).encode()).hexdigest()
    assert wechat_signature_ok(token, raw, timestamp, nonce)
    assert not wechat_signature_ok(token, raw, timestamp, "other")
