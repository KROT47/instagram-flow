FROM node:24-bookworm-slim
WORKDIR /workspace
RUN npm install --global pnpm@10.33.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/backend/package.json apps/backend/
COPY packages/api/package.json packages/api/
COPY packages/config/package.json packages/config/
COPY packages/utils/package.json packages/utils/
COPY deploy/pgboss-dashboard/package.json deploy/pgboss-dashboard/
RUN pnpm --filter @my/queue-dashboard install --frozen-lockfile --prod
WORKDIR /workspace/deploy/pgboss-dashboard
USER node
CMD ["sh", "-c", ": \"${PGBOSS_DASHBOARD_AUTH_USERNAME:?Set DASHBOARD_USERNAME}\" \"${PGBOSS_DASHBOARD_AUTH_PASSWORD:?Set DASHBOARD_PASSWORD}\"; exec node_modules/.bin/pg-boss-dashboard"]
