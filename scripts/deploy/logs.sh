#!/bin/bash
# Follow logs from the stack selected in .env.docker.local.
# Run from the repository root, optionally passing Compose logs flags or services.
#   ./scripts/deploy/logs.sh
#   ./scripts/deploy/logs.sh --tail 50 backend
set -euo pipefail

if [[ "${1:-}" = --help ]]; then
    printf '%s\n' 'Usage: ./scripts/deploy/logs.sh [COMPOSE_LOG_OPTIONS] [SERVICE...]' \
        'Follow Compose logs for the environment in .env.docker.local.' \
        'Example: ./scripts/deploy/logs.sh --tail 50 backend'
    exit 0
fi

exec "$(dirname "$0")/compose.sh" logs --follow "$@"
