#!/bin/bash

# Loads environment variables from .env file

SCRIPT_UTILS_DIR="$(dirname "${BASH_SOURCE[0]}")"
CURRENT_SCRIPT="$(basename "${BASH_SOURCE[0]}")"

. $SCRIPT_UTILS_DIR/_print_log.sh

if [ -z "$ENV" ] || [[ "$ENV" != "development" && "$ENV" != "staging" && "$ENV" != "production" ]]; then
  print_log error "Expected ENV to be one of 'development', 'staging' or 'production', but got '$ENV'"
  exit 1
fi
