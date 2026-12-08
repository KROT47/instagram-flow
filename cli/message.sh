#!/bin/sh
# Send an incoming DM to the running development backend and display routing and worker results.
# From the repository root: ./cli/message.sh
# For prompt defaults: ./cli/message.sh --help
set -eu

if [ "$#" -eq 1 ] && [ "$1" = --help ]; then
    printf '%s\n' 'Usage: ./cli/message.sh [--help]' \
        'Send a signed DM to the running development Compose stack and show which runs handled it.' \
        'Press Enter for the most recent waiting commenter (or alex), alex@example.com, and an unquoted DM.' \
        'Enter a displayed #conversation number to choose its exact sender and receiving account.' \
        'To quote an outgoing DM, enter its message ID or the displayed #number. Confirm with y to send.'
    exit 0
fi
if [ "$#" -ne 0 ]; then
    printf '%s\n' 'Unknown arguments. See ./cli/message.sh --help.' >&2
    exit 2
fi

exec "$(dirname "$0")/../scripts/deploy/compose.sh" exec -T backend node /workspace/cli/lib/send-event.cjs message
