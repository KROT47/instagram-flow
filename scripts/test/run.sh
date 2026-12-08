#!/bin/bash
# Run the Jest integration and end-to-end suites serially against PostgreSQL.
# Run from the repository root with Docker running for a disposable test database.
#   pnpm test:db
# To reset and reuse an explicitly selected local database, set DATABASE_URL.
#   pnpm test:db --yes
set -euo pipefail

cd "$(dirname "$0")/../.."
case "$#:${1:-}" in
    0:|1:--yes) ;;
    1:--help)
        printf '%s\n' 'Usage: pnpm test:db [--yes]' \
            'Start a disposable PostgreSQL container and run database-backed Jest suites.' \
            'Set DATABASE_URL in the shell to reset and use an existing local database.' \
            'For an existing database, stop competing workers and confirm interactively or pass --yes.'
        exit 0 ;;
    *)
        printf '%s\n' 'Unknown arguments. See pnpm test:db --help.' >&2
        exit 2 ;;
esac

if [[ -n "${DATABASE_URL:-}" ]]; then
    ./scripts/db/reset.sh "$@"
else
    if ! command -v docker >/dev/null; then
        printf '%s\n' 'Docker is required for the disposable test database. Install Docker or set DATABASE_URL to a local test database.' >&2
        exit 1
    fi

    test_database=instagram_automation_test
    test_user=instagram_test
    test_password=instagram_test
    printf '%s\n' 'Starting a disposable PostgreSQL test database.'
    container=$(docker run --detach --rm --publish 127.0.0.1::5432 \
        --env "POSTGRES_DB=$test_database" --env "POSTGRES_USER=$test_user" \
        --env "POSTGRES_PASSWORD=$test_password" postgres:17-alpine)
    trap 'docker stop "$container" >/dev/null' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM

    for (( attempt=0; attempt<60; attempt++ )); do
        if docker exec "$container" pg_isready -q -h 127.0.0.1 -U "$test_user" -d "$test_database" 2>/dev/null; then
            break
        fi
        sleep 1
    done
    if (( attempt == 60 )); then
        printf '%s\n' 'The PostgreSQL test container did not become ready.' >&2
        exit 1
    fi

    endpoint=$(docker port "$container" 5432/tcp)
    if [[ ! "$endpoint" =~ ^127\.0\.0\.1:[0-9]+$ ]]; then
        printf '%s\n' 'Could not find the PostgreSQL test container loopback port.' >&2
        exit 1
    fi

    export DATABASE_URL="postgresql://$test_user:$test_password@$endpoint/$test_database"
    ./scripts/db/init.sh
fi

node --experimental-vm-modules node_modules/jest/bin/jest.js \
    --selectProjects db --runInBand
