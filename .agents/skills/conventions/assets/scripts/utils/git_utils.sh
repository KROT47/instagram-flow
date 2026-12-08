cd "$(dirname "${BASH_SOURCE[0]}")"

. ./_init_globals.sh

cd -

# Returns package.json version in commit
getPackageVersionInCommit() {
  local COMMIT="$1"

  PACKAGE_JSON=$(git show $COMMIT:package.json)
  echo $PACKAGE_JSON | grep -oE '"version": "([^"]*)"' | sed 's/.*"\([^"]*\)".*/\1/'
}

# Returns package.json version in origin
getPackageVersionInOrigin() {
  local BRANCH_NAME="$1"

  if [ -z "$BRANCH_NAME" ]; then
    echo "ERROR: BRANCH_NAME not set in getPackageVersionInOrigin!"
    exit 1
  fi

  LAST_ORIGIN_COMMIT=$(git rev-parse origin/$BRANCH_NAME)
  echo $(getPackageVersionInCommit $LAST_ORIGIN_COMMIT)
}

# Returns package.json version
getPackageVersion() {
  CLOSEST_PACKAGE_JSON=$(getClosestPackageJsonPath)
  echo $(grep -oE '"version": "([^"]*)"' $CLOSEST_PACKAGE_JSON | sed 's/.*"\([^"]*\)".*/\1/')
}

getClosestPackageJsonPath() {
  local current_dir=$(pwd)
  while [[ "$current_dir" != "/" ]]; do
    if [[ -f "$current_dir/package.json" ]]; then
      echo "$current_dir/package.json"
      return 0
    fi
    current_dir=$(dirname "$current_dir")
  done
  echo "Error: package.json not found in any parent directory" >&2
  return 1
}
