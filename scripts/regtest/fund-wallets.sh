#!/usr/bin/env bash
# Fund LND on-chain wallets and a customer-onchain bitcoind wallet from mature coinbase.
set -euo pipefail
# shellcheck source=_common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

CUSTOMER_BTC="${REGTEST_FUND_CUSTOMER_BTC:-10}"
MERCHANT_BTC="${REGTEST_FUND_MERCHANT_BTC:-1}"
FEE_BTC="${REGTEST_FUND_SATOSHIFLOW_BTC:-1}"
ONCHAIN_BTC="${REGTEST_FUND_CUSTOMER_ONCHAIN_BTC:-5}"

wait_for_bitcoind 30
ensure_wallet miner
ensure_wallet customer-onchain

HEIGHT="$(btc_cli getblockcount)"
if [[ "${HEIGHT}" -lt 101 ]]; then
  NEED=$((101 - HEIGHT))
  echo "Maturing coinbase: mining ${NEED} blocks..."
  ADDR="$(btc_cli -rpcwallet=miner getnewaddress)"
  btc_cli generatetoaddress "${NEED}" "${ADDR}" >/dev/null
fi

fund_lnd() {
  local node="$1"
  local btc_amount="$2"
  local addr
  addr="$(lncli "${node}" newaddress p2wkh | sed -n 's/.*"address": "\([^"]*\)".*/\1/p' | head -1)"
  if [[ -z "${addr}" ]]; then
    echo "Failed to get address for lnd-${node}" >&2
    return 1
  fi
  echo "Funding lnd-${node} with ${btc_amount} BTC → ${addr}"
  btc_cli -rpcwallet=miner sendtoaddress "${addr}" "${btc_amount}" >/dev/null
}

fund_lnd customer "${CUSTOMER_BTC}"
fund_lnd merchant "${MERCHANT_BTC}"
fund_lnd satoshiflow "${FEE_BTC}"

ONCHAIN_ADDR="$(btc_cli -rpcwallet=customer-onchain getnewaddress)"
echo "Funding customer-onchain with ${ONCHAIN_BTC} BTC → ${ONCHAIN_ADDR}"
btc_cli -rpcwallet=miner sendtoaddress "${ONCHAIN_ADDR}" "${ONCHAIN_BTC}" >/dev/null

# Confirm funding txs
MINER_ADDR="$(btc_cli -rpcwallet=miner getnewaddress)"
btc_cli generatetoaddress 6 "${MINER_ADDR}" >/dev/null

echo "Funding complete."
bash "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/balances.sh"
