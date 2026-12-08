#!/bin/bash

VERBOSE=false
for arg in "$@"; do
  case $arg in
  --verbose)
    VERBOSE=true
    ;;
  esac
done

color_text() {
  local color=$1
  shift

  local color_code
  case "$color" in
  red) color_code="31" ;;
  green) color_code="32" ;;
  yellow) color_code="33" ;;
  blue) color_code="34" ;;
  magenta) color_code="35" ;;
  cyan) color_code="36" ;;
  white) color_code="97" ;;
  *) color_code="0" ;; # Default (no color)
  esac

  echo -e "\033[0;${color_code}m$@\033[0m"
}

print_debug() {
  # if $VERBOSE block debug logs
  [ "$VERBOSE" = false ] && return
  echo "$(color_text cyan "$@")"
}

print_info() {
  echo "$(color_text blue "$@")"
}

print_error() {
  echo "$(color_text red "$@")"
}

print_success() {
  echo "$(color_text green "$@")"
}

print_warning() {
  echo "$(color_text yellow "$@")"
}

print_special() {
  echo "$(color_text magenta "$@")"
}

error_exit() {
  log error "$1"
  exit 1
}

# Prints a log message with the specified type
# Usage:
# print_log "success" Some message
function print_log() {
  local log_type="$1"
  shift
  local log_message="$*"

  local msg

  if [ "$log_type" = "info" ]; then
    msg="$(print_info "$log_message")"
  elif [ "$log_type" = "debug" ]; then
    msg="$(print_debug "$log_message")"
  elif [ "$log_type" = "success" ]; then
    msg="$(print_success "$log_message")"
  elif [ "$log_type" = "warning" ]; then
    msg="$(print_warning "$log_message")"
  elif [ "$log_type" = "error" ]; then
    msg="$(print_error "$log_message")"
  else
    msg="Unknown log type: '$log_type'"
  fi

  echo "$msg"
}

# Prints a log message with a module name as prefix
# Usage:
# print_module_log "Module name" "success" Some message
function print_module_log() {
  local module_name="$1"
  shift
  local log_type="$1"
  shift
  local log_message="$@"

  case "$log_type" in
  success)
    log_message="🎉 Success: $log_message"
    ;;
  warning)
    log_message="⚠️ Warning: $log_message"
    ;;
  error)
    log_message="🚨 Error: $log_message"
    ;;
  special)
    log_message="✨ Special: $log_message"
    ;;
  esac

  local msg="$(print_log "$log_type" "$log_message")"

  # if empty message, return
  [ -z "$msg" ] && return

  echo -e "$module_name:" "$msg"
}

# Examples
# echo "$(print_debug "Debug: This is a debug message.")"
# echo "$(print_info "Info: This is an info message.")"
# echo "$(print_success "Success! Deployment promoted.")"
# echo "$(print_warning "Warning: Running in dry-run mode.")"
# echo "$(print_error "Error: Something went wrong.")"
# echo "$(print_special "Special: This is a special message.")"
