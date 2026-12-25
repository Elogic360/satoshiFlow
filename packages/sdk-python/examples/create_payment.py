#!/usr/bin/env python3
"""Create a non-custodial SatoshiFlow payment via the Python SDK.

Required env:
  SATOSHIFLOW_API_KEY  — sf_test_… (sandbox) or sf_live_…
Optional:
  SATOSHIFLOW_BASE_URL — defaults from key prefix; use http://localhost:3000 for local API

Run (from packages/sdk-python after pip install -e .):
  python examples/create_payment.py
"""

from __future__ import annotations

import json
import os
import sys
import time

from satoshiflow import SatoshiFlowApiError, SatoshiFlowClient


def main() -> None:
    api_key = os.environ.get("SATOSHIFLOW_API_KEY")
    if not api_key:
        raise SystemExit("Set SATOSHIFLOW_API_KEY to an sf_test_ or sf_live_ key")

    kwargs: dict[str, str] = {"api_key": api_key}
    base_url = os.environ.get("SATOSHIFLOW_BASE_URL")
    if base_url:
        kwargs["base_url"] = base_url
    client = SatoshiFlowClient(**kwargs)

    payment = client.payments.create(
        {
            "amountSats": "10000",
            "currency": "USD",
            "railPreference": "AUTO",
            "feeMode": "CUSTOMER_PAYS",
            "lightningFeeStrategy": "MERCHANT_PAID_PERIODIC",
            "externalOrderId": f"example-{int(time.time() * 1000)}",
            # Explicit key recommended for order retries; omit to auto-generate UUID
            "idempotencyKey": f"example-create-{int(time.time() * 1000)}",
        }
    )

    sys.stdout.write(
        json.dumps(
            {
                "id": payment["id"],
                "status": payment["status"],
                "checkout_url": payment["checkout_url"],
                "fee_details": payment["fee_details"],
                "onchain": payment["payment_methods"]["onchain"],
                "lightning": payment["payment_methods"]["lightning"],
                "events_url": client.checkout.build_events_url(payment["id"]),
            },
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    try:
        main()
    except SatoshiFlowApiError as error:
        print(type(error).__name__, error.status, error.code, error, error.body, file=sys.stderr)
        raise SystemExit(1) from error
