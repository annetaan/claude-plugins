#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
README="README.md"
MARKETPLACE=".claude-plugin/marketplace.json"

fail() { echo "FAIL: $*" >&2; exit 1; }

front() { awk -v k="$2" '/^---$/{n++; next} n==1 && index($0,k": ")==1 {print substr($0,length(k)+3); exit}' "$1"; }

entries() { sed -e 's/, /,/g' -e 's/ and /,/g' | tr ',' '\n'; }

cd "$ROOT"
links="$(grep -oE '\[[^]]*\]\([^)]*\)' "$README" | sed -E 's/^\[([^]]*)\].*/\1/' | entries)"
sources="$(jq -r '.plugins[] | .source' "$MARKETPLACE")"

for dir in plugins/*/; do
  dir="${dir%/}"
  grep -qxF "./$dir" <<<"$sources" || fail "$MARKETPLACE has no entry whose source is ./$dir"
done

while IFS=$'\t' read -r name source; do
  dir="${source#./}"
  [ -d "$dir" ] || fail "$MARKETPLACE: the source $source of $name does not exist"
  skills_dir="$dir/skills"
  plugin_readme="$dir/README.md"
  skills="$(git ls-files --cached --others --exclude-standard -- "$skills_dir" \
    | grep -E "^$skills_dir/[^/]+/SKILL\.md\$" | sort -u \
    | while read -r f; do if [ -f "$f" ]; then basename "$(dirname "$f")"; fi; done)"
  count="$(printf '%s' "$skills" | grep -c .)" || fail "no skill under $skills_dir"
  description="$(jq -r --arg name "$name" '.plugins[] | select(.name == $name) | .description' "$MARKETPLACE")"
  listed="$(sed -nE 's/.*(^|[.] )Skills: ([^.]*)[.]$/\2/p' <<<"$description" | entries)"
  [ -n "$listed" ] || fail "$MARKETPLACE: the description of $name does not end with the sentence Skills: <name>, <name>."
  headings="$(awk '/^```/{fence=!fence; next} fence{next} /^## /{inside=($0=="## Skills"); next} inside && /^### / {print substr($0,5)}' "$plugin_readme" | entries)"
  if [ "$count" -eq 1 ]; then counted="1 skill"; else counted="$count skills"; fi

  grep -qF "[$counted]($dir/README.md#skills)" "$README" || fail "$README does not give the count of $name as [$counted]($dir/README.md#skills)"

  for skill in $skills; do
    file="$skills_dir/$skill/SKILL.md"
    [ "$(front "$file" name)" = "$skill" ] || fail "$file has name '$(front "$file" name)', not $skill"
    grep -qF 'Use it only when' <<<"$(front "$file" description)" || fail "$file has a description without 'Use it only when'"
    grep -qxF "$skill" <<<"$links" || fail "$README links no text naming $skill"
    grep -qxF "$skill" <<<"$listed" || fail "$MARKETPLACE: the Skills: sentence of the $name description does not name $skill"
    grep -qxF "$skill" <<<"$headings" || fail "$plugin_readme has no ### heading under ## Skills naming $skill"
  done
  echo "ok: $name: $counted listed everywhere"
done < <(jq -r '.plugins[] | "\(.name)\t\(.source)"' "$MARKETPLACE")
