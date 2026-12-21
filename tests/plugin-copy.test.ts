import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ownVersion } from "../plugins/annetaan/scripts/plugin-copy.ts";

const tmp = mkdtempSync(join(tmpdir(), "plugin-copy-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const copyAt = (name: string, version: string): string => {
  const dir = join(tmp, name);
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(dir, ".claude-plugin/plugin.json"),
    JSON.stringify({ name: "annetaan", version }),
  );
  return dir;
};

test("ownVersion calls a copy in a directory named after its version released, and any other a working tree", () => {
  assert.deepEqual(ownVersion(copyAt("0.162.0", "0.162.0")), {
    version: "0.162.0",
    released: true,
  });
  for (const name of ["annetaan", "0.161.0"]) {
    assert.deepEqual(ownVersion(copyAt(name, "0.162.0")), { version: "0.162.0", released: false });
  }
});
