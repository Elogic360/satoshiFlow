"""Payments resource — public REST only."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote, urlencode

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping
from satoshiflow.webhooks import generate_idempotency_key


class PaymentsResource:
    def __init__(self, http: HttpClient) -> None:
        self._http = http

    def create(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        payload = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        idempotency_key = payload.pop("idempotencyKey", None)
        key = str(idempotency_key) if idempotency_key else generate_idempotency_key()
        return self._http.request(
            method="POST",
            path="/v1/payments",
            body=payload,
            headers={"Idempotency-Key": key},
            idempotent=True,
        )

    def get(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/payments/{quote(id, safe='')}",
        )

    def list(
        self,
        options: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        params_in = {**(dict(options) if options else {}), **kwargs}
        params: dict[str, str] = {}
        cursor = params_in.get("cursor")
        limit = params_in.get("limit")
        status = params_in.get("status")
        api_key_id = params_in.get("apiKeyId", params_in.get("api_key_id"))
        if cursor:
            params["cursor"] = str(cursor)
        if limit is not None:
            params["limit"] = str(limit)
        if status:
            params["status"] = str(status)
        if api_key_id:
            params["apiKeyId"] = str(api_key_id)
        qs = urlencode(params)
        return self._http.request(
            method="GET",
            path=f"/v1/payments{'?' + qs if qs else ''}",
        )

    def cancel(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/payments/{quote(id, safe='')}/cancel",
            idempotent=False,
        )

    def get_bitcoin_pay_to_many(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/payments/{quote(id, safe='')}/bitcoin/pay-to-many",
        )

    def verify_bitcoin_psbt(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        body = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        return self._http.request(
            method="POST",
            path=f"/v1/payments/{quote(id, safe='')}/bitcoin/verify-psbt",
            body=body,
            idempotent=False,
        )

    def get_lightning(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/payments/{quote(id, safe='')}/lightning",
        )
