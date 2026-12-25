"""Webhook endpoint management and signature helpers."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping
from satoshiflow.webhooks import construct_event, verify_webhook_signature


class WebhooksResource:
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
            path="/v1/webhooks",
            body=body,
            idempotent=False,
        )

    def list(self) -> Any:
        return self._http.request(method="GET", path="/v1/webhooks")

    def delete(self, id: str) -> None:
        self._http.request(
            method="DELETE",
            path=f"/v1/webhooks/{quote(id, safe='')}",
            idempotent=False,
        )

    def list_deliveries(self) -> Any:
        return self._http.request(method="GET", path="/v1/webhooks/deliveries")

    def replay_delivery(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/webhooks/deliveries/{quote(id, safe='')}/replay",
            idempotent=False,
        )

    def verify_signature(
        self,
        secret: str,
        raw_body: str,
        signature_header: str,
        options: dict[str, Any] | None = None,
    ) -> bool:
        return verify_webhook_signature(secret, raw_body, signature_header, options)

    def construct_event(
        self,
        raw_body: str,
        signature_header: str,
        secret: str,
        options: dict[str, Any] | None = None,
    ) -> Any:
        return construct_event(raw_body, signature_header, secret, options)
