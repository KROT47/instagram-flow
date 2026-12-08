#!/bin/bash

# Recursively removes empty directories starting from the project root.
#
# A directory is removed when it contains no files. After empty children are
# dropped, a parent that is left with no remaining files or directories is
# removed as well.
#
# Directories ignored by git (root and nested .gitignore, plus standard
# exclude files) are skipped and never descended into. Root dot directories are
# protected except .agents, .husky, .lnav, and .tms. .git is always skipped.

set -o pipefail

### ------------- START PREPARING ------------- ###
cd "$(dirname "${BASH_SOURCE[0]}")"

. ../utils/_init_globals.sh
### ------------- END PREPARING ------------- ###

usage() {
  cat <<EOF
Usage: $0 [--dry-run|-n]

Recursively drop empty directories from the project root.
Parents that contain only empty directories are dropped after their children.

Paths ignored by gitignore are left intact. .git is always skipped.
Root dot directories are preserved except .agents, .husky, .lnav, and .tms.
EOF
}

DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run | -n)
      DRY_RUN=1
      shift
      ;;
    --help | -h)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if ! git -C "$PROJECT_ROOT_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "This script must be run inside a git repository." >&2
  exit 1
fi

is_protected_path() {
  local path="$1"
  local relative="${path#"$PROJECT_ROOT_DIR"/}"

  if [[ "$path" == "$PROJECT_ROOT_DIR" ]]; then
    return 0
  fi

  case "/$relative/" in
    */.git/*) return 0 ;;
  esac

  case "${relative%%/*}" in
    .agents | .husky | .lnav | .tms) ;;
    .*) return 0 ;;
  esac

  git -C "$PROJECT_ROOT_DIR" check-ignore -q -- "$relative"
}

dir_is_empty() {
  local dir="$1"
  local child

  while IFS= read -r -d '' child; do
    if grep -qxF -- "$child" "$REMOVED_LIST"; then
      continue
    fi
    return 1
  done < <(find "$dir" -mindepth 1 -maxdepth 1 -print0)

  return 0
}

# Always skip .git. Other prune roots come from directories git already ignores,
# so find does not walk node_modules, build output, and similar trees.
prune_expr=(-name .git)

while IFS= read -r -d '' dir; do
  case "${dir##*/}" in
    .agents | .husky | .lnav | .tms) continue ;;
  esac
  prune_expr+=(-o -path "$dir")
done < <(find "$PROJECT_ROOT_DIR" -mindepth 1 -maxdepth 1 -type d -name '.*' -print0)

while IFS= read -r rel; do
  rel="${rel%/}"
  [[ -n "$rel" ]] || continue
  [[ -d "$PROJECT_ROOT_DIR/$rel" ]] || continue
  prune_expr+=(-o -path "$PROJECT_ROOT_DIR/$rel")
done < <(
  git -C "$PROJECT_ROOT_DIR" ls-files --others --ignored --exclude-standard --directory
)

REMOVED_LIST=$(mktemp)
trap 'rm -f "$REMOVED_LIST"' EXIT

removed_count=0

while IFS= read -r dir; do
  [[ -n "$dir" ]] || continue
  [[ -d "$dir" ]] || continue

  if ! dir_is_empty "$dir"; then
    continue
  fi

  if is_protected_path "$dir"; then
    continue
  fi

  relative="${dir#"$PROJECT_ROOT_DIR"/}"

  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] $relative"
  else
    if rmdir "$dir"; then
      echo "Removed $relative"
    else
      echo "Failed to remove $relative" >&2
      continue
    fi
  fi

  printf '%s\n' "$dir" >>"$REMOVED_LIST"
  removed_count=$((removed_count + 1))
done < <(
  find "$PROJECT_ROOT_DIR" \( "${prune_expr[@]}" \) -prune -o -type d -print |
    awk '{ print gsub(/\//, "/") "\t" $0 }' |
    sort -t$'\t' -k1,1nr |
    cut -f2-
)

if [[ "$removed_count" -eq 0 ]]; then
  echo "No empty directories found."
elif [[ "$DRY_RUN" -eq 1 ]]; then
  echo "Would remove $removed_count empty director$([[ "$removed_count" -eq 1 ]] && echo y || echo ies)."
else
  echo "Removed $removed_count empty director$([[ "$removed_count" -eq 1 ]] && echo y || echo ies)."
fi
