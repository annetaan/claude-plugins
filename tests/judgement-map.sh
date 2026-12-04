#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN="${PLUGIN:-$ROOT/plugins/annetaan}"
SKILLS="${SKILLS:-$PLUGIN/skills}"
JUDGEMENT="$PLUGIN/shared/judgement.md"
TABLE_HEADING="Where each section applies"

fail() { echo "FAIL: $*" >&2; exit 1; }

[ -f "$JUDGEMENT" ] || fail "missing $JUDGEMENT"

column_files() {
  case "$1" in
    Design) echo "workflow/roles/design.md pj-plan/roles/plan.md pj-auto/roles/split.md pj-auto/roles/issue.md" ;;
    "Project review") echo "pj-auto/roles/review.md" ;;
    Implementation) echo "workflow/roles/work.md" ;;
    Review) echo "workflow/roles/review.md" ;;
    *) fail "the table has a column the test does not know: $1" ;;
  esac
}

trim() { sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'; }

TABLE="$(grep '^|' "$JUDGEMENT" | sed '1,2d')"
[ -n "$TABLE" ] || fail "judgement.md has no table under \"$TABLE_HEADING\""
HEADER="$(grep '^|' "$JUDGEMENT" | sed -n 1p)"

HEADINGS="$(grep '^## ' "$JUDGEMENT" | sed 's/^## //' | grep -vxF "$TABLE_HEADING" | sort)"
ROWS="$(printf '%s\n' "$TABLE" | awk -F'|' '{print $2}' | trim | sort)"
if [ "$HEADINGS" != "$ROWS" ]; then
  echo "headings of judgement.md (<) against rows of the table (>):" >&2
  diff <(printf '%s\n' "$HEADINGS") <(printf '%s\n' "$ROWS") >&2 || true
  fail "the sections of judgement.md and the first column of its table differ"
fi

field() { printf '%s\n' "$1" | awk -F'|' -v n="$2" '{print $n}' | trim; }

marked_in() {
  printf '%s\n' "$TABLE" | awk -F'|' -v n="$1" '{
    s = $2; c = $n
    gsub(/^[[:space:]]+|[[:space:]]+$/, "", s)
    gsub(/^[[:space:]]+|[[:space:]]+$/, "", c)
    if (c != "-") print s
  }'
}

pointers_in() {
  awk -v s="## $1" '$0 == s { on = 1; next } on && /^## / { exit } on { print }' "$JUDGEMENT" |
    { grep -o '\*\*[^*]*\*\*' || true; } | sed -e 's/^\*\*//' -e 's/\*\*$//' | sort -u
}

NCOLS="$(printf '%s\n' "$HEADER" | awk -F'|' '{print NF - 2}')"

COUNT=0
while IFS= read -r row; do
  section="$(field "$row" 2)"
  COUNT=$((COUNT + 1))
  i=2
  while [ "$i" -le "$NCOLS" ]; do
    column="$(field "$HEADER" $((i + 1)))"
    cell="$(field "$row" $((i + 1)))"
    [ -n "$cell" ] || fail "the row \"$section\" has an empty cell under $column"
    if [ "$cell" != "-" ]; then
      found=0
      for f in $(column_files "$column"); do
        [ -f "$SKILLS/$f" ] || fail "missing role file $f"
        if grep -qF "**$section**" "$SKILLS/$f"; then found=1; break; fi
      done
      if [ "$found" -eq 0 ]; then
        while IFS= read -r other; do
          [ "$other" != "$section" ] || continue
          if pointers_in "$other" | grep -qxF "$section"; then found=1; break; fi
        done <<<"$(marked_in $((i + 1)))"
      fi
      [ "$found" -eq 1 ] || fail "\"$section\" applies to $column, but neither a role file of that column nor a section marked in it cites **$section**"
    fi
    i=$((i + 1))
  done
done <<EOF
$TABLE
EOF

i=2
while [ "$i" -le "$NCOLS" ]; do
  column="$(field "$HEADER" $((i + 1)))"
  marked="$(marked_in $((i + 1)))"
  while IFS= read -r section; do
    while IFS= read -r target; do
      [ -n "$target" ] && [ "$target" != "$section" ] || continue
      printf '%s\n' "$HEADINGS" | grep -qxF "$target" || continue
      printf '%s\n' "$marked" | grep -qxF "$target" ||
        fail "\"$section\" applies to $column and points at **$target**, which $column leaves out"
    done <<<"$(pointers_in "$section")"
  done <<<"$marked"
  i=$((i + 1))
done

echo "ok: $COUNT sections mapped"
