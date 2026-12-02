import { test } from "node:test";
import assert from "node:assert/strict";
import {
  endDecisionWait,
  parseDecisionWaitsComment,
  renderDecisionWaitsComment,
  startDecisionWait,
  summarizeDecisionWaits,
  tickTimeFromEdits,
  waitSeconds,
  type DecisionWaitEntry,
  type ProjectComments,
} from "../plugins/annetaan/scripts/pure/decision-waits.ts";
import { DECISION_WAITS, HANDOVER } from "../plugins/annetaan/scripts/pure/comment-markers.ts";

const at = (hour: number, minute = 0): string =>
  `2026-12-03T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`;

const open = `### D1. Retry?\n\n- [ ] Yes (recommended)\n  Adds it.\n- [ ] No\n  Leaves it.\n`;
const ticked = open.replace("- [ ] Yes", "- [x] Yes");

test("DECISION_WAITS starts with the pj-auto marker and differs from HANDOVER", () => {
  assert.equal(DECISION_WAITS, "**[pj-auto]** Decision waits");
  assert.notEqual(DECISION_WAITS, HANDOVER);
});

test("renderDecisionWaitsComment and parseDecisionWaitsComment round-trip open and closed waits", () => {
  const entries: readonly DecisionWaitEntry[] = [
    { issue: 7, start: at(1), end: at(2) },
    { issue: 9, start: at(3), end: null },
  ];
  const body = renderDecisionWaitsComment(entries);
  assert.equal(body, `**[pj-auto]** Decision waits\n\n- #7 ${at(1)}..${at(2)}\n- #9 ${at(3)}..\n`);
  assert.deepEqual(parseDecisionWaitsComment(body), entries);
  assert.equal(renderDecisionWaitsComment([]), "**[pj-auto]** Decision waits\n\n");
});

test("parseDecisionWaitsComment ignores another comment, prose, bad dates and an end before its start", () => {
  assert.deepEqual(parseDecisionWaitsComment(`${HANDOVER}\n\n- #7 ${at(1)}..${at(2)}\n`), []);
  const body = [
    DECISION_WAITS,
    "",
    "A human line.",
    `- #0 ${at(1)}..${at(2)}`,
    `- #7 2026-13-45T00:00:00Z..`,
    `- #8 ${at(5)}..${at(4)}`,
    `- #9 ${at(1)}..${at(2)} trailing`,
    `- #10 ${at(1)}..${at(1)}`,
    "",
  ].join("\n");
  assert.deepEqual(parseDecisionWaitsComment(body), [{ issue: 10, start: at(1), end: at(1) }]);
});

test("startDecisionWait appends an open wait and returns the same entries when one is open", () => {
  const closed: readonly DecisionWaitEntry[] = [{ issue: 7, start: at(1), end: at(2) }];
  const started = startDecisionWait(closed, 7, at(3));
  assert.deepEqual(started, [...closed, { issue: 7, start: at(3), end: null }]);
  assert.equal(startDecisionWait(started, 7, at(4)), started);
  assert.deepEqual(startDecisionWait(started, 8, at(4)).at(-1), {
    issue: 8,
    start: at(4),
    end: null,
  });
  assert.deepEqual(closed, [{ issue: 7, start: at(1), end: at(2) }]);
});

test("endDecisionWait closes the open wait of the issue, clamps to its start, and leaves closed ones", () => {
  const entries: readonly DecisionWaitEntry[] = [
    { issue: 7, start: at(1), end: at(2) },
    { issue: 8, start: at(3), end: null },
    { issue: 7, start: at(4), end: null },
  ];
  assert.deepEqual(endDecisionWait(entries, 7, at(5)), [
    entries[0],
    entries[1],
    { issue: 7, start: at(4), end: at(5) },
  ]);
  assert.deepEqual(endDecisionWait(entries, 8, at(2)), [
    entries[0],
    { issue: 8, start: at(3), end: at(3) },
    entries[2],
  ]);
  const done: readonly DecisionWaitEntry[] = [{ issue: 7, start: at(1), end: at(2) }];
  assert.equal(endDecisionWait(done, 7, at(5)), done);
  assert.equal(endDecisionWait(done, 9, at(5)), done);
});

test("tickTimeFromEdits sees a tick on an option whose text another decision already has ticked", () => {
  const decision = (n: number, mark: " " | "x"): string =>
    `### D${n}. Question ${n}?\n\n- [${mark}] Yes (recommended)\n  Adds it.\n- [ ] No\n  Leaves it.\n`;
  const body = (d1: " " | "x", d2: " " | "x"): string =>
    `## Decisions\n\n${decision(1, d1)}\n${decision(2, d2)}`;
  const edits = [
    { editedAt: at(3), diff: body("x", "x") },
    { editedAt: at(2), diff: body("x", " ") },
    { editedAt: at(0), diff: body(" ", " ") },
  ];
  assert.equal(tickTimeFromEdits(edits, at(1), "fallback"), at(3));
  const plain = (marks: readonly (" " | "x")[]): string =>
    marks.map((mark) => `- [${mark}] Same\n`).join("");
  assert.equal(
    tickTimeFromEdits(
      [
        { editedAt: at(3), diff: plain(["x", "x"]) },
        { editedAt: at(2), diff: plain(["x", " "]) },
      ],
      at(1),
      "fallback",
    ),
    at(3),
  );
});

