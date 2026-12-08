#!/bin/bash

# Docker Helper Functions
# Common Docker and Docker Compose operations used across deployment scripts

# Check if Docker is installed and running
check_docker() {
    log info "🐳 Checking Docker..."
    
    if ! command_exists docker; then
        log error "Docker is not installed"
        return 1
    fi
    
    if ! docker info >/dev/null 2>&1; then
        log error "Docker is not running. Please start Docker and try again."
        return 1
    fi
    
    log success "Docker is running"
    return 0
}

# Check if Docker Compose is available
check_docker_compose() {
    log info "🐙 Checking Docker Compose..."
    
    if ! docker compose version >/dev/null 2>&1; then
        log error "Docker Compose is not available. Please install Docker with Compose plugin."
        return 1
    fi
    
    local compose_version=$(docker compose version 2>/dev/null || echo "unknown")
    log success "Docker Compose is available: $compose_version"
    return 0
}

# Combined Docker prerequisites check
check_docker_prerequisites() {
    local fail_on_error="${1:-true}"
    
    local docker_ok=true
    local compose_ok=true
    
    if ! check_docker; then
        docker_ok=false
    fi
    
    if ! check_docker_compose; then
        compose_ok=false
    fi
    
    if [ "$docker_ok" = "true" ] && [ "$compose_ok" = "true" ]; then
        log success "All Docker prerequisites are met"
        return 0
    else
        if [ "$fail_on_error" = "true" ]; then
            error_exit "Docker prerequisites check failed"
        else
            log warning "Some Docker prerequisites are not met"
            return 1
        fi
    fi
}

# Get Docker Compose files for environment
get_compose_files_for_environment() {
    local environment="$1"
    local compose_files="-f docker-compose.yml"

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
        log error "Invalid environment: $environment"
        return 1
        ;;
    esac

    echo "$compose_files"
}

# Get environment file path for environment
get_env_file_path() {
    local environment="$1"
    echo "$DEPLOY_DIR/.env.docker.$environment.local"
}

# Get common environment file path
get_common_env_file_path() {
    echo "$DEPLOY_DIR/.env.docker.common.local"
}

# Check if environment file exists and create from template if needed
check_env_file() {
    local env_file="$1"
    local template_file="${env_file%.local}"

    if [ ! -f "$env_file" ]; then
        log warning "Environment file not found: $env_file"

        if [ -f "$template_file" ]; then
            log info "Creating $env_file from template..."
            cp "$template_file" "$env_file"
            log warning "Please edit $env_file and configure the required environment variables."
            return 1
        else
            log error "Template file not found: $template_file"
            return 1
        fi
    fi

    log success "Environment file found: $env_file"
    return 0
}

# Check common environment file
check_common_env_file() {
    local common_env_file="$(get_common_env_file_path)"
    local common_template_file="$DEPLOY_DIR/.env.docker.common"

    if [ ! -f "$common_env_file" ]; then
        log warning "Common environment file not found: $common_env_file"

        if [ -f "$common_template_file" ]; then
            log info "Creating $common_env_file from template..."
            cp "$common_template_file" "$common_env_file"
            log warning "Please edit $common_env_file and configure the required common environment variables."
            return 1
        else
            log error "Common template file not found: $common_template_file"
            return 1
        fi
    fi

    log success "Common environment file found: $common_env_file"
    return 0
}

# Load environment variables from both common and environment-specific files
load_environment_files() {
    local environment="$1"
    local env_file="$(get_env_file_path "$environment")"
    local common_env_file="$(get_common_env_file_path)"

    # Load common environment variables first
    if [ -f "$common_env_file" ]; then
        set -a # automatically export all variables
        . "$common_env_file"
        set +a # stop automatically exporting
        log info "Loaded common environment variables from $common_env_file"
    fi

    # Load environment-specific variables (can override common ones)
    if [ -f "$env_file" ]; then
        set -a # automatically export all variables
        . "$env_file"
        set +a # stop automatically exporting
        log info "Loaded environment variables from $env_file"
    fi
}

