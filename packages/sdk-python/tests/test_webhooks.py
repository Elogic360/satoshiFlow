"""HMAC verification and construct_event envelope parsing."""

from __future__ import annotations

import hashlib
import hmac
import json

import pytest

from satoshiflow import (
    DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS,
    SatoshiFlowClient,
    WebhookSignatureError,
    construct_event,
    sign_webhook_payload,
    verify_webhook_signature,
)


def test_default_replay_window_is_300() -> None:
    assert DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS == 300


def test_verify_webhook_signature_validates_hmac_and_replay_window() -> None:
    secret = "whsec_sdk"
    raw_body = '{"type":"payment.paid"}'
    timestamp = 1_700_000_000
    digest = hmac.new(
        secret.encode("utf-8"),
        f"{timestamp}.{raw_body}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    header = f"t={timestamp},v1={digest}"
    assert (
        SatoshiFlowClient.verify_webhook_signature(
            secret,
            raw_body,
            header,
            {"now_seconds": timestamp, "replay_window_seconds": 300},
        )
        is True
    )
    assert (
        SatoshiFlowClient.verify_webhook_signature(
            secret,
            raw_body,
            header,
            {"now_seconds": timestamp + 999, "replay_window_seconds": 300},
        )
        is False
    )


def test_construct_event_verifies_signature_rejects_replay_and_parses_envelope() -> None:
    secret = "whsec_construct"
    envelope = {
        "id": "evt_1",
        "type": "payment.paid",
        "created_at": "2026-12-22T00:00:00.000Z",
        "data": {"payment_id": "pay_1", "status": "PAID"},
    }
    raw_body = json.dumps(envelope)
    timestamp = 1_700_000_000
    header = sign_webhook_payload(secret, raw_body, timestamp)

    event = construct_event(raw_body, header, secret, {"now_seconds": timestamp})
    assert event == envelope

    with pytest.raises(WebhookSignatureError):
        construct_event(
            raw_body,
            header,
            secret,
            {"now_seconds": timestamp + 301, "replay_window_seconds": 300},
        )

    with pytest.raises(WebhookSignatureError):
        construct_event(raw_body, "t=1,v1=deadbeef", secret, {"now_seconds": 1})

    bad_type = json.dumps({**envelope, "type": "payment.settled"})
    bad_header = sign_webhook_payload(secret, bad_type, timestamp)
    with pytest.raises(WebhookSignatureError, match="unknown or missing type"):
        construct_event(bad_type, bad_header, secret, {"now_seconds": timestamp})


def test_construct_event_rejects_tampered_body() -> None:
    secret = "whsec_tamper"
    envelope = {
        "id": "evt_1",
        "type": "payment.paid",
        "created_at": "2026-12-22T00:00:00.000Z",
        "data": {"payment_id": "pay_1"},
    }
    raw_body = json.dumps(envelope)
    timestamp = 1_700_000_000
    header = sign_webhook_payload(secret, raw_body, timestamp)
    tampered = json.dumps({**envelope, "data": {"payment_id": "pay_hacked"}})
    with pytest.raises(WebhookSignatureError, match="mismatch"):
        construct_event(tampered, header, secret, {"now_seconds": timestamp})


def test_construct_event_rejects_wrong_secret() -> None:
    envelope = {
        "id": "evt_1",
        "type": "payment.paid",
        "created_at": "2026-12-22T00:00:00.000Z",
        "data": {"ok": True},
    }
    raw_body = json.dumps(envelope)
    timestamp = 1_700_000_000
    header = sign_webhook_payload("whsec_right", raw_body, timestamp)
    with pytest.raises(WebhookSignatureError):
        construct_event(raw_body, header, "whsec_wrong", {"now_seconds": timestamp})


def test_malformed_signature_header() -> None:
    assert verify_webhook_signature("s", "{}", "not-a-signature") is False
    with pytest.raises(WebhookSignatureError, match="Malformed"):
        construct_event("{}", "v1=abc", "s")


def test_construct_event_requires_envelope_fields() -> None:
    secret = "whsec_fields"
    timestamp = 1_700_000_000

    def signed(payload: dict) -> tuple[str, str]:
        raw = json.dumps(payload)
        return raw, sign_webhook_payload(secret, raw, timestamp)

    raw, header = signed({"type": "payment.paid", "created_at": "t", "data": {}})
    with pytest.raises(WebhookSignatureError, match="missing id"):
        construct_event(raw, header, secret, {"now_seconds": timestamp})

    raw, header = signed({"id": "evt", "created_at": "t", "data": {}})
    with pytest.raises(WebhookSignatureError, match="unknown or missing type"):
        construct_event(raw, header, secret, {"now_seconds": timestamp})

    raw, header = signed({"id": "evt", "type": "payment.paid", "data": {}})
    with pytest.raises(WebhookSignatureError, match="missing created_at"):
        construct_event(raw, header, secret, {"now_seconds": timestamp})

    raw, header = signed(
        {"id": "evt", "type": "payment.paid", "created_at": "t", "data": ["nope"]}
    )
    with pytest.raises(WebhookSignatureError, match="missing data object"):
        construct_event(raw, header, secret, {"now_seconds": timestamp})


def test_construct_event_rejects_invalid_json() -> None:
    secret = "whsec_json"
    timestamp = 1_700_000_000
    raw = "{not-json"
    header = sign_webhook_payload(secret, raw, timestamp)
    with pytest.raises(WebhookSignatureError, match="not valid JSON"):
        construct_event(raw, header, secret, {"now_seconds": timestamp})


def test_resource_helpers_delegate_to_module() -> None:
    secret = "whsec_resource"
    envelope = {
        "id": "evt_1",
        "type": "fee_obligation.paid",
        "created_at": "2026-12-22T00:00:00.000Z",
        "data": {"id": "fo_1"},
    }
    raw_body = json.dumps(envelope)
    timestamp = 1_700_000_000
    header = sign_webhook_payload(secret, raw_body, timestamp)
    client = SatoshiFlowClient(api_key="sf_test_abc")
    assert client.webhooks.verify_signature(
        secret, raw_body, header, {"now_seconds": timestamp}
    )
    assert client.webhooks.construct_event(
        raw_body, header, secret, {"now_seconds": timestamp}
    ) == envelope
    assert client.construct_event(raw_body, header, secret, {"now_seconds": timestamp}) == envelope


def test_accepts_js_style_option_keys() -> None:
    secret = "whsec_js"
    raw_body = '{"ok":true}'
    timestamp = 1_700_000_000
    header = sign_webhook_payload(secret, raw_body, timestamp)
    assert verify_webhook_signature(
        secret,
        raw_body,
        header,
        {"nowSeconds": timestamp, "replayWindowSeconds": 300},
    )
