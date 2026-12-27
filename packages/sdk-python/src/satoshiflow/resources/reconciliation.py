"""Reconciliation resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping


class ReconciliationResource:
    def __init__(self, http: HttpClient) -> None:
        self._http = http

    def create_run(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        body = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        return self._http.request(
            method="POST",
            path="/v1/reconciliation/runs",
            body=body,
            idempotent=False,
        )

    def get_run(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/reconciliation/runs/{quote(id, safe='')}",
        )

    def by_api_key(self) -> Any:
        return self._http.request(
            method="GET",
            path="/v1/reconciliation/by-api-key",
        )
