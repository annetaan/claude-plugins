import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOrderSettings } from "../plugins/annetaan/scripts/pure/order-settings.ts";

const SETTINGS = `---
level: standard
runners:
  workflow-design: claude
  issue-planner: agy
express: true
merge-resolver: plugins/annetaan/scripts/ts.sh tests/merge-resolve.ts
merge-resolver-files: [plugins/*/.claude-plugin/plugin.json, package-lock.json]
exclude-labels: [wontfix, idea]
evaluated: 2026-12-07
review-by: 2027-03-07
---

## Why this level
`;

const NONE = { excludeLabels: [], settledFiles: [] };

const KEYS = [
  { key: "exclude-labels", field: "excludeLabels" },
  { key: "merge-resolver-files", field: "settledFiles" },
] as const;

test("both keys beside the keys of other readers give their lists", () => {
  assert.deepEqual(parseOrderSettings(SETTINGS), {
    excludeLabels: ["wontfix", "idea"],
    settledFiles: ["plugins/*/.claude-plugin/plugin.json", "package-lock.json"],
  });
});

test("no file gives empty lists", () => {
  assert.deepEqual(parseOrderSettings(null), NONE);
});

test("front matter with neither key gives empty lists", () => {
  assert.deepEqual(parseOrderSettings("---\n---\n\nNotes for people.\n"), NONE);
  assert.deepEqual(
    parseOrderSettings("---\nlevel: high\nexpress: true\nmerge-resolver: bash x.sh\n---\n"),
    NONE,
  );
});

for (const { key, field } of KEYS) {
  test(`${key} reads plain, quoted and empty lists, and leaves the other list empty`, () => {
    assert.deepEqual(parseOrderSettings(`---\n${key}: [a, "on hold", 'later']\n---\n`), {
      ...NONE,
      [field]: ["a", "on hold", "later"],
    });
    assert.deepEqual(parseOrderSettings(`---\r\n${key}: []\r\n---\r\n`), NONE);
  });

  test(`no front matter, a value of ${key} that is not a list, an empty item, an indented list or the key given twice gives one problem naming the settings file`, () => {
    for (const text of [
      `${key}: [a]\n`,
      `---\n${key}: [a]\n`,
      `---\n${key}: a\n---\n`,
      `---\n${key}: [a, [b]]\n---\n`,
      `---\n${key}: [a, ]\n---\n`,
      `---\n${key}: [a, ""]\n---\n`,
      `---\n${key}:\n  - a\n---\n`,
      `---\n${key}: [a]\n${key}: [b]\n---\n`,
    ]) {
      const parsed = parseOrderSettings(text);
      assert.ok("problems" in parsed, text);
      assert.equal(parsed.problems.length, 1, text);
      assert.match(parsed.problems[0] ?? "", /^\.claude\/annetaan-settings\.md[: ]/u, text);
    }
  });
}

test("a problem in each key gives both problems", () => {
  assert.deepEqual(
    parseOrderSettings(
      "---\nexclude-labels: idea\nmerge-resolver-files: [a]\nmerge-resolver-files: [b]\n---\n",
    ),
    {
      problems: [
        ".claude/annetaan-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]",
        ".claude/annetaan-settings.md: merge-resolver-files is given twice",
      ],
    },
  );
  assert.deepEqual(parseOrderSettings("---\nmerge-resolver-files: a.json\n---\n"), {
    problems: [
      ".claude/annetaan-settings.md: merge-resolver-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]",
    ],
  });
});

test("a bad drive-runs is no problem here, because only a new drive reads the key", () => {
  assert.deepEqual(parseOrderSettings("---\nexclude-labels: [idea]\ndrive-runs: x\n---\n"), {
    excludeLabels: ["idea"],
    settledFiles: [],
  });
});
