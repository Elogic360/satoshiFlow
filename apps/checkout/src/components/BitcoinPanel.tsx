import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { QRCodeSVG } from 'qrcode.react';
import { useState, type FormEvent } from 'react';
import { verifyPsbtPublic } from '../api/publicClient.js';
import { copyToClipboard, formatSats } from '../lib/format.js';
import { extractPayToMany } from '../lib/payToMany.js';

export interface BitcoinPanelProps {
  checkout: PublicCheckoutView;
}

type ExportTab = 'electrum' | 'sparrow' | 'core';

export function BitcoinPanel({ checkout }: BitcoinPanelProps) {
  const btc = checkout.bitcoin;
  const [tab, setTab] = useState<ExportTab>('electrum');
  const [psbt, setPsbt] = useState('');
  type VerifyUiState =
    | { phase: 'idle' }
    | { phase: 'loading' }
    | { phase: 'done'; ok: boolean; result: string };
  const [verifyState, setVerifyState] = useState<VerifyUiState>({ phase: 'idle' });

  if (!btc) {
    return (
      <p className="panel-empty" data-testid="bitcoin-panel">
        On-chain payment data is not available for this checkout.
      </p>
    );
  }

  const exports = extractPayToMany(btc.pay_to_many);
  const multiOutput = btc.uses_multi_output && checkout.plan_kind === 'DUAL_OUTPUT';
  const periodic = checkout.plan_kind === 'MERCHANT_PAID_PERIODIC';

  const exportText =
    tab === 'electrum'
      ? (exports?.electrumPayToMany ?? '')
      : tab === 'sparrow'
        ? (exports?.sparrowCsv ?? '')
        : JSON.stringify(exports?.bitcoinCoreOutputs ?? {}, null, 2);

  const onCopyExport = () => {
    if (exportText) void copyToClipboard(exportText);
  };

  const onVerifyPsbt = async (event: FormEvent) => {
    event.preventDefault();
    if (!psbt.trim()) {
      return;
    }
    setVerifyState({ phase: 'loading' });
    try {
      const response = await verifyPsbtPublic(checkout.id, psbt.trim());
      setVerifyState({
        phase: 'done',
        ok: response.ok,
        result: response.message,
      });
    } catch (err) {
      setVerifyState({
        phase: 'done',
        ok: false,
        result: err instanceof Error ? err.message : 'Verification failed',
      });
    }
  };

  const unconfirmed = btc.confirmations === 0 && Boolean(btc.txid);
  const rbfNotice =
    btc.confirmations === 0 && btc.rbf
      ? 'Unconfirmed (0-conf) with RBF signaled — additional confirmations may be required.'
      : unconfirmed
        ? `Unconfirmed (${btc.confirmations}/${btc.required_confirmations}). Waiting for the next block.`
        : null;
  const confirming = checkout.status === 'CONFIRMING' || btc.status === 'CONFIRMING';

  return (
    <div className="bitcoin-panel" data-testid="bitcoin-panel">
      {multiOutput && exports ? (
        <section className="btc-section">
          <h3 className="btc-section__title">Pay-to-Many exports</h3>
          <p className="panel-lead">
            Send one transaction with <strong>two outputs</strong> (merchant + SatoshiFlow fee). Standard
            BIP21 QR codes cannot split outputs — use a multi-output wallet.
          </p>
          {exports.instructions.length > 0 ? (
            <ul className="btc-instructions">
              {exports.instructions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          <div className="tab-row">
            {(['electrum', 'sparrow', 'core'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`tab-btn ${tab === key ? 'tab-btn--active' : ''}`}
                onClick={() => setTab(key)}
              >
                {key === 'electrum' ? 'Electrum CSV' : key === 'sparrow' ? 'Sparrow CSV' : 'Bitcoin Core'}
              </button>
            ))}
          </div>
          <textarea
            className="export-area font-mono"
            readOnly
            rows={6}
            value={exportText}
            aria-label="Pay-to-many export"
          />
          <button type="button" className="btn btn--secondary" onClick={onCopyExport}>
            Copy export
          </button>
        </section>
      ) : (
        <section className="btc-fallback" data-testid="bitcoin-fallback">
          <h3 className="btc-section__title">Single-output payment</h3>
          <p className="panel-lead">
            {periodic
              ? 'Merchant receives a single on-chain output. Platform fees are collected via merchant obligation (MERCHANT_PAID_PERIODIC).'
              : 'Fee output is below dust threshold or multi-output is unavailable — pay the merchant address only.'}
          </p>
          {btc.fee_below_dust && btc.dust_threshold_sats ? (
            <p className="btc-dust">
              Fee output suppressed (dust guard). Threshold: {formatSats(btc.dust_threshold_sats)} sats.
            </p>
          ) : null}
          {btc.uri ? (
            <div className="qr-wrap">
              <QRCodeSVG value={btc.uri} size={176} bgColor="#ffffff" fgColor="#0f172a" level="M" />
            </div>
          ) : null}
          {btc.merchant_address ? (
            <div className="copy-field">
              <input
                className="copy-field__input font-mono"
                readOnly
                value={btc.merchant_address}
                aria-label="Merchant address"
              />
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void copyToClipboard(btc.merchant_address ?? '')}
              >
                Copy
              </button>
            </div>
          ) : null}
        </section>
      )}

      <section className="btc-section" data-testid="btc-confirmations">
        <h3 className="btc-section__title">Confirmation progress</h3>
        <p className="font-mono">
          {btc.confirmations}/{btc.required_confirmations} confirmations
          {confirming ? ' · CONFIRMING' : ''}
        </p>
        {rbfNotice ? <p className="btc-rbf">{rbfNotice}</p> : null}
        {btc.txid ? (
          <p className="btc-txid">
            Txid: <code className="font-mono">{btc.txid}</code>
          </p>
        ) : null}
      </section>

      <section className="btc-section">
        <h3 className="btc-section__title">Verify signed PSBT</h3>
        <p className="panel-lead">
          Paste a customer-signed PSBT (base64). SatoshiFlow verifies outputs and broadcasts via
          bitcoind — results come from the API, never simulated in the browser.
        </p>
        <form className="psbt-form" onSubmit={(e) => void onVerifyPsbt(e)}>
          <textarea
            className="psbt-input font-mono"
            rows={5}
            value={psbt}
            onChange={(e) => setPsbt(e.target.value)}
            placeholder="cHNi..."
            aria-label="PSBT base64"
          />
          <button
            type="submit"
            className="btn btn--primary"
            disabled={verifyState.phase === 'loading' || !psbt.trim()}
          >
            {verifyState.phase === 'loading' ? 'Verifying…' : 'Verify PSBT'}
          </button>
        </form>
        {verifyState.phase === 'done' ? (
          <p
            className={`psbt-result ${verifyState.ok ? 'psbt-result--ok' : 'psbt-result--err'}`}
            data-testid="psbt-result"
          >
            {verifyState.result}
          </p>
        ) : null}
      </section>
    </div>
  );
}