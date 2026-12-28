#!/usr/bin/env bash
# Installs a repo-local pre-push hook that runs scripts/pre-push-check.sh.
# Safe: will not overwrite an unrelated existing pre-push hook.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOOKS_DIR="${ROOT_DIR}/.git/hooks"
HOOK_PATH="${HOOKS_DIR}/pre-push"
CHECK_SCRIPT="${ROOT_DIR}/scripts/pre-push-check.sh"
MARKER="# satoshiflow-pre-push-check"

if [[ ! -d "${ROOT_DIR}/.git" ]]; then
  echo "[hooks] ERROR: ${ROOT_DIR} is not a git repository (.git missing)."
  exit 1
fi

if [[ ! -f "${CHECK_SCRIPT}" ]]; then
  echo "[hooks] ERROR: missing ${CHECK_SCRIPT}"
  exit 1
fi

chmod +x "${CHECK_SCRIPT}"
mkdir -p "${HOOKS_DIR}"

HOOK_BODY="$(cat <<EOF
#!/usr/bin/env bash
${MARKER}
# Installed by scripts/install-git-hooks.sh — runs local typecheck/lint/test before push.
set -euo pipefail
ROOT_DIR="\$(cd "\$(dirname "\${BASH_SOURCE[0]}")/../.." && pwd)"
exec bash "\${ROOT_DIR}/scripts/pre-push-check.sh"
EOF
)"

if [[ -f "${HOOK_PATH}" ]]; then
  if grep -qF "${MARKER}" "${HOOK_PATH}"; then
    printf '%s\n' "${HOOK_BODY}" > "${HOOK_PATH}"
    chmod +x "${HOOK_PATH}"
    echo "[hooks] Updated existing SatoshiFlow pre-push hook → ${HOOK_PATH}"
    exit 0
  fi

  echo "[hooks] ERROR: ${HOOK_PATH} already exists and is not managed by SatoshiFlow."
  echo "[hooks] Refusing to clobber it. Inspect or remove that hook, then re-run:"
  echo "[hooks]   pnpm hooks:install"
  exit 1
fi

printf '%s\n' "${HOOK_BODY}" > "${HOOK_PATH}"
chmod +x "${HOOK_PATH}"
echo "[hooks] Installed pre-push hook → ${HOOK_PATH}"
echo "[hooks] Verify with: pnpm verify:local"
echo "[hooks] Escape hatch: SKIP_PRE_PUSH=1 git push"
