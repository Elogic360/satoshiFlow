"""Public types and constants mirroring @satoshiflow/sdk-js."""

from __future__ import annotations

from typing import Any, Literal, TypedDict

SatoshiFlowEnvironment = Literal["sandbox", "live", "custom"]

SANDBOX_BASE_URL = "https://sandbox.api.satoshiflow.dev"
LIVE_BASE_URL = "https://api.satoshiflow.dev"

PAYMENT_STATUSES: tuple[str, ...] = (
    "CREATED",
    "QUOTED",
    "PAYMENT_READY",
    "PAYMENT_DETECTED",
    "CONFIRMING",
    "PARTIALLY_PAID",
    "PAID",
    "ACCOUNTED",
    "UNDERPAID",
    "EXPIRED",
    "FAILED",
    "REPLACED",
)
PaymentStatus = str

FEE_MODES: tuple[str, ...] = ("CUSTOMER_PAYS", "MERCHANT_PAYS")
FeeMode = str

LIGHTNING_FEE_STRATEGIES: tuple[str, ...] = (
    "TWO_STEP_CUSTOMER",
    "CUSTOMER_DUAL_INVOICE",
    "MERCHANT_PAID_PERIODIC",
)
LightningFeeStrategy = str

PAYMENT_RAILS: tuple[str, ...] = ("ONCHAIN", "LIGHTNING", "AUTO")
PaymentRail = str

WEBHOOK_EVENT_TYPES: frozenset[str] = frozenset(
    {
        "payment.payment_ready",
        "payment.payment_detected",
        "payment.partially_paid",
        "payment.paid",
        "payment.accounted",
        "payment.expired",
        "payment.underpaid",
        "fee_obligation.created",
        "fee_obligation.paid",
        "mandate.created",
        "mandate.revoked",
        "mandate.budget_exceeded",
        "subscription.created",
        "subscription.renewed",
        "subscription.invoice_due",
        "subscription.past_due",
        "subscription.cancelled",
        "subscription.expired",
        "installment_plan.created",
        "installment_plan.payment_received",
        "installment_plan.overpaid",
        "installment_plan.completed",
        "installment_plan.expired",
        "installment_plan.cancelled",
    }
)
WebhookEventType = str


class CreatePaymentInput(TypedDict, total=False):
    amount: str
    amountSats: str
    currency: str
    storeId: str
    railPreference: str
    feeMode: str
    lightningFeeStrategy: str
    externalOrderId: str
    metadata: dict[str, Any]
    walletSupportsMultiOutput: bool
    idempotencyKey: str


class FeeDetails(TypedDict):
    fee_sats: str
    merchant_sats: str
    total_sats: str
    fee_bps: int
    fee_mode: str
    quote_id: str | None
    quote_expires_at: str | None
    plan_kind: str
    fee_below_dust: bool
    dust_threshold_sats: str | None


class PaymentMethods(TypedDict):
    onchain: dict[str, Any] | None
    lightning: dict[str, Any] | None


class PaymentResponse(TypedDict, total=False):
    id: str
    status: str
    rail: str
    fee_mode: str
    lightning_fee_strategy: str
    merchant_payment_status: str
    fee_payment_status: str
    settlement_status: str
    fee_details: FeeDetails
    payment_methods: PaymentMethods
    checkout_url: str | None
    expires_at: str | None
    created_at: str
    updated_at: str


class ListPaymentsResult(TypedDict):
    data: list[PaymentResponse]
    next_cursor: str | None


class CancelPaymentResult(TypedDict):
    id: str
    status: str
    previous_status: str


class BitcoinPayToManyResponse(TypedDict, total=False):
    payment_id: str
    plan_kind: str
    merchant_address: str | None
    merchant_sats: str
    fee_address: str | None
    fee_sats: str
    bip21_splits_outputs: bool
    uses_bip70: bool
    electrum_pay_to_many: dict[str, Any]
    sparrow_csv: str
    bitcoin_core_outputs: dict[str, Any]
    instructions: list[str]


class VerifyPsbtInput(TypedDict, total=False):
    psbt: str
    rawTxHex: str


class VerifyPsbtResponse(TypedDict):
    payment_id: str
    ok: bool
    status: str
    message: str
    txid: str | None
    merchant_vout: int | None
    fee_vout: int | None
    merchant_sats: str
    fee_sats: str


class LightningInvoiceParty(TypedDict):
    payment_request: str | None
    payment_hash: str | None
    node_pubkey: str | None
    amount_sats: str
    status: str


class LightningFeeParty(LightningInvoiceParty):
    obligation_id: str | None