# Validate that a service exists in the compose configuration
validate_service_exists() {
    local environment="$1"
    local service="$2"
    local compose_files="$(get_compose_files_for_environment "$environment")"

    if [ -z "$service" ]; then
        return 0 # No service specified is valid
    fi

    # Change to deploy directory
    local current_dir="$(pwd)"
    cd "$DEPLOY_DIR"

    # Load environment files
    load_environment_files "$environment"

    # Get list of available services
    local available_services=$(docker compose $compose_files config --services 2>/dev/null || echo "")

    # Return to original directory
    cd "$current_dir"

    if [ -z "$available_services" ]; then
        log warning "Could not retrieve service list. Service validation skipped."
        return 0
    fi

    # Check if the specified service exists
    if echo "$available_services" | grep -q "^${service}$"; then
        return 0
    else
        log error "Service '$service' not found in $environment environment."
        log info "Available services: $(echo "$available_services" | tr '\n' ' ')"
        return 1
    fi
}

# Check if a service is running
check_service_running() {
    local environment="$1"
    local service="$2"
    local compose_files="$(get_compose_files_for_environment "$environment")"
    
    # Change to deploy directory
    local current_dir="$(pwd)"
    cd "$DEPLOY_DIR"
    
    # Load environment files
    load_environment_files "$environment"
    
    # Check service status
    local status_output=$(docker compose $compose_files ps "$service" 2>/dev/null || echo "")
    
    # Return to original directory
    cd "$current_dir"
    
    if echo "$status_output" | grep -q "running\|healthy"; then
        log success "$service service is running"
        return 0
    else
        log warning "$service service may not be running in $environment environment"
        return 1
    fi
}

# Check if a service is healthy (running and healthy)
check_service_healthy() {
    local environment="$1"
    local service="$2"
    local compose_files="$(get_compose_files_for_environment "$environment")"
    
    # Change to deploy directory
    local current_dir="$(pwd)"
    cd "$DEPLOY_DIR"
    
    # Load environment files
    load_environment_files "$environment"
    
    # Check service status
    local status_output=$(docker compose $compose_files ps "$service" 2>/dev/null || echo "")
    
    # Return to original directory
    cd "$current_dir"
    
    if echo "$status_output" | grep -q "healthy"; then
        log success "$service service is healthy"
        return 0
    elif echo "$status_output" | grep -q "running"; then
        log warning "$service service is running but may not be fully healthy yet"
        return 1
    else
        log warning "$service service may not be running in $environment environment"
        return 1
    fi
}

# Quiet check: returns 0 if specified service is running or healthy
is_service_running() {
    local service="$1"
    local status_output
    status_output=$("$DOCKER_COMPOSE_SCRIPT" ps "$service" 2>/dev/null || true)
    echo "$status_output" | grep -q "running\|healthy\|Up"
}

# Ensures a service is running (starts it via docker compose up -d if not already running, or recreates if force_recreate=true)
ensure_service_running() {
    local service="$1"
    local force_recreate="${2:-false}"

    if [ "$force_recreate" = "true" ]; then
        log info "🚀 Recreating ${service}..."
        if ! "$DOCKER_COMPOSE_SCRIPT" up -d --force-recreate "$service"; then
            log error "Failed to recreate ${service}"
            return 1
        fi
        log success "${service} recreated and started"
        return 0
    fi

    log info "🔍 Checking if ${service} is running..."

    if is_service_running "$service"; then
        log success "${service} is already running"
        return 0
    fi

    log info "🚀 Starting ${service}..."
    if ! "$DOCKER_COMPOSE_SCRIPT" up -d "$service"; then
        log error "Failed to start ${service}"
        return 1
    fi

    log success "${service} started"
    return 0
}

# Ensures a service is running and waits until it is healthy
ensure_service_healthy() {
    local service="$1"
    local force_recreate="${2:-false}"
    local timeout="${3:-300}"

    log info "🏥 Ensuring service ${service} is running and healthy..."
    if ! ensure_service_running "$service" "$force_recreate"; then
        log error "Failed to ensure ${service} is running"
        return 1
    fi

    log info "⌛ Waiting for ${service} to be healthy (timeout: ${timeout}s)..."
    if ! "$DEPLOY_SCRIPTS_DIR/wait_for_service_health.sh" "$service" "$timeout"; then
        log error "${service} failed to become healthy within ${timeout}s"
        return 1
    fi

    log success "✅ ${service} is running and healthy"
    return 0
}


