# Build from repository root:
#   docker compose --profile store up --build satoshi-store
FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@10.33.4 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY apps/satoshi-store ./apps/satoshi-store
# Stub other apps so workspace globs resolve without building them.
RUN mkdir -p apps/api apps/worker apps/checkout apps/dashboard \
  && printf '{"name":"@satoshiflow/api","private":true}\n' > apps/api/package.json \
  && printf '{"name":"@satoshiflow/worker","private":true}\n' > apps/worker/package.json \
  && printf '{"name":"@satoshiflow/checkout","private":true}\n' > apps/checkout/package.json \
  && printf '{"name":"@satoshiflow/dashboard","private":true}\n' > apps/dashboard/package.json

RUN pnpm install --frozen-lockfile --ignore-scripts \
  && pnpm --filter @satoshiflow/contracts build \
  && pnpm --filter @satoshiflow/sdk-js build \
  && pnpm --filter @satoshiflow/satoshi-store build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4010
COPY --from=build /repo/apps/satoshi-store/dist ./dist
COPY --from=build /repo/apps/satoshi-store/package.json ./package.json
COPY --from=build /repo/node_modules /repo/node_modules
COPY --from=build /repo/packages/sdk-js /repo/packages/sdk-js
COPY --from=build /repo/packages/contracts /repo/packages/contracts
COPY --from=build /repo/apps/satoshi-store/node_modules ./node_modules
EXPOSE 4010
CMD ["node", "dist/index.js"]
