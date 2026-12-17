#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

for name in $(compgen -e); do
  case "$name" in GIT_*) unset "$name" ;; esac
done

for tool in tsc oxlint tsgolint oxfmt quint; do
  if [ ! -x "$ROOT/node_modules/.bin/$tool" ]; then
    (cd "$ROOT" && pnpm install --frozen-lockfile --prefer-offline) >&2
    break
  fi
done

exec "$ROOT/plugins/annetaan/scripts/ts.sh" "$ROOT/tests/run.ts" "$@"
