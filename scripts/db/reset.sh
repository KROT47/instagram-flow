#!/bin/bash
# Erase both application tables and queued jobs in the selected local development database.
# Run from the repository root with DATABASE_URL set explicitly. Confirm interactively or pass --yes.
#   pnpm db:reset
#   pnpm db:reset --yes
set -euo pipefail

cd "$(dirname "$0")/../.."
exec node --import tsx scripts/db/utils/reset_database.ts "$@"
