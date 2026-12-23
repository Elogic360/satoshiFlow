#!/usr/bin/env bash
# Shared helpers for headless regtest scripts. No Polar CLI — Docker Compose only.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE_FILE="${REGTEST_COMPOSE_FILE:-docker-compose.regtest.yml}"
COMPOSE=(docker compose -f "${ROOT_DIR}/${COMPOSE_FILE}")
DATA_DIR="${REGTEST_DATA_DIR:-${ROOT_DIR}/.regtest-data}"

BITCOIN_RPC_USER="${BITCOIN_RPC_USER:-satoshi}"
BITCOIN_RPC_PASSWORD="${BITCOIN_RPC_PASSWORD:-satoshi}"

export REGTEST_DATA_DIR="${DATA_DIR}"
export BITCOIN_RPC_USER BITCOIN_RPC_PASSWORD

btc_cli() {
  "${COMPOSE[@]}" exec -T bitcoind bitcoin-cli \
    -regtest \
    -rpcuser="${BITCOIN_RPC_USER}" \
    -rpcpassword="${BITCOIN_RPC_PASSWORD}" \
    -rpcport=18443 \
    "$@"
}

lncli() {
  local node="$1"
  shift
  local lnddir="/data/lnd-${node}"
  "${COMPOSE[@]}" exec -T "lnd-${node}" lncli \
    --network=regtest \
    --lnddir="${lnddir}" \
    "$@"
}

wait_for_bitcoind() {
  local attempts="${1:-60}"
  local i=0
  until btc_cli getblockchaininfo >/dev/null 2>&1; do
    i=$((i + 1))
    if [[ "${i}" -ge "${attempts}" ]]; then
      echo "bitcoind RPC not ready after ${attempts} attempts" >&2
      return 1
    fi
    sleep 2
  done
}

wait_for_lnd() {
  local node="$1"
  local attempts="${2:-60}"
  local i=0
  until lncli "${node}" getinfo >/dev/null 2>&1; do
    i=$((i + 1))
    if [[ "${i}" -ge "${attempts}" ]]; then
      echo "lnd-${node} not ready after ${attempts} attempts" >&2
      return 1
    fi
    sleep 2
  done
}

ensure_wallet() {
  local name="$1"
  if btc_cli -rpcwallet="${name}" getwalletinfo >/dev/null 2>&1; then
    return 0
  fi
  if btc_cli listwalletdir | grep -q "\"name\": \"${name}\""; then
    btc_cli loadwallet "${name}" >/dev/null
  else
    btc_cli createwallet "${name}" false false "" false false >/dev/null 2>&1 \
      || btc_cli createwallet "${name}" >/dev/null
  fi
}
