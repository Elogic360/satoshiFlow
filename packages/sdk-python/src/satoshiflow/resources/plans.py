"""Billing plan templates resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote, urlencode

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping


class PlansResource:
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
            path="/v1/plans",
            body=body,
            idempotent=False,
        )

    def get(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/plans/{quote(id, safe='')}",
        )

    def list(self, *, active_only: bool | None = None) -> Any:
        query = urlencode({"active": "true"}) if active_only else ""
        path = f"/v1/plans?{query}" if query else "/v1/plans"
        return self._http.request(method="GET", path=path)

    def update(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        body = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        return self._http.request(
            method="PATCH",
            path=f"/v1/plans/{quote(id, safe='')}",
            body=body,
            idempotent=False,
        )

    def delete(self, id: str) -> None:
        self._http.request(
            method="DELETE",
            path=f"/v1/plans/{quote(id, safe='')}",
            idempotent=False,
        )