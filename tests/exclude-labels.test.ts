import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExcludeLabels } from "../plugins/annetaan/scripts/pure/exclude-labels.ts";

const SETTINGS = `---
level: standard
runners:
  workflow-design: claude
  pj-planner: agy
express: true
merge-resolver: plugins/annetaan/scripts/ts.sh tests/merge-resolve.ts
exclude-labels: [wontfix, idea]
evaluated: 2026-12-07
review-by: 2027-03-07
---

## Why this level
`;

test("exclude-labels beside the keys of other readers gives its labels", () => {
  assert.deepEqual(parseExcludeLabels(SETTINGS), { excludeLabels: ["wontfix", "idea"] });
});

test("no file gives an empty list", () => {
  assert.deepEqual(parseExcludeLabels(null), { excludeLabels: [] });
});

test("front matter with no exclude-labels gives an empty list", () => {
  assert.deepEqual(parseExcludeLabels("---\n---\n\nNotes for people.\n"), { excludeLabels: [] });
  assert.deepEqual(parseExcludeLabels("---\nlevel: high\nexpress: true\n---\n"), {
    excludeLabels: [],
  });
});

test("exclude-labels reads plain, quoted and empty lists", () => {
  assert.deepEqual(parseExcludeLabels("---\nexclude-labels: [\"on hold\", 'later']\n---\n"), {
    excludeLabels: ["on hold", "later"],
  });
  assert.deepEqual(parseExcludeLabels("---\r\nexclude-labels: []\r\n---\r\n"), {
    excludeLabels: [],
  });
});

test("no front matter, a value that is not a list of label names, an indented list or a key given twice gives problems naming the settings file", () => {
  for (const text of [
    "exclude-labels: [wontfix]\n",
    "---\nexclude-labels: [wontfix]\n",
    "---\nexclude-labels: wontfix\n---\n",
    "---\nexclude-labels: [wontfix, [idea]]\n---\n",
    "---\nexclude-labels: [wontfix, ]\n---\n",
    "---\nexclude-labels:\n  - wontfix\n---\n",
    "---\nexclude-labels: [a]\nexclude-labels: [b]\n---\n",
  ]) {
    const parsed = parseExcludeLabels(text);
    assert.ok("problems" in parsed && parsed.problems.length > 0, text);
    for (const problem of parsed.problems) {
      assert.match(problem, /^\.claude\/annetaan-settings\.md[: ]/u, text);
    }
  }
});
