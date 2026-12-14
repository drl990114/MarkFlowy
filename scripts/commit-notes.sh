#!/usr/bin/env bash
set -euo pipefail

# Run locally with GIT_CLIFF_BIN pointing at git-cliff 2.14.2. CI runs on Ubuntu x64.
output=${1:?Expected an output path}
cliff=${GIT_CLIFF_BIN:-}
if [[ -z "$cliff" ]]; then
  temp=$(mktemp -d)
  trap 'rm -rf "$temp"' EXIT
  curl -fsSL --retry 3 --max-time 90 -o "$temp/cliff.tar.gz" \
    https://github.com/orhun/git-cliff/releases/download/v2.14.2/git-cliff-2.14.2-x86_64-unknown-linux-gnu.tar.gz
  echo "24f397c733add5390fdceee3a2088588ab0d5f944ce00d34cb7029b888cf2db4  $temp/cliff.tar.gz" | sha256sum --check -
  tar -xzf "$temp/cliff.tar.gz" -C "$temp" git-cliff-2.14.2/git-cliff
  cliff="$temp/git-cliff-2.14.2/git-cliff"
fi

# Use stable ancestors only, including all intermediate prereleases in the range.
previous=$(git tag --merged HEAD --no-contains HEAD --sort=-version:refname |
  awk '/^v[0-9]+\.[0-9]+\.[0-9]+$/ && !seen { print; seen=1 }')
export PREVIOUS_TAG="$previous"
args=(--no-exec --http-timeout 30 --config .github/cliff.toml --github-repo "${GITHUB_REPOSITORY:?}")
if [[ -n "$previous" ]]; then
  args+=("$previous..HEAD")
fi
if ! "$cliff" "${args[@]}" > "$output"; then
  echo '::warning::Retrying release notes offline without GitHub contributor metadata.'
  "$cliff" --offline "${args[@]}" > "$output"
fi
grep -q '^\*\*Full Changelog\*\*' "$output"
