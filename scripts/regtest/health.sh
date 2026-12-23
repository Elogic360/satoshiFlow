#!/usr/bin/env bash
# Check bitcoind + LND node health via real RPC/REST (lncli/bitcoin-cli).
set -euo pipefail
# shellcheck source=_common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

echo "== bitcoind =="
btc_cli getblockchaininfo | sed -n '1,20p'

for node in customer merchant satoshiflow; do
  echo "== lnd-${node} =="
  lncli "${node}" getinfo | sed -n '1,30p'
done

echo "Health checks passed."
