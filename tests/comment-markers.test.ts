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
import {
  DEPS_DASHBOARD_LABEL,
  DRIVE_DASHBOARD_LABEL,
  QUEUE_DASHBOARD_LABEL,
} from "../plugins/drive-issues/scripts/open-issues.ts";
import { LABELS } from "../plugins/drive-issues/scripts/pure/labels.ts";
import * as drive from "../plugins/drive-issues/scripts/pure/comment-markers.ts";

const { DEPS_LOCK_PREFIX, DEPS_MARKER, DEPS_RECORD } = drive;
const { DRIVE_HEARTBEAT_PREFIX, DRIVE_MARKER, DRIVE_READY_PREFIX } = drive;

test("each comment a skill posts starts with the text its reader looks for", () => {
  assert.equal(DESIGN_COMMENT, "**[workflow]** Design");
  assert.equal(NOTHING_LEFT_COMMENT, "**[workflow]** Nothing left");
  assert.equal(CUT_COMMENT, "**[plan-issues]** Cut");
  assert.equal(STOP_COMMENT, "**[stopped]**");
  assert.equal(DEPS_RECORD, "**[deps]** Dependencies");
  assert.equal(DEPS_LOCK_PREFIX, "**[deps]** Lock: ");
  assert.equal(DRIVE_HEARTBEAT_PREFIX, "**[drive]** Machine: ");
  assert.equal(DRIVE_READY_PREFIX, "**[drive]** Ready: ");
});

test("the marker of a stopped run is the same in both plugins", () => {
  assert.equal(drive.STOP_COMMENT, STOP_COMMENT);
});

const sectionOf = (path: string, heading: string): string => {
  const text = readFileSync(join(import.meta.dirname, "../plugins", path), "utf8");
  const [, section] = text.split(`\n## ${heading}\n`);
  assert.ok(section !== undefined, `${path} has no section ${heading}`);
  return section.split("\n## ")[0] ?? "";
};

const markersIn = (section: string): readonly (string | undefined)[] =>
  [...section.matchAll(/^\| `(\*\*\[[a-z-]+\]\*\*)` \|/gmu)].map(([, marker]) => marker);

test("the Comments table of between-skills.md lists exactly the markers of annetaan", () => {
  assert.deepEqual(markersIn(sectionOf("annetaan/shared/between-skills.md", "Comments")), [
    "**[workflow]**",
    "**[plan-issues]**",
    STOP_COMMENT,
    EXPLANATION,
  ]);
});

const WRITTEN = sectionOf("drive-issues/README.md", "What it writes on GitHub");

test("the README of drive-issues lists exactly the markers of drive and deps", () => {
  assert.deepEqual(markersIn(WRITTEN), [DRIVE_MARKER, DEPS_MARKER]);
});

test("the README of drive-issues lists its labels, driving and ask as GitHub describes them", () => {
  const rows = new Map(
    [...WRITTEN.matchAll(/^\| `([a-z-]+)` \| (.+) \|$/gmu)].map(([, name, text]) => [name, text]),
  );
  assert.deepEqual(
    [...rows.keys()],
    [...Object.keys(LABELS), DRIVE_DASHBOARD_LABEL, QUEUE_DASHBOARD_LABEL, DEPS_DASHBOARD_LABEL],
  );
  for (const [name, [, description]] of Object.entries(LABELS)) {
    assert.equal(rows.get(name), description, name);
  }
});
