#!/bin/bash

# Common Deployment Functions
# Shared functions used across multiple deployment scripts
# Reduces code duplication and ensures consistency

# Auto-detect environment from configuration
# This function is used by multiple scripts and was previously duplicated
shared_detect_environment() {
    log info "🔍 Auto-detecting environment from .env.docker.local..." >&2

    if ! command -v get_validated_environment >/dev/null 2>&1; then
        log error "get_validated_environment function not available. Make sure env_detection.sh is sourced." >&2
        return 1
    fi

    if environment="$(get_validated_environment)"; then
        log success "Environment auto-detected: $environment" >&2
        echo "$environment"
        return 0
    else
        log error "Failed to auto-detect environment from .env.docker.local" >&2
        echo "" >&2
        echo "Please ensure .env.docker.local exists and contains a valid NODE_ENV value." >&2
        echo "Valid values: development, staging, production" >&2
        echo "" >&2
        echo "You can create the file by copying .env.docker:" >&2
        echo "  cp .env.docker .env.docker.local" >&2
        echo "  # Edit .env.docker.local and set NODE_ENV" >&2
        echo "" >&2
        return 1
    fi
}

# Show standard help text about environment auto-detection
show_environment_auto_detect_help() {
    echo "Environment Detection:"
    echo "  Environment is automatically detected from .env.docker.local file."
    echo "  Valid environments: development, staging, production"
    echo ""
}

# Show common prerequisites for deployment scripts
show_common_prerequisites() {
    echo "Prerequisites:"
    echo "  - Docker and Docker Compose must be installed"
    echo "  - deploy-helper is started automatically if needed (and stopped after if started by the script)"
    echo "  - Environment files must be properly configured"
}

# Parse common help arguments that most scripts support
# Usage: parse_help_argument "$1" && { show_usage; exit 0; }
parse_help_argument() {
    local arg="$1"
    case "$arg" in
    "-h" | "--help" | "help")
        return 0
        ;;
    *)
        return 1
        ;;
    esac
}

# Show error for unknown arguments with standard message
show_unknown_argument_error() {
    local arg="$1"
    local script_name="${2:-$0}"
    
    log error "Unknown argument: $arg"
    echo "Environment is now auto-detected from .env.docker.local file."
    echo ""
    echo "Use '$script_name --help' for usage information."
}

# Check if a command exists
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Validate that required environment variables are set
validate_required_vars() {
    local missing_vars=()
    
    for var_name in "$@"; do
        if [ -z "${!var_name:-}" ]; then
            missing_vars+=("$var_name")
        fi
    done
    
    if [ ${#missing_vars[@]} -gt 0 ]; then
        log error "Required environment variables are not set:"
        for var in "${missing_vars[@]}"; do
            log error "  - $var"
        done
        return 1
    fi
    
    return 0
}

# Create a backup of a file with timestamp
create_backup() {
    local file="$1"
    local backup_suffix="${2:-$(date +%Y%m%d_%H%M%S)}"
    
    if [ -f "$file" ]; then
        local backup_file="${file}.backup.${backup_suffix}"
        cp "$file" "$backup_file"
        log info "Created backup: $backup_file"
        echo "$backup_file"
        return 0
    else
        log warning "File does not exist, no backup created: $file"
        return 1
    fi
}

# Wait for a condition with timeout
wait_for_condition() {
    local condition_command="$1"
    local timeout_seconds="${2:-30}"
    local check_interval="${3:-2}"
    local description="${4:-condition}"
    
    log info "Waiting for $description (timeout: ${timeout_seconds}s)..."
    
    local elapsed=0
    while [ $elapsed -lt $timeout_seconds ]; do
        if eval "$condition_command" >/dev/null 2>&1; then
            log success "$description met after ${elapsed}s"
            return 0
        fi
        
        sleep "$check_interval"
        elapsed=$((elapsed + check_interval))
    done
    
    log warning "$description not met after ${timeout_seconds}s timeout"
    return 1
}
