"""Ledger resource."""

from __future__ import annotations

from typing import Any, Mapping
from urllib.parse import urlencode

from satoshiflow.http import HttpClient


class LedgerResource:
    def __init__(self, http: HttpClient) -> None:
        self._http = http

    def list_entries(
        self,
        options: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        params_in = {**(dict(options) if options else {}), **kwargs}
        params: dict[str, str] = {}
        cursor = params_in.get("cursor")
        limit = params_in.get("limit")
        api_key_id = params_in.get("apiKeyId", params_in.get("api_key_id"))
        if cursor:
            params["cursor"] = str(cursor)
        if limit is not None:
            params["limit"] = str(limit)
        if api_key_id:
            params["apiKeyId"] = str(api_key_id)
        qs = urlencode(params)
        return self._http.request(
            method="GET",
            path=f"/v1/ledger/entries{'?' + qs if qs else ''}",
        )
