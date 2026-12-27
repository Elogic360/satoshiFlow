"""Subscription billing resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote, urlencode

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping
from satoshiflow.webhooks import generate_idempotency_key


class SubscriptionsResource:
    def __init__(self, http: HttpClient) -> None:
        self._http = http

    def create(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        body = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        return self._http.request(
            method="POST",
            path="/v1/subscriptions",
            body=body,
            idempotent=False,
        )

    def get(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/subscriptions/{quote(id, safe='')}",
        )

    def list(
        self,
        *,
        status: str | None = None,
        api_key_id: str | None = None,
        apiKeyId: str | None = None,
    ) -> Any:
        params: dict[str, str] = {}
        if status:
            params["status"] = status
        key_id = apiKeyId or api_key_id
        if key_id:
            params["apiKeyId"] = key_id
        path = "/v1/subscriptions"
        if params:
            path = f"{path}?{urlencode(params)}"
        return self._http.request(method="GET", path=path)

    def pause(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/subscriptions/{quote(id, safe='')}/pause",
            idempotent=False,
        )

    def resume(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/subscriptions/{quote(id, safe='')}/resume",
            idempotent=False,
        )

    def cancel(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/subscriptions/{quote(id, safe='')}/cancel",
            idempotent=False,
        )

    def renew(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        merged = {**(dict(input) if input else {}), **kwargs}
        idempotency_key = merged.pop("idempotencyKey", None) or merged.pop(
            "idempotency_key", None
        )
        key = idempotency_key if idempotency_key else generate_idempotency_key()
        body = camelize_mapping(merged) if merged else None
        return self._http.request(
            method="POST",
            path=f"/v1/subscriptions/{quote(id, safe='')}/renew",
            body=body,
            headers={"Idempotency-Key": str(key)},
            idempotent=True,
        )