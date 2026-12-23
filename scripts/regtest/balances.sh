#!/usr/bin/env bash
# Inspect on-chain and channel balances across the regtest topology.
set -euo pipefail
# shellcheck source=_common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

echo "== bitcoind wallets =="
for wallet in miner customer-onchain; do
  if btc_cli -rpcwallet="${wallet}" getwalletinfo >/dev/null 2>&1; then
    echo "-- ${wallet} --"
    btc_cli -rpcwallet="${wallet}" getbalances || btc_cli -rpcwallet="${wallet}" getbalance
  fi
done

for node in customer merchant satoshiflow; do
  echo "== lnd-${node} walletbalance =="
  lncli "${node}" walletbalance || true
  echo "== lnd-${node} channelbalance =="
  lncli "${node}" channelbalance || true
done
