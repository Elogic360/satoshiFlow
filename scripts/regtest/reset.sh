#!/usr/bin/env bash
# Tear down the regtest stack and optionally wipe local data.
# Usage: reset.sh [--wipe]
set -euo pipefail
# shellcheck source=_common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

WIPE=false
if [[ "${1:-}" == "--wipe" ]]; then
  WIPE=true
fi

echo "Stopping regtest stack..."
"${COMPOSE[@]}" down --remove-orphans || true

if [[ "${WIPE}" == "true" ]]; then
  echo "Wiping ${DATA_DIR}..."
  rm -rf "${DATA_DIR}"
fi

echo "Regtest environment reset."
