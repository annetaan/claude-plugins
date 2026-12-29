import { test } from "node:test";
import assert from "node:assert/strict";
import { REQUIRED, reportOf, seenIn, type Seen } from "../../tools/drive-replay-decisions.ts";
import { statesOf } from "../../tools/drive-replay-state.ts";

const EVERY_ROW: readonly Seen[] = Object.entries(REQUIRED).flatMap(([decision, rows]) =>
  rows.map((row) => ({
    decision,
    row,
    input: null,
    model: "same",
    code: "same",
    source: { seed: "0x1", trace: 1 },
    step: 1,
    machine: "a",
  })),
);

const MISMATCH: Seen = {
  decision: "ClaimCheck",
  row: "lost to a rival",
  input: { issue: 2, assigned: new Map([["a", 4]]) },
  model: ["ClaimUndo"],
  code: ["ClaimDriving", "started"],
  source: { seed: "0x2f", trace: 12 },
  step: 45,
  machine: "b",
};

test("a replay with every row met and no mismatch passes", () => {
  const { text, passed } = reportOf({ traces: 3, seen: EVERY_ROW, rows: "required" });
  assert.equal(passed, true, text);
  assert.equal(
    text,
    `3 traces, ${EVERY_ROW.length} decisions compared, 0 mismatches, 0 missing rows\n`,
  );
});

test("a mismatch fails and prints where it is, the input, both answers and its replay", () => {
  const { text, passed } = reportOf({ traces: 1, seen: [MISMATCH], rows: "any" });
  assert.equal(passed, false);
  assert.equal(
    text,
    [
      "MISMATCH seed 0x2f, trace 12, step 45, machine b: ClaimCheck (lost to a rival)",
      '  input: {"issue":2,"assigned":{"a":4}}',
      '  model: ["ClaimUndo"]',
      '  code: ["ClaimDriving","started"]',
      "  Replay: bash tools/drive-replay.sh --seed=0x2f --trace=12",
      "1 trace, 1 decisions compared, 1 mismatches, 0 missing rows",
      "",
    ].join("\n"),
  );
});

test("a mismatch of a single trace replays by its seed alone", () => {
  const source = { seed: "0x2f", trace: null };
  const { text } = reportOf({ traces: 1, seen: [{ ...MISMATCH, source }], rows: "any" });
  assert.match(text, /^MISMATCH seed 0x2f, step 45,/mu);
  assert.match(text, /^ {2}Replay: bash tools\/drive-replay\.sh --seed=0x2f$/mu);
});

test("only the first 5 mismatches are printed in full, then the count of the rest", () => {
  const { text } = reportOf({ traces: 1, seen: Array(8).fill(MISMATCH), rows: "any" });
  assert.equal(text.match(/^MISMATCH /gmu)?.length, 5);
  assert.match(text, /^and 3 more mismatches$/mu);
});

test("a row no trace reached fails and is named", () => {
  const seen = EVERY_ROW.filter(
    ({ decision, row }) => decision !== "ClaimCheck" || row !== "lost to a rival",
  );
  const { text, passed } = reportOf({ traces: 1, seen, rows: "required" });
  assert.equal(passed, false);
  assert.match(text, /^MISSING ClaimCheck, lost to a rival: .*another seed or aim a trace/mu);
  assert.match(text, /1 missing rows$/mu);
  assert.equal(reportOf({ traces: 1, seen, rows: "any" }).passed, true);
});

const int = (value: number): unknown => ({ "#bigint": String(value) });
const set = (...items: readonly unknown[]): unknown => ({ "#set": items });
const map = (...pairs: readonly (readonly [unknown, unknown])[]): unknown => ({ "#map": pairs });
const of = (tag: string, value: unknown = { "#tup": [] }): unknown => ({ tag, value });

const heldByBoth = (assigned: { readonly a: number; readonly b: number }): unknown => ({
  open: true,
  assignees: set("a", "b"),
  assigned: map(["a", int(assigned.a)], ["b", int(assigned.b)], ["p", int(-1)]),
  doing: false,
  driving: false,
  ask: false,
  marked: true,
  cut: false,
  blocked: false,
  version: int(1),
});

const NO_SURVEY = {
  lock: {
    holder: { id: int(-1), login: "", updated: int(-1), version: int(0) },
    expiredIds: set(),
  },
  silent: map(),
  contested: map(),
  judged: set(),
  standings: map(),
  takenByHand: set(),
  stale: set(),
  free: int(2),
  deps: "pick",
  behind: false,
};

const stateAt = (issue: unknown, ops: readonly unknown[]): unknown => ({
  "mbt::actionTaken": "proceed",
  "mbt::nondetPicks": { login: of("Some", "a") },
  w: {
    issues: map([int(1), issue]),
    heartbeats: map(),
    stale: set(),
    tries: map(),
    lastRun: int(0),
    machines: map([
      "a",
      {
        phase: of("Ticking", { now: int(0), survey: NO_SURVEY, ops }),
        terminals: set(),
        version: int(1),
        label: int(1),
        depsVersion: int(1),
        starts: map(),
        counted: int(1),
      },
    ]),
  },
});

const CHECK = of("ClaimCheck", { issue: int(1), path: "free" });

const checked = (
  assigned: { readonly a: number; readonly b: number },
  answer: unknown,
): readonly Seen[] => {
  const issue = heldByBoth(assigned);
  return seenIn(
    { seed: "0x1", trace: null },
    statesOf({ states: [stateAt(issue, [CHECK]), stateAt(issue, [answer])] }),
  );
};

test("a step of a trace is decided again by the code, from the state before it", () => {
  const [lost, ...none] = checked({ a: 5, b: 3 }, of("ClaimUndo", int(1)));
  assert.deepEqual(none, []);
  assert.equal(lost?.row, "lost to a rival");
  assert.equal(lost?.step, 1);
  assert.deepEqual(lost?.model, ["ClaimUndo"]);
  assert.deepEqual(lost?.code, ["ClaimUndo"]);
});

test("a step the code decides otherwise is a mismatch", () => {
  const seen = checked({ a: 3, b: 5 }, of("ClaimUndo", int(1)));
  assert.deepEqual(seen[0]?.code, ["ClaimDriving", "started"]);
  assert.equal(reportOf({ traces: 1, seen, rows: "any" }).passed, false);
});

test("a case the model gained since the translation was written is named", () => {
  assert.throws(
    () => checked({ a: 3, b: 5 }, of("ClaimParked", int(1))),
    /no known case, but ClaimParked/u,
  );
});
