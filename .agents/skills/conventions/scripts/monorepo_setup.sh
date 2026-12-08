#!/bin/bash
# Initialize a monorepo layout from the conventions skill.
# Create directories, Compose files, and env templates, and copy scripts without overwriting existing files.
# Write MONOREPO_INIT=true beside this script. Print a completion line, or a skip line when that value is already true.
# Pass --force to run setup again when that value is already true.
# Run from the monorepo root
#   <conventions>/scripts/monorepo_setup.sh
#   <conventions>/scripts/monorepo_setup.sh --yes
#   <conventions>/scripts/monorepo_setup.sh --force

set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Configuration: state file beside this script.
init_name=".monorepo-init"
init_file="${script_dir}/${init_name}"

# Configuration: bundled scripts, relative to the conventions directory.
assets_scripts_rel="assets/scripts"

# Configuration: directories created in the monorepo root.
root_directories=(
  apps
  services
  deploy
)

# Configuration: script tree copied into the monorepo.
scripts_dir_name="scripts"

# Configuration: local-env lines added to .gitignore.
gitignore_entries=(
  "# local env files"
  ".env.local"
  ".env.local*"
  ".env.*.local"
)

# Configuration: suffix appended to each tracked env template to form its local copy.
local_env_suffix=".local"

# Configuration: Compose files. The first line of each entry is the path relative to the monorepo root.
compose_files=(
$'deploy/docker-compose.yml
# Base Docker Compose configuration.
services: {}
'
$'deploy/docker-compose.dev.yml
# Development extension of the base configuration.
services: {}
'
$'deploy/docker-compose.prod.yml
# Production extension of the base configuration.
services: {}
'
$'deploy/docker-compose.staging.yml
# Staging extension of the base configuration.
services: {}
'
)

# Configuration: tracked env templates. The first line of each entry is the path relative to the monorepo root.
env_files=(
$'.env.docker
NODE_ENV=
'
$'deploy/.env.docker.common
# Shared settings for every environment.
'
$'deploy/.env.docker.development
# Development environment settings.
NODE_ENV=development
APP_ENV=development
'
$'deploy/.env.docker.production
# Production environment settings.
NODE_ENV=production
APP_ENV=production
'
$'deploy/.env.docker.staging
# Staging environment settings.
NODE_ENV=production
APP_ENV=staging
'
)

assets_scripts=""
target=""
assume_yes=0
force=0

die() {
  printf '%s\n' "$1" >&2
  exit 1
}

trim() {
  local value="$1"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "$value"
}

usage() {
  cat <<EOF
Initialize a monorepo once.

Create the root directories, Compose files, and tracked env templates.
Copy conventions ${assets_scripts_rel} into ${scripts_dir_name}/ without overwriting existing files.
Create each local env file from its tracked counterpart when that local file is missing.
Add local env entries to .gitignore.
When setup finishes, write MONOREPO_INIT=true next to this script.
A later run skips setup while that value is true.
Pass --force to run setup again. Existing files stay unchanged.

Usage:
  monorepo_setup.sh [--yes] [--force] [<monorepo-root>]

Options:
  --yes    Proceed without a confirmation prompt
  --force  Run setup even when MONOREPO_INIT=true
  --help   Show this help and exit

Defaults:
  monorepo-root  Current working directory

State file:
  <directory of this script>/${init_name}

Run from the monorepo root:
  <conventions>/scripts/monorepo_setup.sh
  <conventions>/scripts/monorepo_setup.sh --yes
  <conventions>/scripts/monorepo_setup.sh --force
EOF
}

