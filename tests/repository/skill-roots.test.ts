import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionText } from "../../tools/skill-roots.ts";

const GUIDE = [
  "# Guide",
  "",
  "## `Part`  one",
  "",
  "Part text.",
  "",
  "### Deeper",
  "",
  "Deeper text.",
  "",
  "## Other",
  "",
  "```",
  "## Fenced",
  "```",
  "",
].join("\n");

test("sectionText runs from the heading to the next heading of its level or higher", () => {
  assert.equal(
    sectionText(GUIDE, "Part one"),
    "## `Part`  one\n\nPart text.\n\n### Deeper\n\nDeeper text.\n",
  );
  assert.equal(sectionText(GUIDE, "Deeper"), "### Deeper\n\nDeeper text.\n");
  assert.equal(sectionText(GUIDE, "`Other`"), GUIDE.slice(GUIDE.indexOf("## Other")));
  assert.equal(sectionText(GUIDE, "Fenced"), null);
  assert.equal(sectionText(GUIDE, "Nothing"), null);
});
