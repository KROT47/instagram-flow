#!/bin/bash

cd "$(dirname "${BASH_SOURCE[0]}")"

. ./_init_globals.sh

. $SCRIPT_UTILS_DIR/_print_log.sh

# if $MODULE_NAME not set then throw
if [ -z "$MODULE_NAME" ]; then
  print_log "error" Error: MODULE_NAME not set!
  exit 1
fi

log() {
  local log_type="$1"
  shift
  local log_message="$@"

  print_module_log "$MODULE_NAME" "$log_type" "$log_message"
}
