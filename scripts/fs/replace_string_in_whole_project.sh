#!/bin/bash

# Script to replace a string in whole project in:
# - file names
# - directory names
# - file contents
#
# Usage: ./replace_string_in_whole_project.sh [OLD] [NEW]
#   If OLD and NEW are provided as arguments, they will be used directly.
#   Otherwise, the script will prompt for them interactively.

### ------------- START PREPARING ------------- ###
cd "$(dirname "${BASH_SOURCE[0]}")"

. ../utils/_init_globals.sh
### ------------- END PREPARING ------------- ###

echo "Rename directories and files deeply with contents"

# Check if arguments are provided
if [ $# -eq 2 ]; then
  # Use command-line arguments
  OLD="$1"
  NEW="$2"
else
  # Prompt the user for OLD and NEW strings
  read -p "Enter the string to replace (OLD): " OLD
  read -p "Enter the new string (NEW): " NEW
fi

# Confirmation prompt
echo "Replacing all occurrences of '$OLD' with '$NEW' in whole project..."
read -p "Are you sure? (y/N): " CONFIRM

if [[ "$CONFIRM" != "y" && "$CONFIRM" != "Y" ]]; then
  echo "Aborted."
  exit 0
fi

# Run the rename script with the provided inputs
./rename_dirs_files.sh "$OLD" "$NEW"
./files_string_replace.sh "$OLD" "$NEW"
