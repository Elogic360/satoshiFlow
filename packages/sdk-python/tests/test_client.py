"""Client construction, key validation, and environment URL inference."""

from __future__ import annotations

import pytest

from satoshiflow import (
    LIVE_BASE_URL,
    SANDBOX_BASE_URL,
    SatoshiFlowClient,
    ValidationError,
)


def test_constructs_sandbox_client_from_sf_test_key() -> None:
    client = SatoshiFlowClient(api_key="sf_test_example")
    assert client.get_base_url() == SANDBOX_BASE_URL


def test_constructs_live_client_from_sf_live_key() -> None:
    client = SatoshiFlowClient(api_key="sf_live_example")
    assert client.get_base_url() == LIVE_BASE_URL


def test_rejects_mismatched_live_key_on_sandbox_environment() -> None:
    with pytest.raises(ValidationError, match="Sandbox environment requires"):
        SatoshiFlowClient(api_key="sf_live_example", environment="sandbox")


def test_rejects_mismatched_test_key_on_live_environment() -> None:
    with pytest.raises(ValidationError, match="Live environment requires"):
        SatoshiFlowClient(api_key="sf_test_example", environment="live")


def test_rejects_keys_without_sf_prefix() -> None:
    with pytest.raises(ValidationError, match="sf_test_"):
        SatoshiFlowClient(
            api_key="sk_bad",
            base_url="http://localhost:3000",
            allow_mismatched_key=True,
        )


def test_rejects_live_key_targeting_sandbox_url() -> None:
    with pytest.raises(ValidationError, match="sandbox"):
        SatoshiFlowClient(
            api_key="sf_live_example",
            base_url=SANDBOX_BASE_URL,
            environment="live",
        )


def test_rejects_test_key_targeting_live_url() -> None:
    with pytest.raises(ValidationError, match="live base URL"):
        SatoshiFlowClient(
            api_key="sf_test_example",
            base_url=LIVE_BASE_URL,
            environment="sandbox",
        )


def test_allow_mismatched_key_skips_pairing() -> None:
    client = SatoshiFlowClient(
        api_key="sf_live_example",
        environment="sandbox",
        allow_mismatched_key=True,
    )
    assert client.get_base_url() == SANDBOX_BASE_URL


def test_custom_environment_allows_explicit_base_url() -> None:
    client = SatoshiFlowClient(
        api_key="sf_test_example",
        base_url="https://example.internal",
        environment="custom",
    )
    assert client.get_base_url() == "https://example.internal"


def test_explicit_base_url_infers_custom_and_skips_pairing() -> None:
    client = SatoshiFlowClient(
        api_key="sf_test_example",
        base_url="https://payments.example.com",
    )
    assert client.get_base_url() == "https://payments.example.com"


@pytest.mark.parametrize(
    "base_url",
    [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://api.test",
    ],
)
def test_local_urls_skip_pairing(base_url: str) -> None:
    client = SatoshiFlowClient(
        api_key="sf_live_example",
        base_url=base_url,
        environment="sandbox",
    )
    assert client.get_base_url() == base_url.rstrip("/")


def test_custom_environment_requires_base_url_for_unknown_prefix() -> None:
    with pytest.raises(ValidationError, match="sf_test_"):
        SatoshiFlowClient(api_key="not_a_key")


def test_strips_trailing_slash_from_base_url() -> None:
    client = SatoshiFlowClient(
        api_key="sf_test_example",
        base_url="http://localhost:3000/",
    )
    assert client.get_base_url() == "http://localhost:3000"


def test_namespaces_are_attached() -> None:
    client = SatoshiFlowClient(api_key="sf_test_example")
    assert client.payments is not None
    assert client.checkout is not None
    assert client.webhooks is not None
    assert client.fee_obligations is not None
    assert client.ledger is not None
    assert client.reconciliation is not None
