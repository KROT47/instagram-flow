#!/bin/sh
# Send a signed test comment to the running development backend and display its database changes.
# From the repository root: ./cli/comment.sh
# For prompt defaults: ./cli/comment.sh --help
set -eu

if [ "$#" -eq 1 ] && [ "$1" = --help ]; then
    printf '%s\n' 'Usage: ./cli/comment.sh [--help]' \
        'Send a signed comment to the running development Compose stack and show its run and receipts.' \
        'Press Enter to use post-1, commenter alex, and the keyword pricing. Confirm with y to send.'
    exit 0
fi
if [ "$#" -ne 0 ]; then
    printf '%s\n' 'Unknown arguments. See ./cli/comment.sh --help.' >&2
    exit 2
fi

exec "$(dirname "$0")/../scripts/deploy/compose.sh" exec -T backend node /workspace/cli/lib/send-event.cjs comment
