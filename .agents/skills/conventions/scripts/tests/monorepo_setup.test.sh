#!/bin/bash
# Check monorepo_setup.sh layout, skip flag, and no-overwrite rules.
# Run the script against temporary monorepos and compare files, status, and output.
# Exit 0 when every check passes. Print one line per check.
# Run from the conventions directory
#   ./scripts/tests/monorepo_setup.test.sh

set -euo pipefail

conventions_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source_script="${conventions_dir}/scripts/monorepo_setup.sh"
source_assets="${conventions_dir}/assets"
real_init_file="${conventions_dir}/scripts/.monorepo-init"
work="$(mktemp -d)"
stdout_file=""
stderr_file=""
status=0
failures=0

cleanup() {
  rm -rf "$work"
  if [[ -n "${stdout_file:-}" ]]; then
    rm -f "$stdout_file"
  fi
  if [[ -n "${stderr_file:-}" ]]; then
    rm -f "$stderr_file"
  fi
}
trap cleanup EXIT

pass() {
  printf 'PASS: %s\n' "$1"
}

fail() {
  printf 'FAIL: %s\n' "$1" >&2
  failures=$((failures + 1))
}

run() {
  if [[ -n "${stdout_file:-}" ]]; then
    rm -f "$stdout_file"
  fi
  if [[ -n "${stderr_file:-}" ]]; then
    rm -f "$stderr_file"
  fi
  stdout_file="$(mktemp)"
  stderr_file="$(mktemp)"
  set +e
  "$@" >"$stdout_file" 2>"$stderr_file"
  status=$?
  set -e
}

assert_status() {
  local expected="$1"
  local label="$2"
  if [[ "$status" -eq "$expected" ]]; then
    pass "$label"
  else
    fail "$label (status $status, expected $expected)"
    cat "$stderr_file" >&2
  fi
}

assert_stdout_has() {
  local label="$1"
  local text="$2"
  if grep -F -- "$text" "$stdout_file" >/dev/null; then
    pass "$label"
  else
    fail "$label"
    cat "$stdout_file" >&2
  fi
}

assert_stderr_has() {
  local label="$1"
  local text="$2"
  if grep -F -- "$text" "$stderr_file" >/dev/null; then
    pass "$label"
  else
    fail "$label"
    cat "$stderr_file" >&2
  fi
}

assert_file_equals() {
  local label="$1"
  local path="$2"
  local expected="$3"
  local actual_file
  actual_file="$(mktemp)"
  printf '%s' "$expected" > "$actual_file"
  if [[ -f "$path" ]] && cmp -s "$path" "$actual_file"; then
    pass "$label"
  else
    fail "$label"
    printf 'actual:\n' >&2
    cat "$path" >&2 || true
  fi
  rm -f "$actual_file"
}

stage_tool() {
  local root="$1"
  mkdir -p "${root}/conventions/scripts"
  cp "$source_script" "${root}/conventions/scripts/monorepo_setup.sh"
  chmod +x "${root}/conventions/scripts/monorepo_setup.sh"
  ln -s "$source_assets" "${root}/conventions/assets"
  printf '%s\n' "${root}/conventions/scripts/monorepo_setup.sh"
}

# --help from outside the repo, stdin closed, required settings unset.
help_dir="${work}/outside"
mkdir -p "$help_dir"
if [[ -f "$real_init_file" ]]; then
  real_init_before="$(cksum "$real_init_file")"
else
  real_init_before=""
fi
run bash -c 'cd "$1" && exec env -u NODE_ENV -u MONOREPO_INIT -u ENV "$2" --help' bash "$help_dir" "$source_script" <&-
assert_status 0 "help exits 0 with stdin closed"
assert_stdout_has "help prints usage" "Usage:"
assert_stdout_has "help names the script" "monorepo_setup.sh"
assert_stdout_has "help names --force" "--force"
if [[ -n "$real_init_before" ]]; then
  if [[ "$(cksum "$real_init_file")" == "$real_init_before" ]]; then
    pass "help leaves the real init file unchanged"
  else
    fail "help leaves the real init file unchanged"
  fi
elif [[ -e "$real_init_file" ]]; then
  fail "help does not create the real init file"
else
  pass "help does not create the real init file"
fi

