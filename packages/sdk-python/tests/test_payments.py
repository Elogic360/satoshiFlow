"""Payments resource HTTP paths, camelCase bodies, and idempotency keys."""

from __future__ import annotations

import json
import re
from unittest.mock import patch

from satoshiflow import SatoshiFlowClient
from tests.conftest import (
    PAYMENT_FIXTURE,
    FakeResponse,
    UrlOpenMock,
    make_http_error,
    request_header,
    request_json,
)

UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.I,
)


def _payments_handler(req):
    url = req.full_url
    method = req.get_method()
    if url.endswith("/v1/payments") and method == "POST":
        return FakeResponse(201, PAYMENT_FIXTURE)
    if "/bitcoin/pay-to-many" in url:
        return FakeResponse(
            200,
            {
                "payment_id": "pay_1",
                "plan_kind": "DUAL_OUTPUT",
                "merchant_address": "bcrt1qmerchant",
                "merchant_sats": "9900",
                "fee_address": "bcrt1qfee",
                "fee_sats": "100",
                "bip21_splits_outputs": False,
                "uses_bip70": False,
                "electrum_pay_to_many": {},
                "sparrow_csv": "a,b\n",
                "bitcoin_core_outputs": {},
                "instructions": ["use electrum"],
            },
        )
    if "/bitcoin/verify-psbt" in url:
        return FakeResponse(
            200,
            {
                "payment_id": "pay_1",
                "ok": True,
                "status": "PAYMENT_DETECTED",
                "message": "broadcast",
                "txid": "abc",
                "merchant_vout": 0,
                "fee_vout": 1,
                "merchant_sats": "9900",
                "fee_sats": "100",
            },
        )
    if url.endswith("/lightning"):
        return FakeResponse(
            200,
            {
                "payment_id": "pay_1",
                "status": "PAYMENT_READY",
                "mode": "MERCHANT_PAID_PERIODIC",
                "checkout_url": None,
                "independent_invoices": 1,
                "customer_wallet_payments": 1,
                "fake_single_payment_split": False,
                "merchant": {
                    "payment_request": "lnbc1",
                    "payment_hash": "hh",
                    "node_pubkey": "pk",
                    "amount_sats": "9900",
                    "status": "OPEN",
                },
                "fee": {
                    "payment_request": None,
                    "payment_hash": None,
                    "node_pubkey": None,
                    "amount_sats": "100",
                    "status": "OBLIGATION",
                    "obligation_id": "fo_1",
                },
            },
        )
    if url.endswith("/cancel") and method == "POST":
        return FakeResponse(
            200,
            {"id": "pay_1", "status": "FAILED", "previous_status": "PAYMENT_READY"},
        )
    if "/v1/payments/pay_1" in url:
        return FakeResponse(200, PAYMENT_FIXTURE)
    if "/v1/payments?" in url or (url.endswith("/v1/payments") and method != "POST"):
        return FakeResponse(200, {"data": [], "next_cursor": None})
    return make_http_error(url, 404, "not found")


def test_payments_namespace_methods_call_public_rest_only() -> None:
    mock = UrlOpenMock(_payments_handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        created = client.payments.create({"amountSats": "10000", "idempotencyKey": "sdk-1"})
        assert created["id"] == "pay_1"
        assert client.payments.get("pay_1")["id"] == "pay_1"
        assert client.payments.list({"limit": 10}) == {"data": [], "next_cursor": None}
        assert client.payments.list({"api_key_id": "key_1"}) == {"data": [], "next_cursor": None}
        assert client.payments.cancel("pay_1")["status"] == "FAILED"
        assert client.payments.get_bitcoin_pay_to_many("pay_1")["bip21_splits_outputs"] is False
        assert client.payments.verify_bitcoin_psbt("pay_1", {"psbt": "cHNidP"})["ok"] is True
        assert client.payments.get_lightning("pay_1")["fake_single_payment_split"] is False
        assert client.get_payment("pay_1")["id"] == "pay_1"

    assert all(call.full_url.startswith("http://api.test/v1/") for call in mock.calls)
    create_call = next(
        call
        for call in mock.calls
        if call.get_method() == "POST" and call.full_url.endswith("/v1/payments")
    )
    assert request_header(create_call, "Authorization") == "Bearer sf_test_abc"
    assert request_header(create_call, "Idempotency-key") == "sdk-1"
    assert any("apiKeyId=key_1" in call.full_url for call in mock.calls)
    body = request_json(create_call)
    assert body == {"amountSats": "10000"}
    assert "idempotencyKey" not in body


def test_auto_generates_idempotency_key_when_omitted() -> None:
    seen: dict[str, str | None] = {"key": None}

    def handler(req):
        seen["key"] = request_header(req, "Idempotency-key")
        return FakeResponse(201, PAYMENT_FIXTURE)

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        client.create_payment({"amountSats": "1"})
    assert seen["key"] is not None
    assert UUID_RE.match(seen["key"])


def test_snake_case_kwargs_are_camelized_in_json_body() -> None:
    captured: dict[str, object] = {}

    def handler(req):
        captured["body"] = request_json(req)
        captured["key"] = request_header(req, "Idempotency-key")
        return FakeResponse(201, PAYMENT_FIXTURE)

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        client.payments.create(
            amount_sats="10000",
            rail_preference="AUTO",
            fee_mode="CUSTOMER_PAYS",
            lightning_fee_strategy="MERCHANT_PAID_PERIODIC",
            external_order_id="ord_1",
            wallet_supports_multi_output=True,
        )
    assert captured["body"] == {
        "amountSats": "10000",
        "railPreference": "AUTO",
        "feeMode": "CUSTOMER_PAYS",
        "lightningFeeStrategy": "MERCHANT_PAID_PERIODIC",
        "externalOrderId": "ord_1",
        "walletSupportsMultiOutput": True,
    }
    assert captured["key"]


def test_list_payments_encodes_query_params() -> None:
    mock = UrlOpenMock(_payments_handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        client.list_payments(cursor="abc", limit=5, status="PAID")
    url = mock.calls[0].full_url
    assert "cursor=abc" in url
    assert "limit=5" in url
    assert "status=PAID" in url


def test_verify_psbt_sends_camel_case_raw_tx_hex() -> None:
    captured: dict[str, object] = {}

    def handler(req):
        captured["body"] = request_json(req)
        captured["path"] = req.full_url
        return FakeResponse(
            200,
            {
                "payment_id": "pay_1",
                "ok": True,
                "status": "PAYMENT_DETECTED",
                "message": "ok",
                "txid": None,
                "merchant_vout": None,
                "fee_vout": None,
                "merchant_sats": "1",
                "fee_sats": "0",
            },
        )

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        client.verify_bitcoin_psbt("pay_1", raw_tx_hex="00ff", psbt="cHNidA==")
    assert captured["path"].endswith("/v1/payments/pay_1/bitcoin/verify-psbt")
    assert captured["body"] == {"rawTxHex": "00ff", "psbt": "cHNidA=="}


def test_create_payment_helper_always_sends_idempotency_header() -> None:
    mock = UrlOpenMock(lambda _req: FakeResponse(201, PAYMENT_FIXTURE))
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        client.create_payment(amountSats="2")
    assert request_header(mock.calls[0], "Idempotency-key")
    assert json.loads(mock.calls[0].data.decode("utf-8"))["amountSats"] == "2"
