#!/bin/bash

# Replaces all occurrences of OLD_STRING with NEW_STRING
# in all file and directory names deeply
# starting from project root
# excluding `node_modules` and folders starting from `.` like `.git`
#
# Only replaces when the string is a full string:
# - At the beginning of a filename/dirname
# - At the end of a filename/dirname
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

# Escape special characters in OLD for regex
OLD_ESCAPED=$(printf '%s\n' "$OLD" | sed -E 's/[\/&.$*+?()[\]^{}|]/\\&/g')
NEW_ESCAPED=$(printf '%s\n' "$NEW" | sed -E 's/[\/&.$*+?()[\]^{}|]/\\&/g')

find $PROJECT_ROOT_DIR -depth \
  \( -path './.github*' -o -not -path './.*' \) \
  -not -path './node_modules*' \
  -path "*$OLD*" \
  -exec bash -c '
    OLD_ESCAPED="$1"
    NEW_ESCAPED="$2"
    shift 2
    for path; do
      newpath=$(echo "$path" | sed -E "s/(^|[^[:alnum:]_])${OLD_ESCAPED}([^[:alnum:]_]|$)/\1${NEW_ESCAPED}\2/g")
      if [[ "$path" != "$newpath" ]]; then
        echo "Renaming: $path"
        echo "      to: $newpath"
        mv "$path" "$newpath"
      fi
    done
  ' bash "$OLD_ESCAPED" "$NEW_ESCAPED" {} +