# Unknown option and refused confirmation do no work.
tool_root="${work}/refuse"
tool="$(stage_tool "$tool_root")"
target="${work}/refuse-target"
mkdir -p "$target"
run env -u NODE_ENV -u MONOREPO_INIT "$tool" --nope "$target"
assert_status 1 "unknown option fails"
assert_stderr_has "unknown option names itself" "Unknown option: --nope"
if [[ ! -e "${tool_root}/conventions/scripts/.monorepo-init" && ! -d "${target}/apps" ]]; then
  pass "unknown option creates nothing"
else
  fail "unknown option creates nothing"
fi

run bash -c 'printf "no\n" | env -u NODE_ENV -u MONOREPO_INIT "$1" "$2"' bash "$tool" "$target"
assert_status 1 "refused confirmation fails"
assert_stderr_has "refusal reports aborted" "Aborted"
if [[ ! -e "${tool_root}/conventions/scripts/.monorepo-init" && ! -d "${target}/apps" ]]; then
  pass "refused confirmation creates nothing"
else
  fail "refused confirmation creates nothing"
fi

run bash -c 'printf "\n" | env -u NODE_ENV -u MONOREPO_INIT "$1" "$2"' bash "$tool" "$target"
assert_status 1 "empty confirmation fails"

# Fresh setup.
fresh_root="${work}/fresh"
fresh_tool="$(stage_tool "$fresh_root")"
fresh_target="${work}/fresh-target"
mkdir -p "$fresh_target"
run env -u NODE_ENV -u MONOREPO_INIT "$fresh_tool" --yes "$fresh_target" <&-
assert_status 0 "fresh setup exits 0"
assert_stdout_has "fresh setup reports completion" "Monorepo setup complete: ${fresh_target}"
assert_file_equals "tracked NODE_ENV stays empty" "${fresh_target}/.env.docker" "NODE_ENV=
"
assert_file_equals "local env file copies the tracked template" "${fresh_target}/.env.docker.local" "NODE_ENV=
"
assert_file_equals "gitignore has the local env entries" "${fresh_target}/.gitignore" "# local env files
.env.local
.env.local*
.env.*.local
"
for required in \
  apps \
  services \
  deploy/docker-compose.yml \
  deploy/docker-compose.dev.yml \
  deploy/docker-compose.prod.yml \
  deploy/docker-compose.staging.yml \
  deploy/.env.docker.common \
  deploy/.env.docker.common.local \
  deploy/.env.docker.development \
  deploy/.env.docker.development.local \
  deploy/.env.docker.production \
  deploy/.env.docker.production.local \
  deploy/.env.docker.staging \
  deploy/.env.docker.staging.local \
  scripts/deploy/compose.sh \
  scripts/utils/confirm.sh
do
  if [[ -e "${fresh_target}/${required}" ]]; then
    pass "creates ${required}"
  else
    fail "creates ${required}"
  fi
done
if [[ -d "${fresh_target}/apps" && -d "${fresh_target}/services" ]]; then
  pass "apps and services are directories"
else
  fail "apps and services are directories"
fi
assert_file_equals "init flag is true beside the script" "${fresh_root}/conventions/scripts/.monorepo-init" "MONOREPO_INIT=true
"
if [[ ! -e "${fresh_target}/.monorepo-init" ]]; then
  pass "init flag is not written in the monorepo root"
else
  fail "init flag is not written in the monorepo root"
fi
if cmp -s "${source_assets}/scripts/deploy/compose.sh" "${fresh_target}/scripts/deploy/compose.sh"; then
  pass "copies compose.sh unchanged"
else
  fail "copies compose.sh unchanged"
fi
if [[ -x "${fresh_target}/scripts/deploy/compose.sh" ]]; then
  pass "preserves compose.sh executable bit"
else
  fail "preserves compose.sh executable bit"
fi

# Second run skips and does not recreate or overwrite.
rm -f "${fresh_target}/deploy/docker-compose.dev.yml"
printf 'changed\n' > "${fresh_target}/.env.docker.local"
run env -u NODE_ENV -u MONOREPO_INIT "$fresh_tool" --yes "$fresh_target" <&-
assert_status 0 "second run exits 0"
assert_stdout_has "second run skips" "Setup skipped: monorepo is already initialized; pass --force to run setup again"
assert_file_equals "second run keeps the edited NODE_ENV file" "${fresh_target}/.env.docker.local" "changed
"
if [[ ! -e "${fresh_target}/deploy/docker-compose.dev.yml" ]]; then
  pass "second run does not recreate removed files"
else
  fail "second run does not recreate removed files"
fi

