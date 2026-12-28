#!/usr/bin/env bash
# Local pre-push verification — mirrors the fast CI gates (typecheck, lint, test).
# Escape hatch (documented only): SKIP_PRE_PUSH=1 skips all checks.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

if [[ "${SKIP_PRE_PUSH:-}" == "1" ]]; then
  echo "[pre-push] SKIP_PRE_PUSH=1 set — skipping local verification."
  echo "[pre-push] Use only when you intentionally bypass checks (e.g. WIP remote backup)."
  exit 0
fi

fail() {
  echo ""
  echo "[pre-push] FAILED: $1"
  echo "[pre-push] Fix the failure above, or set SKIP_PRE_PUSH=1 to bypass (not recommended)."
  exit 1
}

pass() {
  echo "[pre-push] OK: $1"
}

echo "[pre-push] Running local verification (typecheck → lint → test)…"
echo "[pre-push] Repo: ${ROOT_DIR}"
echo ""

echo "── typecheck ──"
if pnpm typecheck; then
  pass "typecheck"
else
  fail "typecheck"
fi
echo ""

echo "── lint ──"
if pnpm lint; then
  pass "lint"
else
  fail "lint"
fi
echo ""

echo "── test ──"
if pnpm test; then
  pass "test"
else
  fail "test"
fi
echo ""

echo "[pre-push] All checks passed."
exit 0
