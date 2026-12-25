"""HTTP error mapping into the typed exception hierarchy."""

from __future__ import annotations

from unittest.mock import patch

import pytest

from satoshiflow import (
    AuthError,
    ConflictError,
    NotFoundError,
    RateLimitError,
    SatoshiFlowApiError,
    SatoshiFlowClient,
    ValidationError,
)
from satoshiflow.errors import error_from_http_response
from tests.conftest import UrlOpenMock, make_http_error


def _client(handler) -> SatoshiFlowClient:
    mock = UrlOpenMock(handler)
    client = SatoshiFlowClient(
        api_key="sf_test_x",
        base_url="http://api.test",
        max_retries=0,
        sleep=lambda _ms: None,
    )
    client._urlopen_mock = mock  # type: ignore[attr-defined]
    return client


def test_maps_404_to_not_found() -> None:
    mock = UrlOpenMock(
        lambda req: make_http_error(
            req.full_url,
            404,
            {"error": {"code": "NOT_FOUND", "message": "missing"}},
        )
    )
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_x", base_url="http://api.test")
        with pytest.raises(NotFoundError) as exc:
            client.get_payment("x")
    assert exc.value.status == 404
    assert exc.value.code == "NOT_FOUND"
    assert exc.value.retryable is False


def test_maps_401_to_auth_error() -> None:
    mock = UrlOpenMock(
        lambda req: make_http_error(
            req.full_url,
            401,
            {"error": {"code": "UNAUTHORIZED", "message": "nope"}},
        )
    )
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_x", base_url="http://api.test")
        with pytest.raises(AuthError) as exc:
            client.get_payment("x")
    assert exc.value.status == 401
    assert exc.value.code == "UNAUTHORIZED"


def test_maps_409_idempotency_conflict() -> None:
    mock = UrlOpenMock(
        lambda req: make_http_error(
            req.full_url,
            409,
            {"error": {"code": "IDEMPOTENCY_CONFLICT", "message": "conflict"}},
        )
    )
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_x", base_url="http://api.test")
        with pytest.raises(ConflictError) as exc:
            client.get_payment("x")
    assert exc.value.code == "IDEMPOTENCY_CONFLICT"


def test_maps_400_to_validation_error() -> None:
    mock = UrlOpenMock(
        lambda req: make_http_error(
            req.full_url,
            400,
            {"error": {"code": "INVALID_ARGUMENT", "message": "bad"}},
        )
    )
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(api_key="sf_test_x", base_url="http://api.test")
        with pytest.raises(ValidationError):
            client.get_payment("x")


def test_maps_429_to_rate_limit_with_retry_after() -> None:
    mock = UrlOpenMock(
        lambda req: make_http_error(
            req.full_url,
            429,
            {"error": {"code": "RATE_LIMITED", "message": "slow"}},
            headers={"Retry-After": "2"},
        )
    )
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_x",
            base_url="http://api.test",
            max_retries=0,
        )
        with pytest.raises(RateLimitError) as exc:
            client.get_payment("x")
    assert exc.value.retry_after_seconds == 2
    assert exc.value.retryable is True


def test_maps_500_as_retryable_api_error() -> None:
    mock = UrlOpenMock(
        lambda req: make_http_error(
            req.full_url,
            500,
            {"error": {"code": "INTERNAL", "message": "boom"}},
        )
    )
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_x",
            base_url="http://api.test",
            max_retries=0,
        )
        with pytest.raises(SatoshiFlowApiError) as exc:
            client.get_payment("x")
    assert exc.value.status == 500
    assert exc.value.retryable is True


def test_error_includes_request_id_and_details() -> None:
    err = error_from_http_response(
        "GET",
        "/v1/payments/x",
        404,
        {
            "error": {
                "code": "NOT_FOUND",
                "message": "missing",
                "request_id": "req_123",
                "details": {"id": "x"},
            }
        },
    )
    assert isinstance(err, NotFoundError)
    assert err.request_id == "req_123"
    assert err.details == {"id": "x"}
    assert err.body["error"]["message"] == "missing"


def test_network_error_on_url_failure() -> None:
    from urllib.error import URLError

    from satoshiflow import NetworkError

    mock = UrlOpenMock(lambda _req: URLError("down"))
    with patch("urllib.request.urlopen", mock):
        client = SatoshiFlowClient(
            api_key="sf_test_x",
            base_url="http://api.test",
            max_retries=0,
        )
        with pytest.raises(NetworkError) as exc:
            client.get_payment("x")
    assert exc.value.status == 0
    assert exc.value.code == "NETWORK"
    assert exc.value.retryable is False
