"""Typed HTTP / SDK error hierarchy for the SatoshiFlow Python SDK."""

from __future__ import annotations

from typing import Any, Mapping

SatoshiFlowApiErrorCode = str

KNOWN_ERROR_CODES: frozenset[str] = frozenset(
    {
        "INVALID_ARGUMENT",
        "UNAUTHORIZED",
        "FORBIDDEN",
        "NOT_FOUND",
        "CONFLICT",
        "IDEMPOTENCY_CONFLICT",
        "QUOTE_EXPIRED",
        "INVALID_STATE_TRANSITION",
        "SIMULATION_DISABLED",
        "PAYMENT_REQUIRED",
        "CONFIG_ERROR",
        "RATE_LIMITED",
        "INTERNAL",
        "NETWORK",
        "WEBHOOK_SIGNATURE_INVALID",
        "UNKNOWN",
    }
)


def map_status_to_code(status: int) -> str:
    if status == 400:
        return "INVALID_ARGUMENT"
    if status == 401:
        return "UNAUTHORIZED"
    if status == 403:
        return "FORBIDDEN"
    if status == 402:
        return "PAYMENT_REQUIRED"
    if status == 404:
        return "NOT_FOUND"
    if status == 409:
        return "CONFLICT"
    if status == 410:
        return "QUOTE_EXPIRED"
    if status == 429:
        return "RATE_LIMITED"
    if status >= 500:
        return "INTERNAL"
    return "UNKNOWN"


