"""Micro-credit (L402 prepaid metering) resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping
from satoshiflow.webhooks import generate_idempotency_key


class MicrocreditsResource:
    def __init__(self, http: HttpClient) -> None:
        self._http = http

    def create_account(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        body = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        return self._http.request(
            method="POST",
            path="/v1/microcredits/accounts",
            body=body,
            idempotent=False,
        )

    def get_account(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/microcredits/accounts/{quote(id, safe='')}",
        )

    def create_topup(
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
            path=f"/v1/microcredits/accounts/{quote(id, safe='')}/topup",
            body=body,
            headers={"Idempotency-Key": str(key)},
            idempotent=True,
        )

    def debit(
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
            path=f"/v1/microcredits/accounts/{quote(id, safe='')}/debit",
            body=body,
            headers={"Idempotency-Key": str(key)},
            idempotent=True,
        )
