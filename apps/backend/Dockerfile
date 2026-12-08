FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS build
WORKDIR /workspace
RUN npm install --global pnpm@10.33.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/backend/package.json apps/backend/
COPY packages/api/package.json packages/api/
COPY packages/config/package.json packages/config/
COPY packages/utils/package.json packages/utils/
COPY deploy/pgboss-dashboard/package.json deploy/pgboss-dashboard/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base
WORKDIR /workspace
ENV NODE_ENV=production
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/package.json /workspace/prisma.config.ts ./
COPY --from=build /workspace/db ./db
COPY --from=build /workspace/apps/backend ./apps/backend
COPY --from=build /workspace/packages ./packages
COPY --from=build /workspace/scripts/runs ./scripts/runs
USER node
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && exec node apps/backend/dist/server.js"]
