import { writeFileSync } from "node:fs";
import { join } from "node:path";

export const noPullRequests = (bin: string): void => {
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
if [ "$1 $2" = "pr list" ]; then
  echo '[]'
  exit 0
fi
echo "fake gh: unexpected call: $*" >&2
exit 1
`,
    { mode: 0o755 },
  );
};
