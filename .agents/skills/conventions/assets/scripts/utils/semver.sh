# Checks if version1 is lower or equal to version2
semver_lte() {
  local version1="$1"
  local version2="$2"

  # Parse the major, minor, and patch components
  IFS='.' read -r v1_major v1_minor v1_patch <<<"$version1"
  IFS='.' read -r v2_major v2_minor v2_patch <<<"$version2"

  # Compare major versions
  if ((v1_major < v2_major)); then
    return 0
  elif ((v1_major > v2_major)); then
    return 1
  fi

  # Compare minor versions
  if ((v1_minor < v2_minor)); then
    return 0
  elif ((v1_minor > v2_minor)); then
    return 1
  fi

  # Compare patch versions
  if ((v1_patch <= v2_patch)); then
    return 0
  else
    return 1
  fi
}

# Checks if version1 is lower than version2
semver_lt() {
  local version1="$1"
  local version2="$2"

  if semver_lte "$version1" "$version2"; then
    if [ "$version1" = "$version2" ]; then
      return 1
    else
      return 0
    fi
  else
    return 1
  fi
}

# Checks if version1 is greater than version2
semver_gt() {
  local version1="$1"
  local version2="$2"

  if semver_lte "$version1" "$version2"; then
    return 1
  else
    return 0
  fi
}

# Checks if version1 is greater or equal to version2
semver_gte() {
  local version1="$1"
  local version2="$2"

  if semver_lte "$version1" "$version2"; then
    if [ "$version1" = "$version2" ]; then
      return 0
    else
      return 1
    fi
  else
    return 0
  fi
}
