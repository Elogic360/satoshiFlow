# Runbook: Self-Hosted CI (Woodpecker) & Local Pre-Push

**Audience:** Maintainers / platform  
**Related:** [`.woodpecker.yml`](../../.woodpecker.yml) · [`infra/ci/`](../../infra/ci/) · [`scripts/pre-push-check.sh`](../../scripts/pre-push-check.sh)

---

## 1. Why CI must not run on the live payment server

Woodpecker agents mount the host Docker socket so they can start step containers. Anyone who can push a pipeline (or merge to an activated repo) effectively has **root on that host**.

Run Woodpecker on:

- a **dedicated staging VPS**, or
- the **maintainer’s own PC**

Never install the agent (or expose `/var/run/docker.sock`) on the production payment / Lightning / Bitcoin node host. Keep CI fully isolated from mainnet keys, macaroons, and merchant funds.

---

## 2. Why Woodpecker avoids GitHub Actions billing locks

GitHub’s own **self-hosted Actions runners** still consume GitHub Actions minutes / billing entitlements for private repos in many plans, and org policy can disable Actions entirely.

Woodpecker connects to GitHub as a normal **OAuth app + repository webhooks**. Builds run on *your* hardware. GitHub only delivers `push` / `pull_request` webhooks — there is no Actions runner registration and no Actions minute metering for those pipelines. That makes Woodpecker immune to GitHub Actions billing locks while still using GitHub as the forge.

---

## 3. One-time Woodpecker setup

### 3.1 Create a GitHub OAuth App

1. Open [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/developers) → **New OAuth App**.
2. **Homepage URL:** your Woodpecker public URL (same as `WOODPECKER_HOST`, no trailing slash).
3. **Authorization callback URL:** `${WOODPECKER_HOST}/authorize`  
   Example: `https://ci.example.com/authorize` or `http://127.0.0.1:8000/authorize`.
4. Create the app, then generate a **Client secret**. Copy **Client ID** and **Client secret**.

### 3.2 Fill env file

```bash
cp infra/ci/.env.woodpecker.example infra/ci/.env.woodpecker
chmod 600 infra/ci/.env.woodpecker
```

Edit `infra/ci/.env.woodpecker`:

| Variable | Value |
| --- | --- |
| `WOODPECKER_HOST` | Public URL (no trailing slash) |
| `WOODPECKER_GITHUB_CLIENT` | OAuth Client ID |
| `WOODPECKER_GITHUB_SECRET` | OAuth Client secret |
| `WOODPECKER_AGENT_SECRET` | `openssl rand -hex 32` |
| `WOODPECKER_ADMIN` | Your GitHub username (comma-separated for multiple) |

### 3.3 Start the stack

From the repo root, on the **staging / maintainer** host only:

```bash
docker compose -f infra/ci/docker-compose.woodpecker.yml --env-file infra/ci/.env.woodpecker up -d
docker compose -f infra/ci/docker-compose.woodpecker.yml --env-file infra/ci/.env.woodpecker ps
docker compose -f infra/ci/docker-compose.woodpecker.yml --env-file infra/ci/.env.woodpecker logs -f woodpecker-agent
```

Put HTTPS in front of port `8000` for any non-loopback deploy (Caddy/nginx). The compose file binds `127.0.0.1:8000` by default.

### 3.4 Activate `Elogic360/satoshiFlow`

1. Open the Woodpecker UI (`WOODPECKER_HOST`) and sign in with GitHub.
2. Add / activate **`Elogic360/satoshiFlow`**.
3. Confirm webhooks appear under the repo’s GitHub **Settings → Webhooks**.
4. Push to `main` or open a PR — pipeline steps are defined in [`.woodpecker.yml`](../../.woodpecker.yml):  
   `install` → `prisma-generate` → `typecheck` → `lint` → `test` → `build`.

Optional Postgres/Redis for integration tests are commented in `.woodpecker.yml` so default unit CI stays fast.

### 3.5 Optional notifications

Wire a Slack (or other) incoming webhook via reverse-proxy / chat ops as needed, or extend the server env with your preferred notifier. Keep notification secrets in `.env.woodpecker`, never in git.

---

## 4. Local pre-push hook

Same fast gates as CI, before code leaves your machine:

```bash
pnpm hooks:install    # installs .git/hooks/pre-push → scripts/pre-push-check.sh
pnpm verify:local     # run the same checks without pushing
```

The installer **refuses to overwrite** an unrelated existing `pre-push` hook.

Escape hatch (explicit only):

```bash
SKIP_PRE_PUSH=1 git push
```

---

## 5. Quick reference

| Item | Path / command |
| --- | --- |
| Pipeline | `.woodpecker.yml` |
| Compose stack | `infra/ci/docker-compose.woodpecker.yml` |
| Env template | `infra/ci/.env.woodpecker.example` |
| Install hook | `pnpm hooks:install` |
| Run checks | `pnpm verify:local` |
| Skip hook once | `SKIP_PRE_PUSH=1 git push` |
