#!/usr/bin/env python3
"""Minimal webhook verifier using satoshiflow construct_event.

Required env:
  SATOSHIFLOW_WEBHOOK_SECRET — secret returned once from POST /v1/webhooks

This example verifies a raw body + signature header (as your HTTP framework
should expose them). It does not hardcode secrets or invent endpoints.

Run:
  SATOSHIFLOW_WEBHOOK_SECRET=whsec_… python examples/webhook_handler.py

For a real server, wire `handle_webhook` into Flask/FastAPI/Django with raw body parsing.
"""

from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timezone
from typing import Any

from satoshiflow import (
    SatoshiFlowClient,
    WebhookSignatureError,
    sign_webhook_payload,
)


def handle_webhook(
    raw_body: str,
    signature_header: str | None,
    secret: str,
) -> dict[str, Any]:
    if not signature_header:
        raise WebhookSignatureError("Missing X-SatoshiFlow-Signature header")
    return SatoshiFlowClient.construct_event(raw_body, signature_header, secret)


def dispatch(event: dict[str, Any]) -> None:
    event_type = event["type"]
    data = event["data"]
    if event_type == "payment.paid":
        sys.stdout.write(f"fulfill order for {data.get('payment_id')}\n")
    elif event_type == "payment.expired":
        sys.stdout.write(f"mark expired {data.get('payment_id')}\n")
    elif event_type == "fee_obligation.paid":
        sys.stdout.write("fee obligation settled\n")
    else:
        sys.stdout.write(f"ignored event {event_type}\n")


def demo() -> None:
    secret = os.environ.get("SATOSHIFLOW_WEBHOOK_SECRET")
    if not secret:
        raise SystemExit(
            "Set SATOSHIFLOW_WEBHOOK_SECRET from your webhook endpoint create response"
        )

    # Local self-check: sign a sample envelope the same way SatoshiFlow workers do.
    # In production, raw_body and signature come from the HTTP request.
    envelope = {
        "id": "evt_example",
        "type": "payment.paid",
        "created_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "data": {
            "payment_id": "pay_example",
            "status": "PAID",
            "merchant_settlement": {},
            "fee_settlement": {},
        },
    }
    raw_body = json.dumps(envelope)
    now = int(time.time())
    signature = sign_webhook_payload(secret, raw_body, now)

    event = handle_webhook(raw_body, signature, secret)
    dispatch(event)


if __name__ == "__main__":
    try:
        demo()
    except WebhookSignatureError as error:
        print("signature rejected:", error, file=sys.stderr)
        raise SystemExit(1) from error