# --force runs setup again when MONOREPO_INIT=true and still does not overwrite existing files.
printf 'NODE_ENV=production\n' > "${fresh_target}/.env.docker.local"
run env -u NODE_ENV -u MONOREPO_INIT "$fresh_tool" --force --yes "$fresh_target" <&-
assert_status 0 "forced run exits 0"
assert_stdout_has "forced run completes" "Monorepo setup complete: ${fresh_target}"
assert_file_equals "forced run keeps an existing NODE_ENV value" "${fresh_target}/.env.docker.local" "NODE_ENV=production
"
if [[ -f "${fresh_target}/deploy/docker-compose.dev.yml" ]]; then
  pass "forced run recreates a removed compose file"
else
  fail "forced run recreates a removed compose file"
fi

# Existing files and an existing NODE_ENV value stay in place while missing files are added.
keep_root="${work}/keep"
keep_tool="$(stage_tool "$keep_root")"
keep_target="${work}/keep-target"
mkdir -p "${keep_target}/scripts/deploy" "${keep_target}/deploy"
printf 'KEEP COMPOSE\n' > "${keep_target}/scripts/deploy/compose.sh"
printf 'KEEP=1\nNODE_ENV=production\n' > "${keep_target}/.env.docker.local"
printf '# project\n' > "${keep_target}/.gitignore"
printf 'services: { legacy: {} }\n' > "${keep_target}/deploy/docker-compose.yml"
run env -u NODE_ENV -u MONOREPO_INIT "$keep_tool" --yes "$keep_target" <&-
assert_status 0 "partial setup exits 0"
assert_file_equals "existing compose.sh is not overwritten" "${keep_target}/scripts/deploy/compose.sh" "KEEP COMPOSE
"
assert_file_equals "existing NODE_ENV is not overwritten" "${keep_target}/.env.docker.local" "KEEP=1
NODE_ENV=production
"
assert_file_equals "existing compose file is not overwritten" "${keep_target}/deploy/docker-compose.yml" "services: { legacy: {} }
"
assert_file_equals "gitignore keeps existing lines and adds missing entries" "${keep_target}/.gitignore" "# project
# local env files
.env.local
.env.local*
.env.*.local
"
if cmp -s "${source_assets}/scripts/utils/confirm.sh" "${keep_target}/scripts/utils/confirm.sh"; then
  pass "copies scripts that were not already present"
else
  fail "copies scripts that were not already present"
fi

# An existing local env file stays in place when NODE_ENV is missing, empty, or quoted.
missing_root="${work}/missing-env"
missing_tool="$(stage_tool "$missing_root")"
missing_target="${work}/missing-env-target"
mkdir -p "$missing_target"
printf 'OTHER=1\n' > "${missing_target}/.env.docker.local"
run env -u NODE_ENV -u MONOREPO_INIT "$missing_tool" --yes "$missing_target" <&-
assert_status 0 "missing NODE_ENV setup exits 0"
assert_file_equals "missing NODE_ENV leaves the local env file unchanged" "${missing_target}/.env.docker.local" "OTHER=1
"

empty_root="${work}/empty-env"
empty_tool="$(stage_tool "$empty_root")"
empty_target="${work}/empty-env-target"
mkdir -p "$empty_target"
printf 'NODE_ENV=\nOTHER=1\n' > "${empty_target}/.env.docker.local"
run env -u NODE_ENV -u MONOREPO_INIT "$empty_tool" --yes "$empty_target" <&-
assert_status 0 "empty NODE_ENV setup exits 0"
assert_file_equals "empty NODE_ENV leaves the local env file unchanged" "${empty_target}/.env.docker.local" "NODE_ENV=
OTHER=1
"

quoted_root="${work}/quoted-env"
quoted_tool="$(stage_tool "$quoted_root")"
quoted_target="${work}/quoted-env-target"
mkdir -p "$quoted_target"
printf 'NODE_ENV="staging"\n' > "${quoted_target}/.env.docker.local"
run env -u NODE_ENV -u MONOREPO_INIT "$quoted_tool" --yes "$quoted_target" <&-
assert_status 0 "quoted NODE_ENV setup exits 0"
assert_file_equals "quoted NODE_ENV is left unchanged" "${quoted_target}/.env.docker.local" 'NODE_ENV="staging"
'

if [[ "$failures" -eq 0 ]]; then
  printf 'OK\n'
  exit 0
fi
printf '%s failed\n' "$failures" >&2
exit 1
