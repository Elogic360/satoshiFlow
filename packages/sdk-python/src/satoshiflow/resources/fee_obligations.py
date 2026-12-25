"""Fee obligation resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import quote

from satoshiflow.http import HttpClient
from satoshiflow.types import camelize_mapping


class FeeObligationsResource:
    def __init__(self, http: HttpClient) -> None:
        self._http = http

    def list(self) -> Any:
        return self._http.request(method="GET", path="/v1/fee-obligations")

    def create_settle_invoice(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        body = camelize_mapping({**(dict(input) if input else {}), **kwargs})
        return self._http.request(
            method="POST",
            path=f"/v1/fee-obligations/{quote(id, safe='')}/settle-invoice",
            body=body,
            idempotent=False,
        )
