#!/usr/bin/env bash
# Open channels: customer → merchant and customer → satoshiflow (inbound liquidity for payees).
set -euo pipefail
# shellcheck source=_common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

MERCHANT_SATS="${REGTEST_CHANNEL_MERCHANT_SATS:-5000000}"
FEE_SATS="${REGTEST_CHANNEL_SATOSHIFLOW_SATS:-1000000}"

pubkey_of() {
  lncli "$1" getinfo | sed -n 's/.*"identity_pubkey": "\([^"]*\)".*/\1/p' | head -1
}

connect_peers() {
  local from="$1"
  local to="$2"
  local pk host
  pk="$(pubkey_of "${to}")"
  host="lnd-${to}"
  echo "Connecting lnd-${from} → ${pk}@${host}:9735"
  lncli "${from}" connect "${pk}@${host}:9735" >/dev/null 2>&1 || true
}

open_channel() {
  local from="$1"
  local to="$2"
  local sats="$3"
  local pk
  pk="$(pubkey_of "${to}")"
  echo "Opening channel lnd-${from} → lnd-${to} (${sats} sats local)"
  lncli "${from}" openchannel \
    --node_key="${pk}" \
    --local_amt="${sats}" \
    --push_amt=0 >/dev/null
}

wait_for_lnd customer 30
wait_for_lnd merchant 30
wait_for_lnd satoshiflow 30

connect_peers customer merchant
connect_peers customer satoshiflow

# Skip if channels already exist
EXISTING="$(lncli customer listchannels 2>/dev/null || true)"
if echo "${EXISTING}" | grep -q '"active": true'; then
  echo "Active channels already present; skipping open."
else
  open_channel customer merchant "${MERCHANT_SATS}"
  open_channel customer satoshiflow "${FEE_SATS}"
  MINER_ADDR="$(btc_cli -rpcwallet=miner getnewaddress 2>/dev/null || {
    ensure_wallet miner
    btc_cli -rpcwallet=miner getnewaddress
  })"
  echo "Mining 6 blocks to confirm channels..."
  btc_cli generatetoaddress 6 "${MINER_ADDR}" >/dev/null
fi

echo "== customer channels =="
lncli customer listchannels
echo "== merchant channel balance (expect remote/inbound) =="
lncli merchant channelbalance
echo "== satoshiflow channel balance (expect remote/inbound) =="
lncli satoshiflow channelbalance
