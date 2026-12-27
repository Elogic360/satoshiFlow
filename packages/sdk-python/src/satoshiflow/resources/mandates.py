"""NWC spending mandate resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping


class MandatesResource:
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
            path="/v1/mandates",
            body=body,
            idempotent=False,
        )

    def list(self) -> Any:
        return self._http.request(method="GET", path="/v1/mandates")

    def get(self, id: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/mandates/{quote(id, safe='')}",
        )

    def revoke(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/mandates/{quote(id, safe='')}/revoke",
            idempotent=False,
        )

    def pause(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/mandates/{quote(id, safe='')}/pause",
            idempotent=False,
        )

    def resume(self, id: str) -> Any:
        return self._http.request(
            method="POST",
            path=f"/v1/mandates/{quote(id, safe='')}/resume",
            idempotent=False,
        )