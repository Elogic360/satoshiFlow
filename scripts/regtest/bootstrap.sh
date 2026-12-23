#!/usr/bin/env bash
# Full bootstrap: start → mature coinbase → fund → open channels.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

bash "${SCRIPT_DIR}/start.sh"
bash "${SCRIPT_DIR}/fund-wallets.sh"
bash "${SCRIPT_DIR}/open-channels.sh"
echo "Regtest bootstrap complete."
