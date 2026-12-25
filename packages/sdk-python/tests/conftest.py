"""Shared fixtures and urllib mocks for the SatoshiFlow Python SDK tests."""

from __future__ import annotations

import io
import json
from email.message import Message
from typing import Any, Callable
from urllib.error import HTTPError
from urllib.request import Request

import pytest

PAYMENT_FIXTURE: dict[str, Any] = {
    "id": "pay_1",
    "status": "PAYMENT_READY",
    "rail": "AUTO",
    "fee_mode": "CUSTOMER_PAYS",
    "lightning_fee_strategy": "MERCHANT_PAID_PERIODIC",
    "fee_details": {
        "fee_sats": "100",
        "merchant_sats": "9900",
        "total_sats": "10000",
        "fee_bps": 100,
        "fee_mode": "CUSTOMER_PAYS",
        "quote_id": None,
        "quote_expires_at": None,
        "plan_kind": "DUAL_OUTPUT",
        "fee_below_dust": False,
        "dust_threshold_sats": None,
    },
    "payment_methods": {"onchain": None, "lightning": None},
    "checkout_url": None,
    "expires_at": None,
    "created_at": "2026-12-22T00:00:00.000Z",
    "updated_at": "2026-12-22T00:00:00.000Z",
}


class FakeResponse:
    def __init__(
        self,
        status: int,
        body: Any = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.status = status
        if body is None:
            self._raw = b""
        elif isinstance(body, (bytes, bytearray)):
            self._raw = bytes(body)
        elif isinstance(body, str):
            self._raw = body.encode("utf-8")
        else:
            self._raw = json.dumps(body).encode("utf-8")
        message = Message()
        for key, value in (headers or {}).items():
            message[key] = value
        self.headers = message

    def read(self, amt: int | None = None) -> bytes:
        if amt is None:
            data = self._raw
            self._raw = b""
            return data
        data = self._raw[:amt]
        self._raw = self._raw[amt:]
        return data

    def readline(self) -> bytes:
        if not self._raw:
            return b""
        idx = self._raw.find(b"\n")
        if idx == -1:
            data = self._raw
            self._raw = b""
            return data
        data = self._raw[: idx + 1]
        self._raw = self._raw[idx + 1 :]
        return data

    def getcode(self) -> int:
        return self.status

    def close(self) -> None:
        return None

    def __enter__(self) -> FakeResponse:
        return self

    def __exit__(self, *args: object) -> None:
        return None


def make_http_error(
    url: str,
    status: int,
    body: Any = None,
    headers: dict[str, str] | None = None,
) -> HTTPError:
    if body is None:
        raw = b""
    elif isinstance(body, (bytes, bytearray)):
        raw = bytes(body)
    elif isinstance(body, str):
        raw = body.encode("utf-8")
    else:
        raw = json.dumps(body).encode("utf-8")
    message = Message()
    for key, value in (headers or {}).items():
        message[key] = value
    return HTTPError(url, status, "error", message, io.BytesIO(raw))


def request_header(req: Request, name: str) -> str | None:
    return req.get_header(name) or req.get_header(name.capitalize()) or req.headers.get(name)


def request_json(req: Request) -> Any:
    if not req.data:
        return None
    return json.loads(req.data.decode("utf-8"))


Handler = Callable[[Request], FakeResponse | HTTPError | BaseException]


class UrlOpenMock:
    def __init__(self, handler: Handler) -> None:
        self.handler = handler
        self.calls: list[Request] = []

    def __call__(self, req: Request, timeout: float | None = None) -> FakeResponse:
        self.calls.append(req)
        result = self.handler(req)
        if isinstance(result, BaseException):
            raise result
        if isinstance(result, HTTPError):
            raise result
        return result


@pytest.fixture
def payment_fixture() -> dict[str, Any]:
    return dict(PAYMENT_FIXTURE)