class LightningPaymentDetails(TypedDict):
    payment_id: str
    status: str
    mode: str
    checkout_url: str | None
    independent_invoices: int
    customer_wallet_payments: int
    fake_single_payment_split: bool
    merchant: LightningInvoiceParty
    fee: LightningFeeParty


class PublicCheckoutView(TypedDict, total=False):
    id: str
    status: str
    rail: str
    orchestration: str
    fee_mode: str
    lightning_fee_strategy: str
    plan_kind: str
    fee_bps: int
    settlement_status: str
    expires_at: str | None
    return_url: str | None
    amounts: dict[str, Any]
    merchant_payment_status: str
    fee_payment_status: str
    selected_rail: str | None
    bitcoin: dict[str, Any] | None
    lightning: dict[str, Any] | None
    fee_obligation_id: str | None
    proofs: dict[str, Any]


class FeeObligation(TypedDict):
    id: str
    payment_intent_id: str | None
    amount_sats: str
    status: str
    reason: str
    due_at: str | None
    paid_at: str | None
    created_at: str


class WebhookDelivery(TypedDict):
    id: str
    webhook_endpoint_id: str
    event_type: str
    event_id: str
    status: str
    status_code: int | None
    attempts: int
    next_attempt_at: str | None
    last_error: str | None
    created_at: str


class CheckoutStreamEvent(TypedDict, total=False):
    event: str
    paymentId: str
    status: str
    at: str


class CreateWebhookEndpointInput(TypedDict, total=False):
    url: str
    eventTypes: list[str]
    isActive: bool


class WebhookEndpoint(TypedDict, total=False):
    id: str
    url: str
    eventTypes: list[str]
    isActive: bool
    secret: str
    createdAt: str
    updatedAt: str


class WebhookEnvelope(TypedDict):
    id: str
    type: str
    created_at: str
    data: dict[str, Any]


class WebhookDeliveryReplayResult(TypedDict):
    id: str
    status: str
    event_type: str
    attempts: int
    next_attempt_at: str | None


class SettleFeeObligationInput(TypedDict, total=False):
    memo: str
    expirySeconds: int


class SettleFeeObligationResult(TypedDict):
    fee_obligation_id: str
    amount_sats: str
    payment_request: str
    payment_hash: str
    fee_node_pubkey: str
    status: str


class LedgerLine(TypedDict):
    account_code: str
    direction: str
    amount_sats: str
    memo: str | None


class LedgerEntry(TypedDict):
    id: str
    journal_code: str
    payment_intent_id: str | None
    description: str | None
    created_at: str
    lines: list[LedgerLine]


class ListLedgerEntriesResult(TypedDict):
    data: list[LedgerEntry]
    next_cursor: str | None


class CreateReconciliationRunInput(TypedDict, total=False):
    merchantId: str
    paymentIds: list[str]


class ReconciliationDiscrepancy(TypedDict, total=False):
    id: str
    payment_intent_id: str | None
    kind: str
    expected: dict[str, Any]
    observed: dict[str, Any]
    status: str
    notes: str | None
    created_at: str


class ReconciliationByApiKeyBusiness(TypedDict):
    apiKeyId: str | None
    keyPrefix: str | None
    label: str | None
    businessName: str | None
    paymentCount: int
    settledMerchantMsat: str
    feeObligationMsat: str
    settledFeeMsat: str
    discrepancyMsat: str
    status: str


class ReconciliationByApiKeyResponse(TypedDict):
    businesses: list[ReconciliationByApiKeyBusiness]
    allBusinesses: ReconciliationByApiKeyBusiness


class ApiKeyPublic(TypedDict, total=False):
    id: str
    prefix: str
    label: str | None
    businessName: str | None
    scopes: list[str]


class ReconciliationRun(TypedDict):
    id: str
    merchant_id: str | None
    status: str
    started_at: str
    finished_at: str | None
    summary: dict[str, Any]
    discrepancies: list[ReconciliationDiscrepancy]


def snake_to_camel(name: str) -> str:
    if "_" not in name:
        return name
    parts = name.split("_")
    return parts[0] + "".join(part[:1].upper() + part[1:] for part in parts[1:] if part)


def camelize_mapping(data: dict[str, Any] | None) -> dict[str, Any]:
    """Convert snake_case keys to camelCase; leave existing camelCase keys intact."""
    if not data:
        return {}
    out: dict[str, Any] = {}
    for key, value in data.items():
        camel = snake_to_camel(str(key))
        if isinstance(value, dict):
            out[camel] = camelize_mapping(value)
        else:
            out[camel] = value
    return out
