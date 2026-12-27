"""Checkout, webhooks, fee obligations, ledger, and reconciliation paths."""

from __future__ import annotations

from unittest.mock import patch
from urllib.parse import urlparse

from satoshiflow import SatoshiFlowClient
from tests.conftest import FakeResponse, UrlOpenMock, make_http_error, request_json


def _resource_handler(req):
    parsed = urlparse(req.full_url)
    path = parsed.path
    method = req.get_method()
    if path == "/v1/checkout/tok":
        return FakeResponse(
            200,
            {
                "id": "tok",
                "status": "PAYMENT_READY",
                "rail": "AUTO",
                "orchestration": "BOTH",
                "expires_at": None,
                "amounts": {
                    "merchant_sats": "1",
                    "fee_sats": "1",
                    "total_sats": "2",
                    "fiat_amount_minor": None,
                    "fiat_currency": "USD",
                    "exchange_rate_minor_per_btc": None,
                },
                "merchant_payment_status": "PENDING",
                "fee_payment_status": "PENDING",
                "selected_rail": None,
                "bitcoin": None,
                "lightning": None,
                "fee_obligation_id": None,
            },
        )
    if path == "/v1/webhooks" and method == "POST":
        return FakeResponse(
            201,
            {
                "id": "wh_1",
                "url": "https://merchant.example/hooks",
                "eventTypes": ["payment.paid"],
                "isActive": True,
                "secret": "whsec_x",
                "createdAt": "2026-12-22T00:00:00.000Z",
                "updatedAt": "2026-12-22T00:00:00.000Z",
            },
        )
    if path == "/v1/webhooks" and method == "GET":
        return FakeResponse(200, {"data": []})
    if path.startswith("/v1/webhooks/") and method == "DELETE":
        return FakeResponse(204, None)
    if path == "/v1/webhooks/deliveries" and method == "GET":
        return FakeResponse(200, {"data": []})
    if "/replay" in path:
        return FakeResponse(
            200,
            {
                "id": "del_1",
                "status": "PENDING",
                "event_type": "payment.paid",
                "attempts": 1,
                "next_attempt_at": None,
            },
        )
    if path == "/v1/fee-obligations" and method == "GET":
        return FakeResponse(200, {"data": []})
    if "/settle-invoice" in path:
        return FakeResponse(
            201,
            {
                "fee_obligation_id": "fo_1",
                "amount_sats": "100",
                "payment_request": "lnbc1",
                "payment_hash": "hh",
                "fee_node_pubkey": "pk",
                "status": "INVOICED",
            },
        )
    if path == "/v1/ledger/entries":
        return FakeResponse(200, {"data": [], "next_cursor": None})
    if path == "/v1/microcredits/accounts" and method == "GET":
        return FakeResponse(200, {"data": []})
    if path == "/v1/subscriptions" and method == "GET":
        return FakeResponse(200, {"data": []})
    if path == "/v1/installment-plans" and method == "GET":
        return FakeResponse(200, {"data": []})
    if path == "/v1/reconciliation/runs" and method == "POST":
        return FakeResponse(
            201,
            {
                "id": "rr_1",
                "merchant_id": "m1",
                "status": "COMPLETED",
                "started_at": "2026-12-22T00:00:00.000Z",
                "finished_at": "2026-12-22T00:00:00.000Z",
                "summary": {},
                "discrepancies": [],
            },
        )
    if path == "/v1/reconciliation/by-api-key":
        return FakeResponse(
            200,
            {
                "businesses": [
                    {
                        "apiKeyId": "key_1",
                        "keyPrefix": "sf_test_ab12",
                        "label": "Storefront",
                        "businessName": "North Shop",
                        "paymentCount": 1,
                        "settledMerchantMsat": "1000",
                        "feeObligationMsat": "0",
                        "settledFeeMsat": "10",
                        "discrepancyMsat": "0",
                        "status": "CLEAN",
                    }
                ],
                "allBusinesses": {
                    "apiKeyId": None,
                    "keyPrefix": None,
                    "label": "All Businesses",
                    "businessName": "All Businesses",
                    "paymentCount": 1,
                    "settledMerchantMsat": "1000",
                    "feeObligationMsat": "0",
                    "settledFeeMsat": "10",
                    "discrepancyMsat": "0",
                    "status": "CLEAN",
                },
            },
        )
    if path == "/v1/reconciliation/runs/rr_1":
        return FakeResponse(
            200,
            {
                "id": "rr_1",
                "merchant_id": "m1",
                "status": "COMPLETED",
                "started_at": "2026-12-22T00:00:00.000Z",
                "finished_at": "2026-12-22T00:00:00.000Z",
                "summary": {},
                "discrepancies": [],
            },
        )
    return make_http_error(req.full_url, 404, "nope")


