import { test } from "node:test";
import assert from "node:assert/strict";
import { nulSplit, sortOut } from "../../plugins/annetaan/scripts/pure/include-rules.ts";

test("sortOut copies the matched ignored files not present, and names the matched ones the worktree does not ignore", () => {
  const found = sortOut({
    matched: new Set(["b", "a", "secret", "c"]),
    ignored: new Set(["a", "b", "c"]),
    present: new Set(["b"]),
  });
  assert.deepEqual(found, { copied: ["a", "c"], notIgnored: ["secret"] });
});

test("nulSplit drops empty pieces", () => {
  assert.deepEqual(nulSplit("a\0b\0\0"), ["a", "b"]);
});
