#!/bin/bash

# Returns current app root directory where initial script is located
# Example: APP_ROOT_DIR=$(appRootDir)
appRootDir() {
  SCRIPTS_INNER_DIR=$(pwd)
  SCRIPTS_DIR=${SCRIPTS_INNER_DIR%/scripts*}/scripts
  PROJECT_ROOT_DIR=$(realpath "$SCRIPTS_DIR/..")
}

SCRIPT_UTILS_DIR=$(realpath "$(dirname "${BASH_SOURCE[0]}")")
ROOT_SCRIPTS_DIR=$(realpath $SCRIPT_UTILS_DIR/..)
PROJECT_ROOT_DIR=$(realpath $ROOT_SCRIPTS_DIR/..)