class SatoshiFlowApiError(Exception):
    """Base error for SatoshiFlow HTTP and SDK failures."""

    def __init__(
        self,
        message: str,
        *,
        status: int,
        code: str | None = None,
        body: Any = None,
        request_id: str | None = None,
        details: Mapping[str, Any] | None = None,
        cause: BaseException | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code if code is not None else map_status_to_code(status)
        self.body = body
        self.request_id = request_id
        self.details: dict[str, Any] = dict(details) if details is not None else {}
        self.cause = cause
        if cause is not None:
            self.__cause__ = cause

    @property
    def retryable(self) -> bool:
        return self.status == 429 or self.status >= 500


class AuthError(SatoshiFlowApiError):
    def __init__(
        self,
        message: str,
        *,
        status: int,
        code: str | None = None,
        body: Any = None,
        request_id: str | None = None,
        details: Mapping[str, Any] | None = None,
        cause: BaseException | None = None,
    ) -> None:
        super().__init__(
            message,
            status=status,
            code=code if code is not None else "UNAUTHORIZED",
            body=body,
            request_id=request_id,
            details=details,
            cause=cause,
        )


class NotFoundError(SatoshiFlowApiError):
    def __init__(
        self,
        message: str,
        *,
        status: int,
        code: str | None = None,
        body: Any = None,
        request_id: str | None = None,
        details: Mapping[str, Any] | None = None,
        cause: BaseException | None = None,
    ) -> None:
        super().__init__(
            message,
            status=status,
            code=code if code is not None else "NOT_FOUND",
            body=body,
            request_id=request_id,
            details=details,
            cause=cause,
        )


class ConflictError(SatoshiFlowApiError):
    def __init__(
        self,
        message: str,
        *,
        status: int,
        code: str | None = None,
        body: Any = None,
        request_id: str | None = None,
        details: Mapping[str, Any] | None = None,
        cause: BaseException | None = None,
    ) -> None:
        super().__init__(
            message,
            status=status,
            code=code if code is not None else "CONFLICT",
            body=body,
            request_id=request_id,
            details=details,
            cause=cause,
        )


class RateLimitError(SatoshiFlowApiError):
    def __init__(
        self,
        message: str,
        *,
        status: int = 429,
        code: str | None = None,
        body: Any = None,
        request_id: str | None = None,
        details: Mapping[str, Any] | None = None,
        cause: BaseException | None = None,
        retry_after_seconds: float | None = None,
    ) -> None:
        super().__init__(
            message,
            status=status or 429,
            code=code if code is not None else "RATE_LIMITED",
            body=body,
            request_id=request_id,
            details=details,
            cause=cause,
        )
        self.retry_after_seconds = retry_after_seconds


class ValidationError(SatoshiFlowApiError):
    def __init__(
        self,
        message: str,
        *,
        status: int,
        code: str | None = None,
        body: Any = None,
        request_id: str | None = None,
        details: Mapping[str, Any] | None = None,
        cause: BaseException | None = None,
    ) -> None:
        super().__init__(
            message,
            status=status,
            code=code if code is not None else "INVALID_ARGUMENT",
            body=body,
            request_id=request_id,
            details=details,
            cause=cause,
        )


class PaymentRequiredError(SatoshiFlowApiError):
    def __init__(
        self,
        message: str,
        *,
        status: int = 402,
        code: str | None = None,
        body: Any = None,
        request_id: str | None = None,
        details: Mapping[str, Any] | None = None,
        cause: BaseException | None = None,
        www_authenticate: str | None = None,
    ) -> None:
        super().__init__(
            message,
            status=status or 402,
            code=code if code is not None else "PAYMENT_REQUIRED",
            body=body,
            request_id=request_id,
            details=details,
            cause=cause,
        )
        self.www_authenticate = www_authenticate


class NetworkError(SatoshiFlowApiError):
    def __init__(self, message: str, cause: BaseException | None = None) -> None:
        super().__init__(message, status=0, code="NETWORK", cause=cause)


class WebhookSignatureError(SatoshiFlowApiError):
    def __init__(
        self,
        message: str,
        details: Mapping[str, Any] | None = None,
    ) -> None:
        super().__init__(
            message,
            status=400,
            code="WEBHOOK_SIGNATURE_INVALID",
            details=details,
        )


# JS SDK aliases for 1:1 naming parity.
SatoshiFlowAuthError = AuthError
SatoshiFlowNotFoundError = NotFoundError
SatoshiFlowConflictError = ConflictError
SatoshiFlowRateLimitError = RateLimitError
SatoshiFlowValidationError = ValidationError
SatoshiFlowPaymentRequiredError = PaymentRequiredError
SatoshiFlowNetworkError = NetworkError
SatoshiFlowWebhookSignatureError = WebhookSignatureError


def _header_get(headers: Any, name: str) -> str | None:
    if headers is None:
        return None
    getter = getattr(headers, "get", None)
    if callable(getter):
        value = getter(name)
        if value is None:
            value = getter(name.lower())
        if value is None:
            value = getter(name.title())
        if value is not None:
            return str(value)
    if isinstance(headers, Mapping):
        lowered = {str(k).lower(): v for k, v in headers.items()}
        value = lowered.get(name.lower())
        if value is not None:
            return str(value)
    return None


def extract_error_body(body: Any) -> dict[str, Any] | None:
    if not body or not isinstance(body, dict):
        return None
    nested = body.get("error")
    if isinstance(nested, dict):
        return nested
    return body


def normalize_code(raw: str | None, status: int) -> str:
    if not raw:
        return map_status_to_code(status)
    if raw in KNOWN_ERROR_CODES:
        return raw
    return map_status_to_code(status)


def error_from_http_response(
    method: str,
    path: str,
    status: int,
    body: Any,
    headers: Any = None,
) -> SatoshiFlowApiError:
    envelope = extract_error_body(body)
    raw_code = envelope.get("code") if envelope else None
    code = normalize_code(raw_code if isinstance(raw_code, str) else None, status)
    message = None
    if envelope is not None:
        raw_message = envelope.get("message")
        if isinstance(raw_message, str) and raw_message:
            message = raw_message
    if message is None:
        message = f"SatoshiFlow API {method} {path} failed with status {status}"

    request_id: str | None = None
    if envelope is not None:
        raw_request_id = envelope.get("request_id")
        if isinstance(raw_request_id, str):
            request_id = raw_request_id
    if request_id is None:
        request_id = _header_get(headers, "x-request-id")

    details: dict[str, Any] | None = None
    if envelope is not None and isinstance(envelope.get("details"), dict):
        details = envelope["details"]

    kwargs: dict[str, Any] = {
        "status": status,
        "code": code,
        "body": body,
        "request_id": request_id,
        "details": details,
    }

    if status in (401, 403):
        return AuthError(message, **kwargs)
    if status == 402 or code == "PAYMENT_REQUIRED":
        www_authenticate = _header_get(headers, "www-authenticate")
        return PaymentRequiredError(
            message,
            www_authenticate=www_authenticate,
            **kwargs,
        )
    if status == 404:
        return NotFoundError(message, **kwargs)
    if status == 409 or code in ("IDEMPOTENCY_CONFLICT", "INVALID_STATE_TRANSITION"):
        return ConflictError(message, **kwargs)
    if status == 429:
        retry_after = _header_get(headers, "retry-after")
        retry_after_seconds: float | None = None
        if retry_after is not None:
            try:
                parsed = float(retry_after)
            except (TypeError, ValueError):
                parsed = float("nan")
            if parsed == parsed and parsed not in (float("inf"), float("-inf")):
                retry_after_seconds = parsed
        return RateLimitError(
            message,
            retry_after_seconds=retry_after_seconds,
            **kwargs,
        )
    if status == 400:
        return ValidationError(message, **kwargs)
    return SatoshiFlowApiError(message, **kwargs)
