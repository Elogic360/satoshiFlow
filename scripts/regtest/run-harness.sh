#!/usr/bin/env bash
# CI-friendly regtest harness entrypoint.
# Always validates compose config. When Docker daemon + images are available,
# optionally boots the stack (REGTEST_BOOT=1).
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE_FILE="${REGTEST_COMPOSE_FILE:-docker-compose.regtest.yml}"

echo "Validating ${COMPOSE_FILE}..."
docker compose -f "${ROOT_DIR}/${COMPOSE_FILE}" config >/dev/null
echo "Regtest compose config OK."

if [[ "${REGTEST_BOOT:-0}" != "1" ]]; then
  echo "Skipping live boot (set REGTEST_BOOT=1 to start the topology)."
  exit 0
fi

bash "${ROOT_DIR}/scripts/regtest/bootstrap.sh"
bash "${ROOT_DIR}/scripts/regtest/health.sh"
echo "Regtest harness passed."
