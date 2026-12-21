import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  frontMatter,
  mergeResolver,
  SETTINGS_PATH,
} from "../plugins/annetaan/scripts/pure/settings-file.ts";
import { conflictingFiles } from "../plugins/annetaan/scripts/pure/deps-graph.ts";
import { parseLevelFile } from "../plugins/annetaan/scripts/pure/level-file.ts";
import { parseOrderSettings } from "../plugins/annetaan/scripts/pure/order-settings.ts";
import { kindOf } from "./settled-kinds.ts";

const ROOT = join(import.meta.dirname, "..");

test("frontMatter gives one entry per top-level line, its indented lines kept with it", () => {
  assert.deepEqual(
    frontMatter(
      "---\nlevel: high\nrunners:\n  workflow-design: claude\n\n  issue-planner: agy\nnotes\nempty:\n---\n\nBody: text\n",
    ),
    [
      { key: "level", value: "high", lines: ["level: high"] },
      {
        key: "runners",
        value: "",
        lines: ["runners:", "  workflow-design: claude", "  issue-planner: agy"],
      },
      { key: "notes", value: "", lines: ["notes"] },
      { key: "empty", value: "", lines: ["empty:"] },
    ],
  );
  assert.deepEqual(frontMatter("---\r\nkey: a: b\r\n---\r\n"), [
    { key: "key", value: "a: b", lines: ["key: a: b"] },
  ]);
  assert.deepEqual(frontMatter("---\n---\n"), []);
});

test("frontMatter gives null with no front matter between two --- lines", () => {
  for (const text of ["", "level: high\n", "---\nlevel: high\n", "text\n---\nlevel: high\n---\n"]) {
    assert.equal(frontMatter(text), null, text);
  }
});

test("mergeResolver gives the trimmed value, and null with no file, no front matter, no key or an empty value", () => {
  assert.equal(mergeResolver("---\nmerge-resolver:  bash x.sh \n---\n"), "bash x.sh");
  for (const text of [
    null,
    "merge-resolver: bash x.sh\n",
    "---\nlevel: high\n---\n",
    "---\nmerge-resolver:\n---\n",
  ]) {
    assert.equal(mergeResolver(text), null, String(text));
  }
});

test("this repository's settings file names its merge resolver and stays a valid level file", () => {
  const text = readFileSync(join(ROOT, SETTINGS_PATH), "utf8");
  assert.equal(mergeResolver(text), "plugins/annetaan/scripts/ts.sh tests/merge-resolve.ts");
  const parsed = parseLevelFile(text);
  assert.deepEqual(
    [parsed.invalid, "level" in parsed && parsed.level, "express" in parsed && parsed.express],
    [null, "standard", true],
  );
});

test("this repository's merge-resolver-files names exactly the files the merge resolver settles", () => {
  const settings = parseOrderSettings(readFileSync(join(ROOT, SETTINGS_PATH), "utf8"));
  assert.ok("settledFiles" in settings, JSON.stringify(settings));
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  const paths = listed.stdout.split("\0").filter((path) => path !== "");
  const settled = paths.filter((path) => {
    const files = [{ path, kind: "wide" }] as const;
    return conflictingFiles(files, files, settings.settledFiles).length === 0;
  });
  assert.ok(settled.length > 0);
  assert.deepEqual(
    settled,
    paths.filter((path) => kindOf(path) !== null),
  );
});
