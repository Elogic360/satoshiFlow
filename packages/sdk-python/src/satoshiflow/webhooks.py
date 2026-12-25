"""HMAC webhook verification matching SatoshiFlow workers and @satoshiflow/sdk-js."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import time
import uuid
from typing import Any, TypedDict

from satoshiflow.errors import WebhookSignatureError
from satoshiflow.types import WEBHOOK_EVENT_TYPES, WebhookEnvelope

DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS = 300

_SIGNATURE_RE = re.compile(r"^t=(\d+),v1=([0-9a-fA-F]+)$")


class VerifyWebhookSignatureOptions(TypedDict, total=False):
    now_seconds: int
    nowSeconds: int
    replay_window_seconds: int
    replayWindowSeconds: int


class ConstructEventOptions(VerifyWebhookSignatureOptions, total=False):
    delivery_id: str
    deliveryId: str


def _option_int(options: dict[str, Any] | None, *keys: str, default: int) -> int:
    if not options:
        return default
    for key in keys:
        if key in options and options[key] is not None:
            return int(options[key])
    return default


def verify_webhook_signature_detailed(
    secret: str,
    raw_body: str,
    signature_header: str,
    options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    now = _option_int(
        options,
        "now_seconds",
        "nowSeconds",
        default=int(time.time()),
    )
    window = _option_int(
        options,
        "replay_window_seconds",
        "replayWindowSeconds",
        default=DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS,
    )
    match = _SIGNATURE_RE.match(signature_header.strip() if signature_header else "")
    if not match:
        return {"ok": False, "reason": "Malformed signature header"}
    timestamp = int(match.group(1))
    provided = match.group(2)
    if abs(now - timestamp) > window:
        return {"ok": False, "reason": "Signature timestamp outside replay window"}
    expected = hmac.new(
        secret.encode("utf-8"),
        f"{timestamp}.{raw_body}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    provided_bytes = provided.lower().encode("ascii")
    expected_bytes = expected.lower().encode("ascii")
    if len(provided_bytes) != len(expected_bytes) or not hmac.compare_digest(
        provided_bytes, expected_bytes
    ):
        return {"ok": False, "reason": "Signature mismatch"}
    return {"ok": True, "timestamp": timestamp}


def verify_webhook_signature(
    secret: str,
    raw_body: str,
    signature_header: str,
    options: dict[str, Any] | None = None,
) -> bool:
    """Verify X-SatoshiFlow-Signature: t=<unix>,v1=<hex>."""
    result = verify_webhook_signature_detailed(secret, raw_body, signature_header, options)
    return bool(result.get("ok"))


def construct_event(
    raw_body: str,
    signature_header: str,
    secret: str,
    options: dict[str, Any] | None = None,
) -> WebhookEnvelope:
    """Verify signature + parse typed webhook event envelope."""
    verified = verify_webhook_signature_detailed(secret, raw_body, signature_header, options)
    if not verified.get("ok"):
        reason = str(verified.get("reason") or "Signature verification failed")
        raise WebhookSignatureError(reason, {"reason": reason})

    try:
        parsed: Any = json.loads(raw_body)
    except json.JSONDecodeError as cause:
        raise WebhookSignatureError(
            "Webhook body is not valid JSON",
            {"cause": str(cause)},
        ) from cause

    if not isinstance(parsed, dict):
        raise WebhookSignatureError("Webhook body must be a JSON object")

    event_id = parsed.get("id")
    event_type = parsed.get("type")
    created_at = parsed.get("created_at")
    data = parsed.get("data")

    if not isinstance(event_id, str) or not event_id:
        raise WebhookSignatureError("Webhook envelope missing id")
    if not isinstance(event_type, str) or event_type not in WEBHOOK_EVENT_TYPES:
        raise WebhookSignatureError(
            "Webhook envelope has unknown or missing type",
            {"type": event_type if event_type is not None else None},
        )
    if not isinstance(created_at, str) or not created_at:
        raise WebhookSignatureError("Webhook envelope missing created_at")
    if not isinstance(data, dict):
        raise WebhookSignatureError("Webhook envelope missing data object")

    return {
        "id": event_id,
        "type": event_type,
        "created_at": created_at,
        "data": data,
    }


def generate_idempotency_key() -> str:
    """Generate a URL-safe Idempotency-Key (UUID)."""
    return str(uuid.uuid4())


def sign_webhook_payload(
    secret: str,
    raw_body: str,
    timestamp_seconds: int | None = None,
) -> str:
    """Test helper: sign a payload the same way SatoshiFlow workers do."""
    timestamp = int(time.time()) if timestamp_seconds is None else int(timestamp_seconds)
    digest = hmac.new(
        secret.encode("utf-8"),
        f"{timestamp}.{raw_body}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"t={timestamp},v1={digest}"