parse_args() {
  local arg
  for arg in "$@"; do
    if [[ "$arg" == "--help" || "$arg" == "-h" ]]; then
      usage
      exit 0
    fi
  done

  while [[ $# -gt 0 ]]; do
    arg="$1"
    case "$arg" in
      --yes)
        assume_yes=1
        ;;
      --force)
        force=1
        ;;
      --)
        shift
        if [[ $# -gt 1 ]]; then
          die "Unexpected argument: $2"
        fi
        if [[ $# -eq 1 ]]; then
          target="$1"
        fi
        break
        ;;
      -*)
        die "Unknown option: $arg"
        ;;
      *)
        if [[ -n "$target" ]]; then
          die "Unexpected argument: $arg"
        fi
        target="$arg"
        ;;
    esac
    shift
  done

  if [[ -z "$target" ]]; then
    target="$(pwd)"
  fi
  if [[ ! -d "$target" ]]; then
    die "Monorepo root is not a directory: $target"
  fi
  target="$(cd "$target" && pwd)"
}

monorepo_init_is_true() {
  local line
  [[ -f "$init_file" ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    line="$(trim "$line")"
    if [[ "$line" == "MONOREPO_INIT=true" ]]; then
      return 0
    fi
  done < "$init_file"
  return 1
}

confirm_plan() {
  cat >&2 <<EOF
Target: ${target}
Planned actions:
  Create root directories, Compose files, and tracked env templates
  Copy scripts into ${scripts_dir_name}/ without overwriting existing files
  Create local env files from their tracked counterparts when those local files are missing
  Add local env entries to .gitignore
  Set MONOREPO_INIT=true in ${init_file}
Type 'yes' to confirm:
EOF
  if [[ "$assume_yes" -eq 1 ]]; then
    return 0
  fi
  local input
  if ! IFS= read -r input; then
    die "Confirmation required. Pass --yes to proceed."
  fi
  if [[ "$input" != "yes" ]]; then
    die "Aborted"
  fi
}

resolve_assets_scripts() {
  local assets_dir
  assets_dir="$(cd "${script_dir}/.." && pwd)/${assets_scripts_rel}"
  if [[ ! -d "$assets_dir" ]]; then
    die "Scripts directory not found: $assets_dir"
  fi
  assets_scripts="$(cd "$assets_dir" && pwd -P)"
}

write_file_if_missing() {
  local path="$1"
  if [[ -d "$path" ]]; then
    die "Expected a file but found a directory: $path"
  fi
  if [[ -e "$path" ]]; then
    cat >/dev/null
    return 0
  fi
  mkdir -p "$(dirname "$path")"
  cat > "$path"
}

# Write each configuration entry when its file is missing.
# The first line of an entry is the path relative to the monorepo root.
write_configured_files_if_missing() {
  local entry path_rel body
  for entry in "$@"; do
    path_rel="${entry%%$'\n'*}"
    body="${entry#*$'\n'}"
    write_file_if_missing "${target}/${path_rel}" <<<"${body%$'\n'}"
  done
}

create_directories_compose_and_templates() {
  local dir
  for dir in "${root_directories[@]}"; do
    mkdir -p "${target}/${dir}"
  done
  write_configured_files_if_missing "${compose_files[@]}"
  write_configured_files_if_missing "${env_files[@]}"
}

copy_tree_without_overwrite() {
  local source_dir="$1"
  local dest_dir="$2"
  local source_path relative dest_path
  mkdir -p "$dest_dir"
  while IFS= read -r -d '' source_path; do
    relative="${source_path#"${source_dir}/"}"
    dest_path="${dest_dir}/${relative}"
    if [[ -d "$dest_path" ]]; then
      die "Cannot copy a file onto a directory: $dest_path"
    fi
    if [[ -e "$dest_path" ]]; then
      continue
    fi
    mkdir -p "$(dirname "$dest_path")"
    cp -p "$source_path" "$dest_path"
  done < <(find "$source_dir" -type f -print0)
}

copy_file_if_missing() {
  local source="$1"
  local dest="$2"
  if [[ -d "$dest" ]]; then
    die "Expected a file but found a directory: $dest"
  fi
  if [[ -e "$dest" ]]; then
    return 0
  fi
  if [[ ! -f "$source" ]]; then
    die "Tracked env template not found: $source"
  fi
  mkdir -p "$(dirname "$dest")"
  cp -p "$source" "$dest"
}

create_local_env_files() {
  local entry path_rel
  for entry in "${env_files[@]}"; do
    path_rel="${entry%%$'\n'*}"
    copy_file_if_missing "${target}/${path_rel}" "${target}/${path_rel}${local_env_suffix}"
  done
}

ensure_trailing_newline() {
  local file="$1"
  local last
  [[ -s "$file" ]] || return 0
  last="$(tail -c 1 "$file" | od -An -tu1 | tr -d '[:space:]')"
  if [[ "$last" != "10" ]]; then
    printf '\n' >> "$file"
  fi
}

append_gitignore_line() {
  local file="$1"
  local line="$2"
  if grep -Fxq -- "$line" "$file"; then
    return 0
  fi
  ensure_trailing_newline "$file"
  printf '%s\n' "$line" >> "$file"
}

add_gitignore_entries() {
  local file="${target}/.gitignore"
  local entry
  if [[ -d "$file" ]]; then
    die "Expected a file but found a directory: $file"
  fi
  if [[ ! -e "$file" ]]; then
    printf '%s\n' "${gitignore_entries[@]}" > "$file"
    return 0
  fi
  for entry in "${gitignore_entries[@]}"; do
    append_gitignore_line "$file" "$entry"
  done
}

write_init_flag() {
  printf 'MONOREPO_INIT=true\n' > "$init_file"
}

main() {
  parse_args "$@"
  if [[ "$force" -eq 0 ]] && monorepo_init_is_true; then
    printf 'Setup skipped: monorepo is already initialized; pass --force to run setup again\n'
    exit 0
  fi
  resolve_assets_scripts
  confirm_plan
  create_directories_compose_and_templates
  copy_tree_without_overwrite "$assets_scripts" "${target}/${scripts_dir_name}"
  create_local_env_files
  add_gitignore_entries
  write_init_flag
  printf 'Monorepo setup complete: %s\n' "$target"
}

main "$@"
