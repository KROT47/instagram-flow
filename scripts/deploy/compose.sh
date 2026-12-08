#!/bin/bash

# Run Docker Compose using the environment selected in .env.docker.local.
# Run from the repository root, passing the usual Docker Compose arguments.
#   ./scripts/deploy/compose.sh up -d db
#   ./scripts/deploy/compose.sh ps

set -euo pipefail

if [[ "${1:-}" = --help ]]; then
    printf '%s\n' 'Usage: ./scripts/deploy/compose.sh COMPOSE_COMMAND [ARGUMENTS]' \
        'Run Docker Compose using the environment in .env.docker.local.' \
        'Example: ./scripts/deploy/compose.sh up -d db'
    exit 0
fi

MODULE_NAME="dockerCompose"

### ------------- PREPARING START ------------- ###
cd "$(dirname "${BASH_SOURCE[0]}")"

. ./utils/_deploy_common.sh
### ------------- PREPARING END ------------- ###

# Load environment detection utilities
. "$DEPLOY_SCRIPTS_UTILS_DIR/env_detection.sh"

# env_detection.sh sources _common.sh again and restores log() on stdout.
# Keep wrapper status on stderr so callers can capture docker compose stdout.
log() {
    local log_type="$1"
    shift
    print_module_log "$MODULE_NAME" "$log_type" "$@" >&2
}

# Get environment file path
get_env_file_path() {
    environment="$1"
    echo "$DEPLOY_DIR/.env.docker.$environment.local"
}

# Check if environment file exists
check_env_file() {
    environment="$1"
    env_file=$(get_env_file_path "$environment")
    template_file="${env_file%.local}"

    if [ ! -f "$env_file" ]; then
        log warning "Environment file not found: $env_file"

        if [ -f "$template_file" ]; then
            log info "Creating $env_file from template..."
            cp "$template_file" "$env_file"
            log warning "Please edit $env_file and configure the required environment variables."
            return 1
        else
            error_exit "Template file not found: $template_file"
        fi
    fi

    log success "Environment file found: $env_file"
    return 0
}

# Check if common environment file exists
check_common_env_file() {
    common_env_file="$DEPLOY_DIR/.env.docker.common.local"
    common_template_file="$DEPLOY_DIR/.env.docker.common"

    if [ ! -f "$common_env_file" ]; then
        log warning "Common environment file not found: $common_env_file"

        if [ -f "$common_template_file" ]; then
            log info "Creating $common_env_file from template..."
            cp "$common_template_file" "$common_env_file"
            log warning "Please edit $common_env_file and configure the required common environment variables."
            return 1
        else
            error_exit "Common template file not found: $common_template_file"
        fi
    fi

    log success "Common environment file found: $common_env_file"
    return 0
}

# Load environment variables from both common and environment-specific files
load_env_files() {
    environment="$1"
    env_file=$(get_env_file_path "$environment")
    common_env_file="$DEPLOY_DIR/.env.docker.common.local"

    # Load common environment variables first
    if [ -f "$common_env_file" ]; then
        set -a # automatically export all variables
        . "$common_env_file"
        set +a # stop automatically exporting
    fi

    # Load environment-specific variables (can override common ones)
    if [ -f "$env_file" ]; then
        set -a # automatically export all variables
        . "$env_file"
        set +a # stop automatically exporting
    fi
}

# Get Docker Compose files for environment
get_compose_files() {
    environment="$1"
    compose_files="-f docker-compose.yml"

    case "$environment" in
    "development")
        compose_files="$compose_files -f docker-compose.dev.yml"
        ;;
    "staging")
        compose_files="$compose_files -f docker-compose.staging.yml"
        ;;
    "production")
        compose_files="$compose_files -f docker-compose.prod.yml"
        ;;
    *)
        error_exit "Invalid environment: $environment"
        ;;
    esac

    echo "$compose_files"
}

# Environment detection is now handled by common_functions.sh
detect_environment() {
    if AUTO_DETECTED_ENVIRONMENT="$(shared_detect_environment)"; then
        return 0
    else
        return 1
    fi
}

main() {
    if ! detect_environment; then
        exit 1
    fi

    check_common_env_file
    check_env_file "$AUTO_DETECTED_ENVIRONMENT"

    log info "Environment: $AUTO_DETECTED_ENVIRONMENT"
    
    # Remove quotes around $* to avoid printing an empty quoted string if no args
    log info "Running: docker compose ${*:-}"

    cd "$DEPLOY_DIR"

    # Load environment variables
    load_env_files "$AUTO_DETECTED_ENVIRONMENT"

    # Get the correct compose files based on environment
    compose_args=$(get_compose_files "$AUTO_DETECTED_ENVIRONMENT")

    # Pass all original arguments as is
    # We use unquoted $compose_args because they contain multiple -f flags
    # We use "$@" to properly handle arguments with spaces
    docker compose $compose_args "$@"
}

main "$@"
