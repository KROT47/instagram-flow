#!/bin/bash
# Apply application migrations and initialize pg-boss queues.
# Run from the repository root with a selected deploy profile or an explicit host DATABASE_URL.
#   pnpm db:init
set -euo pipefail

case "${1:-}" in
    --help)
        printf '%s\n' 'Usage: pnpm db:init' \
            'Start the selected deploy backend and wait for migrations and queue setup.' \
            'Set DATABASE_URL to initialize a host-accessible database instead.'
        exit 0 ;;
    '')
        ;;
    *)
        printf '%s\n' 'Unknown option. See pnpm db:init --help.' >&2
        exit 2 ;;
esac

cd "$(dirname "$0")/../.."
if [[ -z "${DATABASE_URL:-}" ]]; then
    exec ./scripts/deploy/compose.sh up -d --build --wait backend
fi

pnpm build
pnpm exec prisma migrate deploy
node --import tsx scripts/db/utils/initialize_queues.ts
