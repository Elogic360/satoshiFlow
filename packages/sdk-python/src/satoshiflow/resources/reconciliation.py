"""Reconciliation resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote, urlencode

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

    def by_api_key(
        self,
        api_key_id: str | None = None,
        apiKeyId: str | None = None,
    ) -> Any:
        key_id = apiKeyId or api_key_id
        params: dict[str, str] = {}
        if key_id:
            params["apiKeyId"] = key_id
        qs = urlencode(params)
        return self._http.request(
            method="GET",
            path=f"/v1/reconciliation/by-api-key{'?' + qs if qs else ''}",
        )
