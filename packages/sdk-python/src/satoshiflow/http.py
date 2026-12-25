"""HTTP client with retries, using stdlib urllib only."""

from __future__ import annotations

import json
import math
import random
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Mapping
from urllib.request import Request

from satoshiflow.errors import (
    NetworkError,
    RateLimitError,
    SatoshiFlowApiError,
    error_from_http_response,
)

UrlOpen = Callable[..., Any]
SleepFn = Callable[[float], None]


def default_sleep(ms: float) -> None:
    time.sleep(ms / 1000.0)


class HttpClient:
    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        max_retries: int = 3,
        initial_backoff_ms: int = 200,
        max_backoff_ms: int = 5000,
        sleep: SleepFn | None = None,
        urlopen: UrlOpen | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.max_retries = max_retries
        self.initial_backoff_ms = initial_backoff_ms
        self.max_backoff_ms = max_backoff_ms
        self.sleep = sleep or default_sleep
        self.urlopen = urlopen or urllib.request.urlopen
        self.timeout = timeout

    def request(
        self,
        *,
        method: str,
        path: str,
        body: Any = None,
        headers: Mapping[str, str] | None = None,
        idempotent: bool | None = None,
    ) -> Any:
        method_upper = method.upper()
        header_map = dict(headers or {})
        has_idempotency_key = bool(
            header_map.get("Idempotency-Key") or header_map.get("idempotency-key")
        )
        if idempotent is None:
            is_idempotent = (
                method_upper in ("GET", "HEAD", "OPTIONS") or has_idempotency_key
            )
        else:
            is_idempotent = idempotent

        attempt = 0
        last_error: BaseException | None = None

        while attempt <= self.max_retries:
            try:
                return self._send(method_upper, path, body, header_map, is_idempotent, attempt)
            except NetworkError as error:
                # NetworkError subclasses SatoshiFlowApiError; handle transport failures first.
                can_retry = is_idempotent and attempt < self.max_retries
                if not can_retry:
                    raise
                last_error = error
                self._backoff(attempt)
                attempt += 1
            except SatoshiFlowApiError as error:
                can_retry = is_idempotent and error.retryable and attempt < self.max_retries
                if not can_retry:
                    raise
                last_error = error
                rate_limit = error if isinstance(error, RateLimitError) else None
                self._backoff(attempt, rate_limit)
                attempt += 1

        if last_error is not None:
            raise last_error
        raise NetworkError(f"Exhausted retries for {method_upper} {path}")

    def _send(
        self,
        method: str,
        path: str,
        body: Any,
        headers: Mapping[str, str],
        is_idempotent: bool,
        attempt: int,
    ) -> Any:
        url = f"{self.base_url}{path}"
        request_headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Accept": "application/json",
        }
        data: bytes | None = None
        if body is not None:
            request_headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        request_headers.update(headers)

        req = Request(url, data=data, headers=request_headers, method=method)
        try:
            response = self.urlopen(req, timeout=self.timeout)
        except urllib.error.HTTPError as error:
            return self._handle_http_error(method, path, error, is_idempotent, attempt)
        except urllib.error.URLError as error:
            raise NetworkError(f"Network error calling {method} {path}", error) from error
        except TimeoutError as error:
            raise NetworkError(f"Network error calling {method} {path}", error) from error
        except OSError as error:
            raise NetworkError(f"Network error calling {method} {path}", error) from error

        try:
            status = _response_status(response)
            raw = _response_read(response)
            resp_headers = getattr(response, "headers", None)
        finally:
            closer = getattr(response, "close", None)
            if callable(closer):
                closer()

        if status == 204:
            return None

        parsed = _parse_body(raw)
        if status < 200 or status >= 300:
            raise error_from_http_response(method, path, status, parsed, resp_headers)
        return parsed

    def _handle_http_error(
        self,
        method: str,
        path: str,
        error: urllib.error.HTTPError,
        is_idempotent: bool,
        attempt: int,
    ) -> Any:
        status = int(error.code)
        try:
            raw = error.read()
        except Exception:
            raw = b""
        parsed = _parse_body(raw)
        if status == 204:
            return None
        api_error = error_from_http_response(method, path, status, parsed, error.headers)
        raise api_error

    def _backoff(self, attempt: int, rate_limit: RateLimitError | None = None) -> None:
        retry_after_ms: float | None = None
        if rate_limit is not None and rate_limit.retry_after_seconds is not None:
            retry_after_ms = rate_limit.retry_after_seconds * 1000
        exp = min(self.max_backoff_ms, self.initial_backoff_ms * (2**attempt))
        jitter = math.floor(random.random() * max(1, exp * 0.2))
        delay = max(retry_after_ms, exp) if retry_after_ms is not None else exp + jitter
        self.sleep(delay)


def _response_status(response: Any) -> int:
    status = getattr(response, "status", None)
    if status is None:
        getcode = getattr(response, "getcode", None)
        status = getcode() if callable(getcode) else 200
    return int(status)


def _response_read(response: Any) -> bytes | str:
    raw = response.read()
    if raw is None:
        return b""
    return raw


def _parse_body(raw: bytes | str | None) -> Any:
    if raw is None:
        return None
    if isinstance(raw, bytes):
        text = raw.decode("utf-8")
    else:
        text = str(raw)
    if not text:
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text
