import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CUT_COMMENT,
  DESIGN_COMMENT,
  EXPLANATION,
  NOTHING_LEFT_COMMENT,
  STOP_COMMENT,
} from "../plugins/annetaan/scripts/pure/comment-markers.ts";
import * as drive from "../plugins/drive-issues/scripts/pure/comment-markers.ts";

const { DEPS_LOCK_PREFIX, DEPS_MARKER, DEPS_RECORD } = drive;
const { DRIVE_HEARTBEAT_PREFIX, DRIVE_MARKER, DRIVE_READY_PREFIX } = drive;

test("each comment a skill posts starts with the text its reader looks for", () => {
  assert.equal(DESIGN_COMMENT, "**[workflow]** Design");
  assert.equal(NOTHING_LEFT_COMMENT, "**[workflow]** Nothing left");
  assert.equal(CUT_COMMENT, "**[plan-issues]** Cut");
  assert.equal(STOP_COMMENT, "**[stopped]**");
  assert.equal(DEPS_RECORD, "**[ex-deps]** Dependencies");
  assert.equal(DEPS_LOCK_PREFIX, "**[ex-deps]** Lock: ");
  assert.equal(DRIVE_HEARTBEAT_PREFIX, "**[ex-drive]** Machine: ");
  assert.equal(DRIVE_READY_PREFIX, "**[ex-drive]** Ready: ");
});

test("the marker of a stopped run is the same in both plugins", () => {
  assert.equal(drive.STOP_COMMENT, STOP_COMMENT);
});

test("the Comments table of between-skills.md lists exactly the markers", () => {
  const text = readFileSync(
    join(import.meta.dirname, "../plugins/annetaan/shared/between-skills.md"),
    "utf8",
  );
  const listed = [...text.matchAll(/^\| `(\*\*\[[a-z-]+\]\*\*)` \|/gmu)].map((m) => m[1]);
  assert.deepEqual(listed, [
    "**[workflow]**",
    "**[plan-issues]**",
    STOP_COMMENT,
    DEPS_MARKER,
    EXPLANATION,
    DRIVE_MARKER,
  ]);
});
