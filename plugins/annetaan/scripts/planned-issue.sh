#!/usr/bin/env bash
exec "$(dirname "${BASH_SOURCE[0]}")/ts.sh" "$(dirname "${BASH_SOURCE[0]}")/planned-issue.ts" "$@"
