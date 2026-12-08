#!/bin/bash
# Apply application migrations and initialize pg-boss queues.
# Run from the repository root for a host-side setup with DATABASE_URL or .env.local.
#   pnpm db:init
set -euo pipefail

case "${1:-}" in
    --help)
        printf '%s\n' 'Usage: pnpm db:init' \
            'Apply migrations and initialize queues from the host with DATABASE_URL (or .env.local).' \
            'For Docker Compose, start the stack with ./scripts/deploy/compose.sh up -d --build --wait.'
        exit 0 ;;
    '')
        ;;
    *)
        printf '%s\n' 'Unknown option. See pnpm db:init --help.' >&2
        exit 2 ;;
esac

cd "$(dirname "$0")/../.."
if [[ -z "${DATABASE_URL:-}" ]] && ! node -e '
    if (require("node:fs").existsSync(".env.local")) process.loadEnvFile(".env.local")
    process.exitCode = process.env.DATABASE_URL ? 0 : 1
'; then
    printf '%s\n' 'Host database initialization requires DATABASE_URL in the shell or .env.local.' \
        'Compose initializes the database on startup. Run ./scripts/deploy/compose.sh up -d --build --wait.' >&2
    exit 1
fi

pnpm build
pnpm exec prisma migrate deploy
node --env-file-if-exists=.env.local --import tsx scripts/db/utils/initialize_queues.ts
