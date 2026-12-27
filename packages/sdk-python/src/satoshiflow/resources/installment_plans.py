"""Layaway / accumulating installment plans resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote, urlencode

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping
from satoshiflow.webhooks import generate_idempotency_key


class InstallmentPlansResource:
    def __init__(self, http: HttpClient) -> None:
        self._http = http

    def create(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        merged = {**(dict(input) if input else {}), **kwargs}
        idempotency_key = merged.pop("idempotencyKey", None) or merged.pop(
            "idempotency_key", None
        )
        key = idempotency_key if idempotency_key else generate_idempotency_key()
        body = camelize_mapping(merged)
        return self._http.request(
            method="POST",
            path="/v1/installment-plans",
            body=body,
            headers={"Idempotency-Key": str(key)},
            idempotent=True,
        )

    def get(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/installment-plans/{quote(id, safe='')}",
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
        path = "/v1/installment-plans"
        if params:
            path = f"{path}?{urlencode(params)}"
        return self._http.request(method="GET", path=path)

    def create_payment(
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
        body = camelize_mapping(merged)
        return self._http.request(
            method="POST",
            path=f"/v1/installment-plans/{quote(id, safe='')}/payments",
            body=body,
            headers={"Idempotency-Key": str(key)},
            idempotent=True,
        )

    def settle(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        body = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        return self._http.request(
            method="POST",
            path=f"/v1/installment-plans/{quote(id, safe='')}/settle",
            body=body,
            idempotent=False,
        )

    def cancel(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/installment-plans/{quote(id, safe='')}/cancel",
            idempotent=False,
        )

    def expire(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/installment-plans/{quote(id, safe='')}/expire",
            idempotent=False,
        )