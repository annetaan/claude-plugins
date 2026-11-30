#!/usr/bin/env bash
set -u
shas=$(awk '$2 !~ /^0+$/ { print $2 }' | sort -u)
code=0
for sha in $shas; do
  dir=$(mktemp -d)
  git worktree add --quiet --detach "$dir" "$sha" || exit 1
  (cd "$dir" && bash tests/run.sh) || code=1
  git worktree remove --force "$dir"
  rm -rf "$dir"
done
exit "$code"
