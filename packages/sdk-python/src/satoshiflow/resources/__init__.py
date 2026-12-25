"""Resource namespaces for the SatoshiFlow Python SDK."""

from satoshiflow.resources.checkout import CheckoutResource
from satoshiflow.resources.fee_obligations import FeeObligationsResource
from satoshiflow.resources.ledger import LedgerResource
from satoshiflow.resources.microcredits import MicrocreditsResource
from satoshiflow.resources.installment_plans import InstallmentPlansResource
from satoshiflow.resources.mandates import MandatesResource
from satoshiflow.resources.payments import PaymentsResource
from satoshiflow.resources.plans import PlansResource
from satoshiflow.resources.reconciliation import ReconciliationResource
from satoshiflow.resources.subscriptions import SubscriptionsResource
from satoshiflow.resources.webhooks import WebhooksResource

__all__ = [
    "CheckoutResource",
    "FeeObligationsResource",
    "InstallmentPlansResource",
    "LedgerResource",
    "MandatesResource",
    "MicrocreditsResource",
    "PaymentsResource",
    "PlansResource",
    "ReconciliationResource",
    "SubscriptionsResource",
    "WebhooksResource",
]
