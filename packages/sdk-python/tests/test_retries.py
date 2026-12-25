"""Retry policy: idempotent 429/5xx/network only; honor Retry-After."""

from __future__ import annotations

from unittest.mock import patch
from urllib.error import URLError

import pytest

from satoshiflow import SatoshiFlowApiError, SatoshiFlowClient
from tests.conftest import PAYMENT_FIXTURE, FakeResponse, UrlOpenMock, make_http_error


def test_retries_idempotent_429_and_5xx_with_backoff() -> None:
    sleeps: list[float] = []
    hits = {"n": 0}

    def handler(req):
        hits["n"] += 1
        if hits["n"] < 3:
            status = 503 if hits["n"] == 1 else 429
            headers = {"Retry-After": "1"} if hits["n"] == 2 else None
            return make_http_error(
                req.full_url,
                status,
                {"error": {"code": "INTERNAL", "message": "busy"}},
                headers=headers,
            )
        return FakeResponse(200, PAYMENT_FIXTURE)

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_abc",
            base_url="http://api.test",
            max_retries=3,
            initial_backoff_ms=10,
            max_backoff_ms=100,
            sleep=lambda ms: sleeps.append(ms),
        )
        assert client.get_payment("pay_1")["id"] == "pay_1"
    assert hits["n"] == 3
    assert len(sleeps) == 2
    assert sleeps[0] >= 10
    # Second failure is 429 with Retry-After: 1s; delay is max(1000, exp)
    assert sleeps[1] >= 1000


def test_does_not_retry_non_idempotent_cancel() -> None:
    hits = {"n": 0}

    def handler(req):
        hits["n"] += 1
        return make_http_error(
            req.full_url,
            500,
            {"error": {"code": "INTERNAL", "message": "x"}},
        )

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_abc",
            base_url="http://api.test",
            max_retries=3,
            sleep=lambda _ms: None,
        )
        with pytest.raises(SatoshiFlowApiError):
            client.cancel_payment("pay_1")
    assert hits["n"] == 1


@pytest.mark.parametrize(
    "invoke",
    [
        lambda c: c.payments.verify_bitcoin_psbt("pay_1", {"psbt": "aa"}),
        lambda c: c.webhooks.create({"url": "https://x", "eventTypes": ["payment.paid"]}),
        lambda c: c.webhooks.delete("wh_1"),
        lambda c: c.webhooks.replay_delivery("del_1"),
        lambda c: c.fee_obligations.create_settle_invoice("fo_1"),
        lambda c: c.reconciliation.create_run({}),
    ],
)
def test_non_idempotent_mutations_are_not_retried(invoke) -> None:
    hits = {"n": 0}

    def handler(req):
        hits["n"] += 1
        return make_http_error(req.full_url, 503, {"error": {"message": "busy"}})

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_abc",
            base_url="http://api.test",
            max_retries=3,
            sleep=lambda _ms: None,
        )
        with pytest.raises(SatoshiFlowApiError):
            invoke(client)
    assert hits["n"] == 1


def test_retries_payment_create_because_idempotency_key_is_present() -> None:
    hits = {"n": 0}

    def handler(req):
        hits["n"] += 1
        if hits["n"] == 1:
            return make_http_error(req.full_url, 503, {"error": {"message": "busy"}})
        return FakeResponse(201, PAYMENT_FIXTURE)

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_abc",
            base_url="http://api.test",
            max_retries=3,
            sleep=lambda _ms: None,
        )
        created = client.payments.create({"amountSats": "1", "idempotencyKey": "k1"})
    assert created["id"] == "pay_1"
    assert hits["n"] == 2


def test_retries_network_errors_for_get() -> None:
    hits = {"n": 0}

    def handler(req):
        hits["n"] += 1
        if hits["n"] < 2:
            return URLError("temporary")
        return FakeResponse(200, PAYMENT_FIXTURE)

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_abc",
            base_url="http://api.test",
            max_retries=3,
            sleep=lambda _ms: None,
        )
        assert client.get_payment("pay_1")["id"] == "pay_1"
    assert hits["n"] == 2


def test_does_not_retry_network_errors_for_cancel() -> None:
    hits = {"n": 0}

    def handler(_req):
        hits["n"] += 1
        return URLError("temporary")

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_abc",
            base_url="http://api.test",
            max_retries=3,
            sleep=lambda _ms: None,
        )
        from satoshiflow import NetworkError

        with pytest.raises(NetworkError):
            client.cancel_payment("pay_1")
    assert hits["n"] == 1


def test_exhausts_retries_and_raises_last_error() -> None:
    hits = {"n": 0}

    def handler(req):
        hits["n"] += 1
        return make_http_error(req.full_url, 500, {"error": {"message": "nope"}})

    mock = UrlOpenMock(handler)
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_abc",
            base_url="http://api.test",
            max_retries=2,
            sleep=lambda _ms: None,
        )
        with pytest.raises(SatoshiFlowApiError):
            client.get_payment("pay_1")
    assert hits["n"] == 3
