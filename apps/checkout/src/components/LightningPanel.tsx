import { QRCodeSVG } from 'qrcode.react';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { useState } from 'react';
import { copyToClipboard, formatSats } from '../lib/format.js';

export interface LightningPanelProps {
  checkout: PublicCheckoutView;
}

function isPeriodicFee(checkout: PublicCheckoutView): boolean {
  const ln = checkout.lightning;
  return (
    ln?.mode === 'MERCHANT_PAID_PERIODIC' ||
    checkout.lightning_fee_strategy === 'MERCHANT_PAID_PERIODIC'
  );
}

function isDualInvoice(checkout: PublicCheckoutView): boolean {
  if (isPeriodicFee(checkout)) {
    return false;
  }
  const ln = checkout.lightning;
  if (!ln) {
    return (
      checkout.lightning_fee_strategy === 'CUSTOMER_DUAL_INVOICE' ||
      checkout.lightning_fee_strategy === 'TWO_STEP_CUSTOMER'
    );
  }
  return (
    ln.mode === 'CUSTOMER_DUAL_INVOICE' ||
    ln.independent_invoices === 2 ||
    checkout.lightning_fee_strategy === 'CUSTOMER_DUAL_INVOICE' ||
    checkout.lightning_fee_strategy === 'TWO_STEP_CUSTOMER'
  );
}

function invoiceStatusTone(status: string | null | undefined): string {
  if (!status) return 'pending';
  if (['SETTLED', 'PAID'].includes(status)) return 'paid';
  if (['EXPIRED', 'FAILED'].includes(status)) return 'failed';
  return 'pending';
}

export function LightningPanel({ checkout }: LightningPanelProps) {
  const ln = checkout.lightning;
  const dual = isDualInvoice(checkout);
  const periodic = isPeriodicFee(checkout);

  if (!ln) {
    return (
      <p className="panel-empty" data-testid="lightning-panel">
        Lightning instructions are not available for this checkout.
      </p>
    );
  }

  return (
    <div className="lightning-panel" data-testid="lightning-panel">
      <p className="panel-lead">
        Lightning uses <strong>independent BOLT11 invoices</strong>. SatoshiFlow never claims a single
        invoice splits between merchant and platform.
      </p>

      {dual ? (
        <>
          <InvoiceStep
            step={1}
            title="Merchant invoice"
            amountSats={ln.merchant_amount_sats ?? checkout.amounts.merchant_sats}
            bolt11={ln.merchant_invoice}
            statusTone={invoiceStatusTone(ln.status)}
            hint="Pay this invoice first — funds go directly to the merchant."
          />
          <InvoiceStep
            step={2}
            title="SatoshiFlow fee invoice (separate payment)"
            amountSats={ln.fee_amount_sats ?? checkout.amounts.fee_sats}
            bolt11={ln.fee_invoice}
            statusTone={invoiceStatusTone(checkout.fee_payment_status)}
            hint="Second independent payment — required when using dual-invoice checkout."
          />
        </>
      ) : null}

      {periodic && !dual ? (
        <div className="ln-periodic" data-testid="lightning-periodic">
          <InvoiceStep
            step={1}
            title="Merchant invoice (one tap)"
            amountSats={ln.merchant_amount_sats ?? checkout.amounts.merchant_sats}
            bolt11={ln.merchant_invoice}
            statusTone={invoiceStatusTone(ln.status)}
            hint="Pay the merchant invoice in a single wallet action. Platform fees are settled via merchant obligation (MERCHANT_PAID_PERIODIC) — not a second customer invoice."
          />
          <aside className="ln-periodic__note">
            <strong>Platform fee:</strong> billed to the merchant on a periodic schedule. You only
            send {formatSats(checkout.amounts.merchant_sats)} sats on Lightning for this checkout.
          </aside>
        </div>
      ) : null}

      {!dual && !periodic ? (
        <InvoiceStep
          step={1}
          title="Payment invoice"
          amountSats={ln.merchant_amount_sats ?? checkout.amounts.total_sats}
          bolt11={ln.merchant_invoice}
          statusTone={invoiceStatusTone(ln.status)}
          hint="Scan or copy the BOLT11 below."
        />
      ) : null}
    </div>
  );
}

interface InvoiceStepProps {
  step: number;
  title: string;
  amountSats: string;
  bolt11: string | null;
  statusTone: string;
  hint: string;
}

function InvoiceStep(props: InvoiceStepProps) {
  const [copied, setCopied] = useState(false);
  const bolt = props.bolt11 ?? '';

  const onCopy = async () => {
    if (!bolt) return;
    await copyToClipboard(bolt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  };

  return (
    <section className="ln-step" data-testid={`ln-step-${props.step}`}>
      <header className="ln-step__header">
        <span className="ln-step__badge">Step {props.step}</span>
        <h3 className="ln-step__title">{props.title}</h3>
        <span className={`ln-step__status ln-step__status--${props.statusTone}`}>
          {props.statusTone}
        </span>
      </header>
      <p className="ln-step__hint">{props.hint}</p>
      <p className="ln-step__amount font-mono">{formatSats(props.amountSats)} sats</p>
      {bolt ? (
        <>
          <div className="qr-wrap">
            <QRCodeSVG value={bolt} size={176} bgColor="#ffffff" fgColor="#0f172a" level="M" />
          </div>
          <div className="copy-field">
            <input className="copy-field__input font-mono" readOnly value={bolt} aria-label="BOLT11" />
            <button type="button" className="btn btn--secondary" onClick={() => void onCopy()}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </>
      ) : (
        <p className="panel-empty">Invoice not issued yet.</p>
      )}
    </section>
  );
}