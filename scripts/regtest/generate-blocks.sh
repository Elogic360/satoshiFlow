#!/usr/bin/env bash
# Mine N regtest blocks to a funded mining wallet.
# Usage: generate-blocks.sh [count]
set -euo pipefail
# shellcheck source=_common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

COUNT="${1:-1}"
ensure_wallet miner
ADDR="$(btc_cli -rpcwallet=miner getnewaddress)"
echo "Mining ${COUNT} block(s) to ${ADDR}..."
btc_cli generatetoaddress "${COUNT}" "${ADDR}"
btc_cli getblockcount
