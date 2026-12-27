import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareVersions,
  versionOf,
  versionText,
} from "../../plugins/annetaan/scripts/pure/version.ts";
import { pluginVersionOf } from "../../plugins/drive-issues/scripts/pure/version.ts";

const MALFORMED = ["v0.1.0", "0.1", "0.1.0-beta", "", "0.1.0 and more", "0.1.0\n", "0.1.0.0"];

test("versionOf reads three integers and nothing else", () => {
  assert.deepEqual(versionOf("0.162.10"), [0, 162, 10]);
  for (const text of MALFORMED) {
    assert.equal(versionOf(text), null, JSON.stringify(text));
  }
});

test("compareVersions orders by number, part by part", () => {
  const sorted = [
    [0, 9, 0],
    [0, 10, 0],
    [0, 10, 2],
    [0, 10, 11],
    [1, 0, 0],
  ] as const;
  assert.deepEqual(sorted.toReversed().toSorted(compareVersions), sorted);
  assert.equal(compareVersions([0, 10, 0], [0, 10, 0]), 0);
});

test("pluginVersionOf reads back what versionText writes, and nothing else", () => {
  for (const [version, text] of [
    [{ version: "0.162.0", released: true }, "0.162.0"],
    [{ version: "0.162.0", released: false }, "0.162.0 (working tree)"],
  ] as const) {
    assert.equal(versionText(version), text);
    assert.deepEqual(pluginVersionOf(text), version);
  }
  for (const text of [...MALFORMED, "0.1 (working tree)", "0.1.0 (working tree) x", "unknown"]) {
    assert.equal(pluginVersionOf(text), null, JSON.stringify(text));
  }
});
