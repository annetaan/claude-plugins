import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEPS_LOCK_PREFIX,
  DEPS_MARKER,
  DEPS_RECORD,
  DESIGN_COMMENT,
  DRIVE_HEARTBEAT_PREFIX,
  DRIVE_MARKER,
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

test("MARKERS holds the ex-drive marker, and the heartbeat prefix starts with it", () => {
  assert.equal(DRIVE_MARKER, "**[ex-drive]**");
  assert.ok(MARKERS.includes(DRIVE_MARKER));
  assert.equal(DRIVE_HEARTBEAT_PREFIX, "**[ex-drive]** Machine: ");
  assert.equal(markerProblem("c.md", `${DRIVE_HEARTBEAT_PREFIX}me\n`), null);
});

test("the ex-deps lock prefix starts with the ex-deps marker", () => {
  assert.equal(DEPS_MARKER, "**[ex-deps]**");
  assert.equal(DEPS_LOCK_PREFIX, "**[ex-deps]** Lock: ");
  assert.equal(markerProblem("c.md", `${DEPS_LOCK_PREFIX}me\n`), null);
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