test("tickTimeFromEdits takes the latest revision at or after the start that ticks a box", () => {
  const edits = [
    { editedAt: "2026-12-03T05:00:00Z", diff: `${ticked}\nA later prose edit.\n` },
    { editedAt: "2026-12-03T04:30:15.123Z", diff: ticked },
    { editedAt: "2026-12-03T04:00:00Z", diff: open },
    { editedAt: "2026-12-03T00:30:00Z", diff: ticked },
    { editedAt: "2026-12-03T00:00:00Z", diff: open },
  ];
  assert.equal(tickTimeFromEdits(edits, at(1), "fallback"), "2026-12-03T04:30:15Z");
  assert.equal(tickTimeFromEdits(edits, at(5, 1), "fallback"), "fallback");
  assert.equal(
    tickTimeFromEdits(
      [
        { editedAt: at(2), diff: null },
        { editedAt: at(3), diff: open },
      ],
      at(1),
      "fallback",
    ),
    "fallback",
  );
  assert.equal(tickTimeFromEdits([{ editedAt: at(2), diff: ticked }], at(1), "fallback"), at(2));
  assert.equal(tickTimeFromEdits([], at(1), "fallback"), "fallback");
});

const comment = (lines: readonly string[]): { readonly body: string } => ({
  body: `${DECISION_WAITS}\n\n${lines.join("\n")}\n`,
});

test("summarizeDecisionWaits keeps closed waits after since, counts open ones, and sorts by end", () => {
  const projects: readonly ProjectComments[] = [
    {
      number: 20,
      comments: [
        { body: `${HANDOVER}\n- #3 2026-11-01T00:00:00Z..2026-11-02T00:00:00Z` },
        comment([
          "- #21 2026-11-30T00:00:00Z..2026-11-30T23:00:00Z",
          "- #22 2026-12-01T00:00:00Z..2026-12-01T01:00:00Z",
          "- #23 2026-12-02T00:00:00Z..",
        ]),
      ],
    },
    {
      number: 10,
      comments: [comment(["- #11 2026-12-01T00:00:00Z..2026-12-01T00:30:00Z"])],
    },
    { number: 30, comments: [] },
  ];
  const all = summarizeDecisionWaits(projects, null);
  assert.deepEqual(
    all.waits.map((wait) => [wait.parent, wait.issue, wait.seconds]),
    [
      [20, 21, 82_800],
      [10, 11, 1800],
      [20, 22, 3600],
    ],
  );
  assert.deepEqual(
    [all.open, all.count, all.projects, all.totalSeconds, all.medianSeconds, all.meanSeconds],
    [1, 3, 2, 88_200, 3600, 29_400],
  );
  assert.equal(all.sampleNote, "only 3 waits; ten waits is not enough to compare two designs");
  const since = summarizeDecisionWaits(projects, "2026-11-30");
  assert.deepEqual(
    since.waits.map((wait) => wait.issue),
    [11, 22],
  );
  assert.deepEqual([since.open, since.projects, since.medianSeconds], [1, 2, 2700]);
});

test("summarizeDecisionWaits gives null averages with no wait and drops the note above ten", () => {
  const none = summarizeDecisionWaits([], null);
  assert.deepEqual(
    [none.count, none.totalSeconds, none.medianSeconds, none.meanSeconds, none.sampleNote],
    [0, 0, null, null, "only 0 waits; ten waits is not enough to compare two designs"],
  );
  const lines = (n: number): readonly string[] =>
    Array.from({ length: n }, (_, k) => `- #${k + 1} ${at(1)}..${at(2)}`);
  const one = summarizeDecisionWaits([{ number: 1, comments: [comment(lines(1))] }], null);
  assert.equal(one.sampleNote, "only 1 wait; ten waits is not enough to compare two designs");
  const ten = summarizeDecisionWaits([{ number: 1, comments: [comment(lines(10))] }], null);
  assert.equal(ten.sampleNote, "only 10 waits; ten waits is not enough to compare two designs");
  const eleven = summarizeDecisionWaits([{ number: 1, comments: [comment(lines(11))] }], null);
  assert.deepEqual([eleven.count, eleven.sampleNote, eleven.medianSeconds], [11, null, 3600]);
});

test("waitSeconds rounds to whole seconds and never goes below zero", () => {
  assert.equal(waitSeconds(at(1), at(2)), 3600);
  assert.equal(waitSeconds(at(2), at(1)), 0);
});
