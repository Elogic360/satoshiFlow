"""Micro-credit resource + HTTP 402 / L402 handling."""

from __future__ import annotations

from unittest.mock import patch
from urllib.parse import urlparse

import pytest

from satoshiflow import PaymentRequiredError, SatoshiFlowClient, SatoshiFlowPaymentRequiredError
from tests.conftest import FakeResponse, UrlOpenMock, make_http_error, request_json


ACCOUNT = {
    "id": "mca_1",
    "customer_ref": "cust-1",
    "balance_msats": "10000",
    "balance_sats": "10",
    "remainder_msats": "0",
    "total_credited_msats": "10000",
    "total_debited_msats": "0",
    "created_at": "2026-12-25T00:00:00.000Z",
    "updated_at": "2026-12-25T00:00:00.000Z",
    "recent_entries": [],
}


def _handler(req):
    parsed = urlparse(req.full_url)
    path = parsed.path
    method = req.get_method()
    if path == "/v1/microcredits/accounts" and method == "POST":
        return FakeResponse(201, {**ACCOUNT, "balance_msats": "0", "balance_sats": "0"})
    if path == "/v1/microcredits/accounts/mca_1" and method == "GET":
        return FakeResponse(200, ACCOUNT)
    if path.endswith("/topup") and method == "POST":
        return FakeResponse(
            201,
            {
                "account_id": "mca_1",
                "payment": {"id": "pay_top", "status": "PAYMENT_READY"},
                "amount_sats": "10",
                "amount_msats": "10000",
                "credited": False,
                "message": "Top-up Payment Intent created.",
            },
        )
    if path.endswith("/debit") and method == "POST":
        body = request_json(req)
        if body.get("amountMsats") == "999999":
            return make_http_error(
                req.full_url,
                402,
                {
                    "error": {
                        "code": "PAYMENT_REQUIRED",
                        "message": "Insufficient micro-credit balance",
                    }
                },
                headers={
                    "WWW-Authenticate": (
                        'L402 realm="satoshiflow" error="insufficient_balance" '
                        'account_id="mca_1" topup="/v1/microcredits/accounts/mca_1/topup"'
                    )
                },
            )
        return FakeResponse(
            201,
            {
                "account": {**ACCOUNT, "balance_msats": "9615"},
                "entry": {
                    "id": "mce_1",
                    "direction": "DEBIT",
                    "amount_msats": body.get("amountMsats", "385"),
                    "idempotency_key": "k1",
                    "payment_intent_id": None,
                    "memo": None,
                    "created_at": "2026-12-25T00:00:00.000Z",
                },
                "replay": False,
            },
        )
    return make_http_error(req.full_url, 404, "nope")


def test_microcredits_resource_methods() -> None:
    mock = UrlOpenMock(_handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        created = client.microcredits.create_account(customer_ref="cust-1")
        assert created["id"] == "mca_1"
        got = client.microcredits.get_account("mca_1")
        assert got["balance_msats"] == "10000"
        topup = client.microcredits.create_topup("mca_1", amount_sats="10", idempotency_key="t1")
        assert topup["credited"] is False
        debit = client.microcredits.debit("mca_1", amount_msats="385", idempotency_key="d1")
        assert debit["entry"]["amount_msats"] == "385"

        # Top-level helpers
        client.create_micro_credit_account(customer_ref="cust-1")
        client.get_micro_credit_account("mca_1")
        client.create_micro_credit_topup("mca_1", amount_sats="10")
        client.debit_micro_credit("mca_1", amount_msats="385")

    paths = [f"{call.get_method()} {urlparse(call.full_url).path}" for call in mock.calls]
    assert "POST /v1/microcredits/accounts" in paths
    assert "GET /v1/microcredits/accounts/mca_1" in paths
    assert "POST /v1/microcredits/accounts/mca_1/topup" in paths
    assert "POST /v1/microcredits/accounts/mca_1/debit" in paths

    topup_call = next(call for call in mock.calls if call.full_url.endswith("/topup"))
    assert (
        topup_call.headers.get("Idempotency-Key")
        or topup_call.headers.get("Idempotency-key")
    ) == "t1"
    assert request_json(topup_call)["amountSats"] == "10"


def test_microcredits_402_l402_challenge() -> None:
    mock = UrlOpenMock(_handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_abc", base_url="http://api.test")
        with pytest.raises(PaymentRequiredError) as exc:
            client.microcredits.debit("mca_1", amount_msats="999999", idempotency_key="fail")
        err = exc.value
        assert isinstance(err, SatoshiFlowPaymentRequiredError)
        assert err.status == 402
        assert err.code == "PAYMENT_REQUIRED"
        assert err.www_authenticate is not None
        assert err.www_authenticate.startswith("L402")
        assert "insufficient_balance" in err.www_authenticate
