#!/usr/bin/env bash
# Start the headless regtest topology (bitcoind + 3 LND nodes).
set -euo pipefail
# shellcheck source=_common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

mkdir -p "${DATA_DIR}"
echo "Starting regtest stack (compose file: ${COMPOSE_FILE})..."
"${COMPOSE[@]}" up -d
echo "Waiting for bitcoind..."
wait_for_bitcoind 90
echo "Waiting for LND nodes..."
wait_for_lnd customer 90
wait_for_lnd merchant 90
wait_for_lnd satoshiflow 90
echo "Regtest stack is up."
bash "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/health.sh"
