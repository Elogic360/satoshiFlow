"""Public Python SDK client — consumes ONLY the public REST API."""

from __future__ import annotations

from typing import Any, Mapping

from satoshiflow.errors import ValidationError
from satoshiflow.http import HttpClient, SleepFn, UrlOpen
from satoshiflow.resources.checkout import CheckoutResource
from satoshiflow.resources.fee_obligations import FeeObligationsResource
from satoshiflow.resources.ledger import LedgerResource
from satoshiflow.resources.microcredits import MicrocreditsResource
from satoshiflow.resources.payments import PaymentsResource
from satoshiflow.resources.installment_plans import InstallmentPlansResource
from satoshiflow.resources.mandates import MandatesResource
from satoshiflow.resources.plans import PlansResource
from satoshiflow.resources.reconciliation import ReconciliationResource
from satoshiflow.resources.subscriptions import SubscriptionsResource
from satoshiflow.resources.webhooks import WebhooksResource
from satoshiflow.types import LIVE_BASE_URL, SANDBOX_BASE_URL, SatoshiFlowEnvironment
from satoshiflow.webhooks import construct_event, verify_webhook_signature


class SatoshiFlowClient:
    """Public HTTP client for the SatoshiFlow `/v1` API.

    Must not import packages/database, apps/api, or blockchain internals.
    """

    def __init__(
        self,
        api_key: str,
        *,
        base_url: str | None = None,
        environment: SatoshiFlowEnvironment | None = None,
        max_retries: int = 3,
        initial_backoff_ms: int = 200,
        max_backoff_ms: int = 5000,
        allow_mismatched_key: bool = False,
        sleep: SleepFn | None = None,
        urlopen: UrlOpen | None = None,
        timeout: float = 30.0,
    ) -> None:
        if not api_key:
            raise ValidationError(
                "apiKey must start with sf_test_ (sandbox) or sf_live_ (live)",
                status=400,
                code="INVALID_ARGUMENT",
            )

        resolved_environment = _resolve_environment(api_key, environment, base_url)
        resolved_base_url = _resolve_base_url(base_url, resolved_environment)
        _validate_api_key_environment(
            api_key,
            resolved_environment,
            resolved_base_url,
            allow_mismatched_key is True,
        )

        self.base_url = resolved_base_url
        self.http = HttpClient(
            base_url=resolved_base_url,
            api_key=api_key,
            max_retries=max_retries,
            initial_backoff_ms=initial_backoff_ms,
            max_backoff_ms=max_backoff_ms,
            sleep=sleep,
            urlopen=urlopen,
            timeout=timeout,
        )
        self.payments = PaymentsResource(self.http)
        self.checkout = CheckoutResource(self.http, resolved_base_url, urlopen=urlopen)
        self.webhooks = WebhooksResource(self.http)
        self.fee_obligations = FeeObligationsResource(self.http)
        self.microcredits = MicrocreditsResource(self.http)
        self.ledger = LedgerResource(self.http)
        self.reconciliation = ReconciliationResource(self.http)
        self.plans = PlansResource(self.http)
        self.mandates = MandatesResource(self.http)
        self.subscriptions = SubscriptionsResource(self.http)
        self.installment_plans = InstallmentPlansResource(self.http)

    def get_base_url(self) -> str:
        return self.base_url

    def create_payment(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.payments.create(input, **kwargs)

    def get_payment(self, id: str) -> Any:
        return self.payments.get(id)

    def list_payments(
        self,
        options: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.payments.list(options, **kwargs)

    def cancel_payment(self, id: str) -> Any:
        return self.payments.cancel(id)

    def get_bitcoin_pay_to_many(self, id: str) -> Any:
        return self.payments.get_bitcoin_pay_to_many(id)

    def verify_bitcoin_psbt(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.payments.verify_bitcoin_psbt(id, input, **kwargs)

    def get_lightning(self, id: str) -> Any:
        return self.payments.get_lightning(id)

    def get_checkout(self, token: str) -> Any:
        return self.checkout.get(token)

    def create_webhook(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.webhooks.create(input, **kwargs)

    def list_webhooks(self) -> Any:
        return self.webhooks.list()

    def delete_webhook(self, id: str) -> None:
        return self.webhooks.delete(id)

    def replay_webhook_delivery(self, id: str) -> Any:
        return self.webhooks.replay_delivery(id)

    def list_fee_obligations(self) -> Any:
        return self.fee_obligations.list()

    def create_fee_settle_invoice(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.fee_obligations.create_settle_invoice(id, input, **kwargs)

    def create_micro_credit_account(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.microcredits.create_account(input, **kwargs)

    def get_micro_credit_account(self, id: str) -> Any:
        return self.microcredits.get_account(id)

    def create_micro_credit_topup(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.microcredits.create_topup(id, input, **kwargs)

    def debit_micro_credit(
        self,
        id: str,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.microcredits.debit(id, input, **kwargs)

    def list_webhook_deliveries(self) -> Any:
        return self.webhooks.list_deliveries()

    def list_ledger_entries(
        self,
        options: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.ledger.list_entries(options, **kwargs)

    def create_reconciliation_run(
        self,
        input: Mapping[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        return self.reconciliation.create_run(input, **kwargs)

    def get_reconciliation_run(self, id: str) -> Any:
        return self.reconciliation.get_run(id)

    @staticmethod
    def verify_webhook_signature(
        secret: str,
        raw_body: str,
        signature_header: str,
        options: dict[str, Any] | None = None,
    ) -> bool:
        """Verify X-SatoshiFlow-Signature: t=<unix>,v1=<hex>."""
        return verify_webhook_signature(secret, raw_body, signature_header, options)

    @staticmethod
    def construct_event(
        raw_body: str,
        signature_header: str,
        secret: str,
        options: dict[str, Any] | None = None,
    ) -> Any:
        return construct_event(raw_body, signature_header, secret, options)


def _resolve_environment(
    api_key: str,
    environment: SatoshiFlowEnvironment | None,
    base_url: str | None,
) -> SatoshiFlowEnvironment:
    if environment:
        return environment
    if api_key.startswith("sf_live_"):
        return "custom" if base_url else "live"
    if api_key.startswith("sf_test_"):
        return "custom" if base_url else "sandbox"
    return "custom"


def _resolve_base_url(
    base_url: str | None,
    environment: SatoshiFlowEnvironment,
) -> str:
    if base_url:
        return base_url.rstrip("/")
    if environment == "live":
        return LIVE_BASE_URL
    if environment == "sandbox":
        return SANDBOX_BASE_URL
    raise ValidationError(
        "baseUrl is required when environment is custom or the API key prefix is not sf_test_/sf_live_",
        status=400,
        code="INVALID_ARGUMENT",
    )


def _validate_api_key_environment(
    api_key: str,
    environment: SatoshiFlowEnvironment,
    base_url: str,
    allow_mismatched: bool,
) -> None:
    if not api_key.startswith("sf_test_") and not api_key.startswith("sf_live_"):
        raise ValidationError(
            "apiKey must start with sf_test_ (sandbox) or sf_live_ (live)",
            status=400,
            code="INVALID_ARGUMENT",
        )

    if allow_mismatched or environment == "custom":
        return

    is_live_key = api_key.startswith("sf_live_")
    is_test_key = api_key.startswith("sf_test_")
    looks_local = (
        "localhost" in base_url
        or "127.0.0.1" in base_url
        or base_url.startswith("http://api.test")
    )

    if looks_local:
        return

    if environment == "live" and not is_live_key:
        raise ValidationError(
            "Live environment requires an sf_live_ API key",
            status=400,
            code="INVALID_ARGUMENT",
        )
    if environment == "sandbox" and not is_test_key:
        raise ValidationError(
            "Sandbox environment requires an sf_test_ API key",
            status=400,
            code="INVALID_ARGUMENT",
        )
    if is_live_key and "sandbox" in base_url:
        raise ValidationError(
            "sf_live_ keys must not target a sandbox base URL",
            status=400,
            code="INVALID_ARGUMENT",
        )
    if is_test_key and base_url == LIVE_BASE_URL:
        raise ValidationError(
            "sf_test_ keys must not target the live base URL",
            status=400,
            code="INVALID_ARGUMENT",
        )
