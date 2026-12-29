import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canWrite,
  DASHBOARD_LABELS,
  isMarked,
  placeOf,
} from "../../plugins/drive-issues/scripts/pure/issue-set.ts";

const REPOSITORY = "o/r";

const under = (labels: readonly string[], repository = REPOSITORY) => ({ repository, labels });

test("an issue is marked by auto in any letter case, or as a planned part of a marked issue in the same repository", () => {
  for (const [labels, parent, marked] of [
    [["auto"], null, true],
    [["bug", "Auto"], null, true],
    [["AUTO"], under([]), true],
    [[], null, false],
    [["automatic"], null, false],
    [["planned"], null, false],
    [["planned"], under(["auto"]), true],
    [["planned"], under(["bug", "Auto"]), true],
    [["planned"], under(["bug"]), false],
    [["planned"], under(["auto"], "else/where"), false],
    [["bug"], under(["auto"]), false],
    [[], under(["auto"]), false],
  ] as const) {
    assert.equal(
      isMarked({ labels, parent }, REPOSITORY),
      marked,
      JSON.stringify({ labels, parent }),
    );
  }
});

test("write, maintain and admin are write access, and nothing else is", () => {
  for (const [permission, writes] of [
    ["ADMIN", true],
    ["MAINTAIN", true],
    ["WRITE", true],
    ["TRIAGE", false],
    ["READ", false],
    ["", false],
  ] as const) {
    assert.equal(canWrite(permission), writes, permission);
  }
});

test("the set needs the mark and an author with write access, and no ask, decision, excluded or dashboard label beside them", () => {
  const consented = { marked: true, authorWrites: true };
  const free = { dashboard: false, hold: false };
  for (const [issue, place] of [
    [
      { labels: ["auto"], ...consented },
      { ...free, inSet: true },
    ],
    [
      { labels: ["auto"], marked: true, authorWrites: false },
      { ...free, inSet: false },
    ],
    [
      { labels: [], marked: false, authorWrites: true },
      { ...free, inSet: false },
    ],
    ...["ask", "decision", "later"].map(
      (label) =>
        [
          { labels: ["auto", label], ...consented },
          { dashboard: false, hold: true, inSet: false },
        ] as const,
    ),
    ...DASHBOARD_LABELS.map(
      (label) =>
        [
          { labels: ["auto", "ask", label], ...consented },
          { dashboard: true, hold: false, inSet: false },
        ] as const,
    ),
  ] as const) {
    assert.deepEqual(placeOf(issue, ["later"]), place, JSON.stringify(issue));
  }
});
