"""
satoshiflow — public HTTP client for the SatoshiFlow `/v1` API.

Boundary: pure HTTP client. MUST NOT import database, apps/api, blockchain RPC,
or other SatoshiFlow internal packages.
"""

from satoshiflow.__version__ import __version__
from satoshiflow.client import SatoshiFlowClient
from satoshiflow.errors import (
    AuthError,
    ConflictError,
    NetworkError,
    NotFoundError,
    PaymentRequiredError,
    RateLimitError,
    SatoshiFlowApiError,
    SatoshiFlowAuthError,
    SatoshiFlowConflictError,
    SatoshiFlowNetworkError,
    SatoshiFlowNotFoundError,
    SatoshiFlowPaymentRequiredError,
    SatoshiFlowRateLimitError,
    SatoshiFlowValidationError,
    SatoshiFlowWebhookSignatureError,
    ValidationError,
    WebhookSignatureError,
)
from satoshiflow.resources.checkout import CheckoutEventsSubscription, CheckoutResource
from satoshiflow.resources.fee_obligations import FeeObligationsResource
from satoshiflow.resources.ledger import LedgerResource
from satoshiflow.resources.microcredits import MicrocreditsResource
from satoshiflow.resources.payments import PaymentsResource
from satoshiflow.resources.reconciliation import ReconciliationResource
from satoshiflow.resources.webhooks import WebhooksResource
from satoshiflow.types import (
    LIVE_BASE_URL,
    SANDBOX_BASE_URL,
    WEBHOOK_EVENT_TYPES,
    BitcoinPayToManyResponse,
    CancelPaymentResult,
    CheckoutStreamEvent,
    CreatePaymentInput,
    CreateReconciliationRunInput,
    CreateWebhookEndpointInput,
    FeeDetails,
    FeeObligation,
    LedgerEntry,
    LightningPaymentDetails,
    ListLedgerEntriesResult,
    ListPaymentsResult,
    PaymentResponse,
    PublicCheckoutView,
    ApiKeyPublic,
    ReconciliationByApiKeyBusiness,
    ReconciliationByApiKeyResponse,
    ReconciliationRun,
    SatoshiFlowEnvironment,
    SettleFeeObligationInput,
    SettleFeeObligationResult,
    VerifyPsbtInput,
    VerifyPsbtResponse,
    WebhookDelivery,
    WebhookDeliveryReplayResult,
    WebhookEndpoint,
    WebhookEnvelope,
)
from satoshiflow.webhooks import (
    DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS,
    construct_event,
    generate_idempotency_key,
    sign_webhook_payload,
    verify_webhook_signature,
    verify_webhook_signature_detailed,
)

# JS-style aliases
generateIdempotencyKey = generate_idempotency_key
signWebhookPayload = sign_webhook_payload
verifyWebhookSignature = verify_webhook_signature
constructEvent = construct_event

__all__ = [
    "__version__",
    "AuthError",
    "BitcoinPayToManyResponse",
    "CancelPaymentResult",
    "CheckoutEventsSubscription",
    "CheckoutResource",
    "CheckoutStreamEvent",
    "ConflictError",
    "construct_event",
    "constructEvent",
    "CreatePaymentInput",
    "CreateReconciliationRunInput",
    "CreateWebhookEndpointInput",
    "DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS",
    "FeeDetails",
    "FeeObligation",
    "FeeObligationsResource",
    "generate_idempotency_key",
    "generateIdempotencyKey",
    "LedgerEntry",
    "LedgerResource",
    "LightningPaymentDetails",
    "ListLedgerEntriesResult",
    "ListPaymentsResult",
    "LIVE_BASE_URL",
    "MicrocreditsResource",
    "NetworkError",
    "NotFoundError",
    "PaymentRequiredError",
    "PaymentResponse",
    "PaymentsResource",
    "PublicCheckoutView",
    "RateLimitError",
    "ReconciliationResource",
    "ReconciliationRun",
    "SANDBOX_BASE_URL",
    "SatoshiFlowApiError",
    "SatoshiFlowAuthError",
    "SatoshiFlowClient",
    "SatoshiFlowConflictError",
    "SatoshiFlowEnvironment",
    "SatoshiFlowNetworkError",
    "SatoshiFlowNotFoundError",
    "SatoshiFlowPaymentRequiredError",
    "SatoshiFlowRateLimitError",
    "SatoshiFlowValidationError",
    "SatoshiFlowWebhookSignatureError",
    "SettleFeeObligationInput",
    "SettleFeeObligationResult",
    "sign_webhook_payload",
    "signWebhookPayload",
    "ValidationError",
    "verify_webhook_signature",
    "verify_webhook_signature_detailed",
    "verifyWebhookSignature",
    "VerifyPsbtInput",
    "VerifyPsbtResponse",
    "WEBHOOK_EVENT_TYPES",
    "WebhookDelivery",
    "WebhookDeliveryReplayResult",
    "WebhookEndpoint",
    "WebhookEnvelope",
    "WebhookSignatureError",
    "WebhooksResource",
]