def test_checkout_webhooks_fee_ledger_reconciliation_hit_correct_paths() -> None:
    mock = UrlOpenMock(_resource_handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        assert client.checkout.get("tok")["id"] == "tok"
        assert client.checkout.build_events_url("tok") == "http://api.test/v1/checkout/tok/events"
        created = client.webhooks.create(
            {"url": "https://merchant.example/hooks", "eventTypes": ["payment.paid"]}
        )
        assert created["id"] == "wh_1"
        client.webhooks.list()
        client.webhooks.delete("wh_1")
        client.webhooks.list_deliveries()
        client.webhooks.replay_delivery("del_1")
        client.fee_obligations.list()
        client.fee_obligations.create_settle_invoice("fo_1")
        client.ledger.list_entries({"limit": 5})
        client.reconciliation.create_run({})
        client.reconciliation.get_run("rr_1")
        by_key = client.reconciliation.by_api_key()
        assert by_key["businesses"][0]["businessName"] == "North Shop"

        # Top-level helpers
        assert client.get_checkout("tok")["id"] == "tok"
        client.create_webhook(url="https://merchant.example/hooks", event_types=["payment.paid"])
        client.list_webhooks()
        client.delete_webhook("wh_1")
        client.replay_webhook_delivery("del_1")
        client.list_fee_obligations()
        client.create_fee_settle_invoice("fo_1", expiry_seconds=60)
        client.list_webhook_deliveries()
        client.list_ledger_entries(limit=5)
        client.create_reconciliation_run(merchant_id="m1", payment_ids=["pay_1"])
        client.get_reconciliation_run("rr_1")

    paths = [f"{call.get_method()} {urlparse(call.full_url).path}" for call in mock.calls]
    for expected in [
        "GET /v1/checkout/tok",
        "POST /v1/webhooks",
        "GET /v1/webhooks",
        "DELETE /v1/webhooks/wh_1",
        "GET /v1/webhooks/deliveries",
        "POST /v1/webhooks/deliveries/del_1/replay",
        "GET /v1/fee-obligations",
        "POST /v1/fee-obligations/fo_1/settle-invoice",
        "GET /v1/ledger/entries",
        "POST /v1/reconciliation/runs",
        "GET /v1/reconciliation/runs/rr_1",
        "GET /v1/reconciliation/by-api-key",
    ]:
        assert expected in paths

    webhook_create = next(
        call
        for call in mock.calls
        if call.get_method() == "POST" and urlparse(call.full_url).path == "/v1/webhooks"
    )
    assert request_json(webhook_create)["eventTypes"] == ["payment.paid"]

    settle = next(call for call in mock.calls if "/settle-invoice" in call.full_url and call.data)
    # last settle used snake_case helper kwargs
    bodies = [request_json(call) for call in mock.calls if "/settle-invoice" in call.full_url]
    assert {"expirySeconds": 60} in bodies

    recon = [
        request_json(call)
        for call in mock.calls
        if urlparse(call.full_url).path == "/v1/reconciliation/runs" and call.get_method() == "POST"
    ]
    assert {"merchantId": "m1", "paymentIds": ["pay_1"]} in recon


def test_list_filters_encode_api_key_id() -> None:
    mock = UrlOpenMock(_resource_handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        client.ledger.list_entries(api_key_id="key_1")
        client.subscriptions.list(api_key_id="key_1")
        client.installment_plans.list(apiKeyId="key_1")
        client.microcredits.list_accounts(api_key_id="key_1")
        client.reconciliation.by_api_key(api_key_id="key_1")
    urls = [call.full_url for call in mock.calls]
    assert any("/v1/ledger/entries?" in url and "apiKeyId=key_1" in url for url in urls)
    assert any("/v1/subscriptions?" in url and "apiKeyId=key_1" in url for url in urls)
    assert any("/v1/installment-plans?" in url and "apiKeyId=key_1" in url for url in urls)
    assert any("/v1/microcredits/accounts?" in url and "apiKeyId=key_1" in url for url in urls)
    assert any("/v1/reconciliation/by-api-key?" in url and "apiKeyId=key_1" in url for url in urls)


def test_ledger_list_encodes_cursor_and_limit() -> None:
    mock = UrlOpenMock(_resource_handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        client.ledger.list_entries(cursor="c1", limit=20)
    assert "cursor=c1" in mock.calls[0].full_url
    assert "limit=20" in mock.calls[0].full_url


def test_checkout_stream_events_parses_sse() -> None:
    sse = (
        ": keepalive\n"
        "event: PAID\n"
        'data: {"event":"PAID","paymentId":"tok","status":"PAID","at":"2026-12-22T00:00:00.000Z"}\n'
        "\n"
    )
    events: list[dict] = []
    comments: list[str] = []

    def handler(req):
        assert req.full_url.endswith("/v1/checkout/tok/events")
        return FakeResponse(200, sse, headers={"Content-Type": "text/event-stream"})

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        sub = client.checkout.stream_events(
            "tok",
            on_event=events.append,
            on_comment=comments.append,
        )
        sub.join(timeout=2)
    assert comments == ["keepalive"]
    assert events[0]["event"] == "PAID"
    assert events[0]["paymentId"] == "tok"
