#!/bin/bash
# List paused runs using the selected Compose backend or an explicit host database.
# Run from the repository root.
#   pnpm runs:list-paused
#   pnpm runs:list-paused --account shop-ig
set -euo pipefail

cd "$(dirname "$0")/../.."
for argument in "$@"; do
    if [[ "$argument" == --help ]]; then
        exec node --import tsx scripts/runs/listPaused.ts "$@"
    fi
done

if [[ -n "${DATABASE_URL:-}" ]]; then
    exec node --import tsx scripts/runs/listPaused.ts "$@"
fi

exec ./scripts/deploy/compose.sh exec -T backend node --import tsx /workspace/scripts/runs/listPaused.ts "$@"
