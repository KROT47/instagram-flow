#!/bin/bash
# Erase both application tables and queued jobs in the selected local development database.
# Run from the repository root. Confirm interactively or pass --yes for unattended local runs.
#   pnpm db:reset
#   pnpm db:reset --yes
set -euo pipefail

cd "$(dirname "$0")/../.."
exec node --env-file-if-exists=.env.local --import tsx scripts/db/utils/reset_database.ts "$@"
