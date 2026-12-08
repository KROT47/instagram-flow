#!/bin/bash

# Environment Detection Utility
# Provides functions for automatic environment detection from .env.docker.local
# Used by all deployment scripts to eliminate manual environment parameter passing

### ------------- PREPARING START ------------- ###
cd "$(dirname "${BASH_SOURCE[0]}")"

. ../utils/_deploy_common.sh
### ------------- PREPARING END ------------- ###

# Load environment from .env.docker.local file
load_environment_config() {
    env_file="$PROJECT_ROOT_DIR/.env.docker.local"
    template_file="$PROJECT_ROOT_DIR/.env.docker"

    # Check if .env.docker.local exists
    if [ ! -f "$env_file" ]; then
        if [ -f "$template_file" ]; then
            echo "Creating $env_file from template..." >&2
            cp "$template_file" "$env_file"
            echo "Please edit $env_file and configure NODE_ENV before running deployment scripts." >&2
            return 1
        else
            echo "Environment configuration files not found: $env_file and $template_file" >&2
            return 1
        fi
    fi

    # Load environment variables
    set -a # automatically export all variables
    . "$env_file"
    set +a # stop automatically exporting

    return 0
}

# Get the current environment from configuration
get_environment() {
    if ! load_environment_config; then
        return 1
    fi

    if [ -z "$NODE_ENV" ]; then
        echo "NODE_ENV is not set in .env.docker.local" >&2
        return 1
    fi

    echo "$NODE_ENV"
}

# Validate environment value
validate_environment() {
    environment="$1"

    case "$environment" in
    "development" | "staging" | "production")
        return 0
        ;;
    *)
        echo "Invalid environment: $environment. Must be one of: development, staging, production" >&2
        return 1
        ;;
    esac
}

# Get environment with validation
get_validated_environment() {
    environment="$(get_environment)"
    exit_code=$?

    if [ $exit_code -ne 0 ]; then
        return $exit_code
    fi

    if ! validate_environment "$environment"; then
        return 1
    fi

    echo "$environment"
}

# Convert full environment name to short name (for backward compatibility)
environment_to_short() {
    environment="$1"

    case "$environment" in
    "development")
        echo "dev"
        ;;
    "staging")
        echo "staging"
        ;;
    "production")
        echo "prod"
        ;;
    *)
        echo "$environment"
        ;;
    esac
}

# Convert short environment name to full name
short_to_environment() {
    short_name="$1"

    case "$short_name" in
    "dev")
        echo "development"
        ;;
    "staging")
        echo "staging"
        ;;
    "prod")
        echo "production"
        ;;
    *)
        echo "$short_name"
        ;;
    esac
}

# Show environment information
show_environment_info() {
    environment="$(get_validated_environment)"
    exit_code=$?

    if [ $exit_code -ne 0 ]; then
        return $exit_code
    fi

    short_name="$(environment_to_short "$environment")"

    echo "Environment Configuration:"
    echo "  Full Name: $environment"
    echo "  Short Name: $short_name"
    echo "  Config File: $PROJECT_ROOT_DIR/.env.docker.local"
    echo ""
}

# Check if environment detection is working
check_environment_detection() {
    echo "Testing environment detection..."

    if environment="$(get_validated_environment)"; then
        echo "✅ Environment detection successful: $environment"
        show_environment_info
        return 0
    else
        echo "❌ Environment detection failed"
        return 1
    fi
}
