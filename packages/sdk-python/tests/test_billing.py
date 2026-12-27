"""Phase 11 billing resources."""

from __future__ import annotations

from urllib.parse import urlparse

from satoshiflow import SatoshiFlowClient
from tests.conftest import FakeResponse, UrlOpenMock


def test_billing_namespaces_hit_public_paths():
    def handler(req):
        path = urlparse(req.full_url).path
        method = req.get_method()
        if path == "/v1/plans" and method == "POST":
            return FakeResponse(
                201,
                {
                    "id": "plan_1",
                    "name": "Club",
                    "description": None,
                    "kind": "RECURRING",
                    "interval": "MONTHLY",
                    "amount_minor": "999",
                    "currency": "USD",
                    "default_fx_policy": "FIAT_PEGGED_DYNAMIC",
                    "grace_period_days": 7,
                    "active": True,
                    "metadata": None,
                    "created_at": "2026-12-25T00:00:00.000Z",
                    "updated_at": "2026-12-25T00:00:00.000Z",
                },
            )
        if path == "/v1/mandates" and method == "GET":
            return FakeResponse(
                200,
                {
                    "data": [
                        {
                            "id": "mdt_1",
                            "customer_ref": "cust",
                            "nwc_pubkey_hint": "aa",
                            "max_amount_msat": "1000000",
                            "period": "MONTHLY",
                            "spent_msat_in_period": "0",
                            "status": "ACTIVE",
                            "expires_at": None,
                            "metadata": None,
                            "created_at": "2026-12-25T00:00:00.000Z",
                            "updated_at": "2026-12-25T00:00:00.000Z",
                        }
                    ]
                },
            )
        if path == "/v1/mandates" and method == "POST":
            return FakeResponse(
                201,
                {
                    "id": "mdt_1",
                    "customer_ref": "cust",
                    "nwc_pubkey_hint": "aa",
                    "max_amount_msat": "1000000",
                    "period": "MONTHLY",
                    "spent_msat_in_period": "0",
                    "status": "ACTIVE",
                    "expires_at": None,
                    "metadata": None,
                    "created_at": "2026-12-25T00:00:00.000Z",
                    "updated_at": "2026-12-25T00:00:00.000Z",
                },
            )
        if path == "/v1/subscriptions" and method == "POST":
            return FakeResponse(201, {"id": "sub_1", "plan_id": "plan_1", "status": "ACTIVE"})
        if path == "/v1/installment-plans" and method == "POST":
            return FakeResponse(201, {"id": "ilp_1", "status": "OPEN"})
        return FakeResponse(404, {"error": {"code": "NOT_FOUND", "message": "missing"}})

    mock = UrlOpenMock(handler)
    client = SatoshiFlowClient(
        "sf_test_x",
        base_url="http://api.test",
        allow_mismatched_key=True,
        urlopen=mock,
    )

    client.plans.create(
        {
            "name": "Club",
            "kind": "RECURRING",
            "interval": "MONTHLY",
            "amountMinor": "999",
            "currency": "USD",
        }
    )
    mandate = client.mandates.create(
        {
            "customerRef": "cust",
            "nwcUri": "nostr+walletconnect://demo",
            "maxAmountMsat": "1000000",
        }
    )
    assert "nwcUri" not in str(mandate)
    listed = client.mandates.list()
    assert listed["data"][0]["id"] == "mdt_1"
    client.subscriptions.create({"planId": "plan_1", "customerRef": "cust"})
    client.installment_plans.create(
        {"customerRef": "cust", "targetAmountMinor": "1000", "currency": "USD"}
    )

    assert any(c.full_url.endswith("/v1/plans") for c in mock.calls)
    assert any("/v1/installment-plans" in c.full_url for c in mock.calls)