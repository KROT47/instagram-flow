#!/bin/bash
# Start the selected Docker Compose stack in the foreground.
# Run from the repository root with the deploy profile configured.
#   pnpm start
#   pnpm start --help
set -euo pipefail

case "$#:${1:-}" in
    0:) ;;
    1:--help)
        printf '%s\n' 'Usage: pnpm start [--help]' \
            'Build and run the Compose stack selected in .env.docker.local in the foreground.' \
            'With DATABASE_URL set in the shell, run the built backend on the host instead.'
        exit 0 ;;
    *)
        printf '%s\n' 'Unknown arguments. See pnpm start --help.' >&2
        exit 2 ;;
esac

cd "$(dirname "$0")/../.."
if [[ -n "${DATABASE_URL:-}" ]]; then
    exec node apps/backend/dist/server.js
fi

exec ./scripts/deploy/compose.sh up --build
