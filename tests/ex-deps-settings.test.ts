import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSettings } from "../plugins/annetaan/skills/ex-deps/scripts/pure/settings.ts";

test("no file gives an empty list", () => {
  assert.deepEqual(parseSettings(null), { excludeLabels: [] });
});

test("front matter with no exclude-labels gives an empty list", () => {
  assert.deepEqual(parseSettings("---\n---\n\nNotes for people.\n"), { excludeLabels: [] });
});

test("exclude-labels: [wontfix, idea] gives both labels", () => {
  assert.deepEqual(
    parseSettings("---\nexclude-labels: [wontfix, idea]\n---\n\nWhy we hold these.\n"),
    {
      excludeLabels: ["wontfix", "idea"],
    },
  );
  assert.deepEqual(parseSettings("---\nexclude-labels: [\"on hold\", 'later']\n---\n"), {
    excludeLabels: ["on hold", "later"],
  });
  assert.deepEqual(parseSettings("---\r\nexclude-labels: []\r\n---\r\n"), { excludeLabels: [] });
});

test("a file with no front matter, a key that is not a list of strings, or an unknown key gives problems", () => {
  for (const text of [
    "exclude-labels: [wontfix]\n",
    "---\nexclude-labels: [wontfix]\n",
    "---\nexclude-labels: wontfix\n---\n",
    "---\nexclude-labels: [wontfix, [idea]]\n---\n",
    "---\nexclude-labels: [wontfix, ]\n---\n",
    "---\nexclude-labels:\n  - wontfix\n---\n",
    "---\nexpress: true\n---\n",
    "---\nexclude-labels: [a]\nexclude-labels: [b]\n---\n",
  ]) {
    const parsed = parseSettings(text);
    assert.ok("problems" in parsed && parsed.problems.length > 0, text);
  }
});
