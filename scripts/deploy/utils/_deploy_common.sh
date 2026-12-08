#!/bin/bash

DEPLOY_SCRIPTS_UTILS_DIR=$(realpath "$(dirname "${BASH_SOURCE[0]}")")
DEPLOY_SCRIPTS_DIR=$(realpath "$DEPLOY_SCRIPTS_UTILS_DIR/..")
DOCKER_COMPOSE_SCRIPT="$DEPLOY_SCRIPTS_DIR/docker_compose.sh"

### ------------- PREPARING START ------------- ###
cd "$(dirname "${BASH_SOURCE[0]}")"

. ../../../scripts/utils/_common.sh
### ------------- PREPARING END ------------- ###

DEPLOY_DIR="$PROJECT_ROOT_DIR/deploy"

# Load common deployment functions
. "$DEPLOY_SCRIPTS_UTILS_DIR/common_functions.sh"
. "$DEPLOY_SCRIPTS_UTILS_DIR/docker_helpers.sh"
. "$DEPLOY_SCRIPTS_UTILS_DIR/deploy_helper.sh"
