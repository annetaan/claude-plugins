import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEPS_RECORD,
  DESIGN_COMMENT,
  HANDOVER,
  MARKERS,
  markerProblem,
} from "../plugins/annetaan/scripts/pure/comment-markers.ts";

test("DESIGN_COMMENT is the workflow marker followed by Design, so markerProblem passes it", () => {
  assert.equal(DESIGN_COMMENT, "**[workflow]** Design");
  assert.equal(markerProblem("c.md", `${DESIGN_COMMENT}\n\n# Design\n`), null);
});

test("MARKERS holds the ex-deps marker, and DEPS_RECORD starts with it", () => {
  assert.ok(MARKERS.includes("**[ex-deps]**"));
  assert.ok(DEPS_RECORD.startsWith("**[ex-deps]** "));
  assert.equal(markerProblem("c.md", `${DEPS_RECORD}\n\nJudged: x\n`), null);
});

test("markerProblem passes a text that starts with each marker", () => {
  for (const marker of MARKERS) {
    assert.equal(markerProblem("c.md", `${marker} Resolved.\n`), null, marker);
  }
  assert.equal(markerProblem("c.md", `${HANDOVER}\n- a line\n`), null);
});

test("markerProblem names the file when no marker starts the text", () => {
  assert.equal(markerProblem("c.md", "No marker here.\n"), "c.md does not start with a marker");
  assert.equal(
    markerProblem("c.md", " **[pj-auto]** indented\n"),
    "c.md does not start with a marker",
  );
  assert.equal(markerProblem("c.md", ""), "c.md does not start with a marker");
});
