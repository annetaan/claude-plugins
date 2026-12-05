#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN="${PLUGIN:-$ROOT/plugins/annetaan}"
SKILLS="${SKILLS:-$PLUGIN/skills}"
JUDGEMENT="$PLUGIN/shared/judgement.md"
PREAMBLE="Reading this file"
LISTS="For design
For project review
For implementation
For review"

fail() { echo "FAIL: $*" >&2; exit 1; }

[ -f "$JUDGEMENT" ] || fail "missing $JUDGEMENT"

list_files() {
  case "$1" in
    "For design") echo "workflow/roles/design.md pj-plan/roles/plan.md pj-auto/roles/split.md pj-auto/roles/issue.md" ;;
    "For project review") echo "pj-auto/roles/review.md" ;;
    "For implementation") echo "workflow/roles/work.md" ;;
    "For review") echo "workflow/roles/review.md" ;;
    *) fail "judgement.md has a list the test does not know: $1" ;;
  esac
}

section() {
  awk -v s="## $1" '$0 == s { on = 1; next } on && /^## / { exit } on { print }' "$JUDGEMENT"
}

listed() {
  section "$1" | sed -n 's/^- \*\*\([^*]*\)\*\*:.*/\1/p'
}

pointers_in() {
  section "$1" | { grep -o '\*\*[^*]*\*\*' || true; } | sed -e 's/^\*\*//' -e 's/\*\*$//' | sort -u
}

ALL_HEADINGS="$(grep '^## ' "$JUDGEMENT" | sed 's/^## //')"
FOUND_LISTS="$(printf '%s\n' "$ALL_HEADINGS" | grep '^For ' || true)"
[ "$FOUND_LISTS" = "$LISTS" ] || fail "the lists of judgement.md are not: $(printf '%s' "$LISTS" | tr '\n' ',')"
printf '%s\n' "$ALL_HEADINGS" | grep -qxF "$PREAMBLE" || fail "judgement.md has no \"$PREAMBLE\" section"

HEADINGS="$(printf '%s\n' "$ALL_HEADINGS" | grep -vxF "$PREAMBLE" | grep -v '^For ' | sort)"
ENTRIES="$(while IFS= read -r list; do listed "$list"; done <<<"$LISTS" | sort -u)"
if [ "$HEADINGS" != "$ENTRIES" ]; then
  echo "sections of judgement.md (<) against the entries of its lists (>):" >&2
  diff <(printf '%s\n' "$HEADINGS") <(printf '%s\n' "$ENTRIES") >&2 || true
  fail "a section is in no list, or a list names no section"
fi

COUNT=0
while IFS= read -r list; do
  marked="$(listed "$list")"
  [ -n "$marked" ] || fail "\"$list\" names no section"
  while IFS= read -r entry; do
    COUNT=$((COUNT + 1))
    found=0
    for f in $(list_files "$list"); do
      [ -f "$SKILLS/$f" ] || fail "missing role file $f"
      if grep -qF "**$entry**" "$SKILLS/$f"; then found=1; break; fi
    done
    if [ "$found" -eq 0 ]; then
      while IFS= read -r other; do
        [ "$other" != "$entry" ] || continue
        if pointers_in "$other" | grep -qxF "$entry"; then found=1; break; fi
      done <<<"$marked"
    fi
    [ "$found" -eq 1 ] || fail "\"$list\" names \"$entry\", but neither a role file of that list nor a section it names cites **$entry**"
    while IFS= read -r target; do
      [ -n "$target" ] && [ "$target" != "$entry" ] || continue
      printf '%s\n' "$HEADINGS" | grep -qxF "$target" || continue
      printf '%s\n' "$marked" | grep -qxF "$target" ||
        fail "\"$list\" names \"$entry\", which points at **$target**, which \"$list\" leaves out"
    done <<<"$(pointers_in "$entry")"
  done <<<"$marked"
done <<<"$LISTS"

echo "ok: $COUNT entries mapped"
