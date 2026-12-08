#!/bin/bash

# Loads environment variables from .env file

SCRIPT_UTILS_DIR="$(dirname "${BASH_SOURCE[0]}")"
CURRENT_SCRIPT="$(basename "${BASH_SOURCE[0]}")"

. $SCRIPT_UTILS_DIR/_print_log.sh

. $SCRIPT_UTILS_DIR/_env_check.sh

# Load environment variables from .env file
ENV_FILE_PATH=$SCRIPT_UTILS_DIR/../../.env.$ENV.local
if [ -f $ENV_FILE_PATH ]; then
  export $(grep -v '^#' $ENV_FILE_PATH | xargs)
else
  print_log error "$ENV_FILE_PATH file not found!"
  exit 1
fi
