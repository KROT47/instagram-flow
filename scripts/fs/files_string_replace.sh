#!/bin/bash

# Replaces all occurrences of OLD_STRING with NEW_STRING
# deeply in all files contents
# starting from project root
# excluding `node_modules` and folders starting from `.` like `.git`
#
# Only replaces when the string is a full string:
# - At the beginning of a line
# - At the end of a line
# - Surrounded by non-word characters

### ------------- START PREPARING ------------- ###
cd "$(dirname "${BASH_SOURCE[0]}")"

. ../utils/_init_globals.sh
### ------------- END PREPARING ------------- ###

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 OLD_STRING NEW_STRING"
  exit 1
fi

OLD=$1
NEW=$2

if [[ "$OLD" == "$NEW" ]]; then
  exit 0
fi

# Platform-specific sed command with -E for extended regex support
if [[ "$OSTYPE" == "darwin"* ]]; then
  SED_CMD=(sed -E -i '')
else
  SED_CMD=(sed -E -i)
fi

# Escape $OLD and $NEW for regexp
# More comprehensive escaping for special regex characters
# Using sed -E for the escaping as well
OLD_ESCAPED=$(printf '%s\n' "$OLD" | sed -E 's/[\/&.$*+?()[\]^{}|]/\\&/g')
NEW_ESCAPED=$(printf '%s\n' "$NEW" | sed -E 's/[\/&.$*+?()[\]^{}|]/\\&/g')

# Grep first to get only files that contain the OLD string
# Exclude hidden directories and node_modules
grep -rl \
  --exclude=".env*" \
  --exclude="child-keywords.txt" \
  --exclude="rename_project_to_tms.sh" \
  --exclude="rename_project.sh" \
  --exclude-dir=".*" \
  --exclude-dir="scripts/fs" \
  --exclude-dir="scripts/utils" \
  --exclude-dir="node_modules" \
  --binary-files=without-match "$OLD" $PROJECT_ROOT_DIR |
  while IFS= read -r file; do
    # Use the pattern (^|[^\w])OLD_ESCAPED([^\w]|$) to match full strings only
    # \1 and \2 preserve the non-word characters or line boundaries in the replacement
    "${SED_CMD[@]}" "s/(^|[^[:alnum:]_])${OLD_ESCAPED}([^[:alnum:]_]|$)/\1${NEW_ESCAPED}\2/g" "$file"
  done
