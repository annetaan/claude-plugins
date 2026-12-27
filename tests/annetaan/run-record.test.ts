import { test } from "node:test";
import assert from "node:assert/strict";
import { scopeState } from "../../plugins/annetaan/scripts/pure/review-file.ts";
import {
  beginFields,
  parseRecord,
  designSessionOf,
  type BeginFlags,
  type IssueRun,
  type PrRun,
  type RunRecord,
} from "../../plugins/annetaan/scripts/pure/run-record.ts";

const START = "83ff391085338ee35a020c935cba23a2e57a17f8";

const PHASES = [{ phase: "design", start: "2026-12-25T11:06:00Z", end: null }] as const;

const ISSUE: IssueRun = {
  start: START,
  entry: "issue",
  base: "main",
  level: "high",
  source: "file",
  issue: 5,
  mode: "normal",
  decisions: "issue",
  designSession: null,
  phases: PHASES,
};

const PR: PrRun = {
  start: START,
  entry: "pr",
  base: "main",
  level: "high",
  source: "file",
  pr: 7,
  head: "feat/x",
  mode: "normal",
  phases: [],
};

const parsed = (
  record: RunRecord,
  changed: Readonly<Record<string, unknown>> = {},
): RunRecord | null => parseRecord(JSON.stringify({ ...record, ...changed }));

const COMMON = { "--base": "main", "--level": "high", "--source": "file" } as const;
const FROM_ISSUE = {
  ...COMMON,
  "--entry": "issue",
  "--issue": 5,
  "--pr": null,
  "--head": null,
} as const;
const FROM_PR = {
  ...COMMON,
  "--entry": "pr",
  "--issue": null,
  "--pr": 7,
  "--head": "feat/x",
  "--decisions": null,
} as const;

test("parseRecord reads back what beginFields gives for each entry and mode, nothing added or dropped", () => {
  const cases: readonly (readonly [BeginFlags, RunRecord])[] = [
    [
      { ...FROM_ISSUE, "--mode": "ask", "--decisions": null },
      { ...ISSUE, mode: "ask", decisions: null },
    ],
    ...(["normal", "express", "driven"] as const).flatMap((mode) =>
      (["issue", "pr"] as const).map((decisions): readonly [BeginFlags, RunRecord] => [
        { ...FROM_ISSUE, "--mode": mode, "--decisions": decisions },
        { ...ISSUE, mode, decisions },
      ]),
    ),
    ...(["normal", "express"] as const).map((mode): readonly [BeginFlags, RunRecord] => [
      { ...FROM_PR, "--mode": mode },
      { ...PR, mode },
    ]),
  ];
  for (const [flags, record] of cases) {
    const fields = beginFields(flags);
    assert.ok("value" in fields, JSON.stringify(flags));
    const begun = { start: START, ...fields.value, phases: record.phases };
    assert.deepEqual(begun, record);
    const text = JSON.stringify(begun);
    assert.equal(JSON.stringify(parseRecord(text)), text);
  }
});

test("beginFields names the flags of the entry when one is missing or belongs to the other entry", () => {
  const issue = "begin --entry issue takes --issue, --mode and, unless --mode is ask, --decisions";
  const pr = "begin --entry pr takes --pr, --head and --mode normal or express";
  const cases: readonly (readonly [BeginFlags, string])[] = [
    [{ ...FROM_ISSUE, "--mode": "normal", "--decisions": null }, issue],
    [{ ...FROM_ISSUE, "--mode": "ask", "--decisions": "pr" }, issue],
    [{ ...FROM_ISSUE, "--mode": "ask", "--decisions": null, "--issue": null }, issue],
    [{ ...FROM_ISSUE, "--mode": "ask", "--decisions": null, "--pr": 7 }, issue],
    [{ ...FROM_PR, "--mode": "driven" }, pr],
    [{ ...FROM_PR, "--mode": "normal", "--head": null }, pr],
    [{ ...FROM_PR, "--mode": "normal", "--issue": 5 }, pr],
    [{ ...FROM_PR, "--mode": "normal", "--decisions": "issue" }, pr],
  ];
  for (const [flags, problem] of cases) {
    assert.deepEqual(beginFields(flags), { problem }, JSON.stringify(flags));
  }
});

test("designSessionOf takes agy with an id that is not blank, or claude alone", () => {
  assert.deepEqual(designSessionOf("agy", "c-1"), {
    value: { runner: "agy", conversationId: "c-1" },
  });
  assert.deepEqual(designSessionOf("claude", null), {
    value: { runner: "claude", conversationId: null },
  });
  for (const [runner, id] of [
    ["agy", null],
    ["agy", "  "],
    ["claude", "c-1"],
  ] as const) {
    assert.deepEqual(designSessionOf(runner, id), {
      problem: "design-session needs agy <conversationId> or claude",
    });
  }
});

test("parseRecord reads back a record of every level and source", () => {
  for (const level of ["standard", "high"]) {
    for (const source of ["file", "override", "default"]) {
      assert.deepEqual(parsed(ISSUE, { level, source }), { ...ISSUE, level, source });
    }
  }
});

test("parseRecord returns null for a level or a source begin does not write", () => {
  assert.equal(parsed(ISSUE, { level: "low" }), null);
  assert.equal(parsed(ISSUE, { source: "guess" }), null);
  assert.equal(parsed(ISSUE, { level: 2 }), null);
  assert.equal(parsed(ISSUE, { source: null }), null);
});

test("parseRecord returns null for each key left out", () => {
  for (const record of [ISSUE, PR]) {
    for (const key of Object.keys(record)) {
      assert.equal(parsed(record, { [key]: undefined }), null, `${record.entry} without ${key}`);
    }
  }
});

test("parseRecord returns null for a key of the other entry, null included, and for an unknown key", () => {
  const cases: readonly (readonly [RunRecord, string, unknown])[] = [
    [ISSUE, "pr", 7],
    [ISSUE, "pr", null],
    [ISSUE, "head", "feat/x"],
    [ISSUE, "head", null],
    [ISSUE, "other", null],
    [PR, "issue", 5],
    [PR, "issue", null],
    [PR, "decisions", "issue"],
    [PR, "decisions", null],
    [PR, "designSession", { runner: "claude", conversationId: null }],
    [PR, "designSession", null],
    [PR, "other", null],
  ];
  for (const [record, key, value] of cases) {
    assert.equal(parsed(record, { [key]: value }), null, `${record.entry} with ${key}`);
  }
});

test("parseRecord returns null for an issue or a pr that is no positive integer, and for a head that is null", () => {
  for (const value of [0, -1, 1.5, "5", null]) {
    assert.equal(parsed(ISSUE, { issue: value }), null, `issue ${String(value)}`);
    assert.equal(parsed(PR, { pr: value }), null, `pr ${String(value)}`);
  }
  assert.equal(parsed(PR, { head: null }), null);
});

test("parseRecord returns null for the record that held every key of both entries", () => {
  assert.equal(parsed(ISSUE, { head: null, pr: null }), null);
  assert.equal(parsed(PR, { issue: null, decisions: null, designSession: null }), null);
});

test("the types refuse what parseRecord refuses", () => {
  // @ts-expect-error a level is standard or high
  const low: IssueRun = { ...ISSUE, level: "low" };
  // @ts-expect-error a pr run has no decisions
  const delivering: PrRun = { ...PR, decisions: "issue" };
  // @ts-expect-error an issue run in mode ask has no delivery
  const asking: IssueRun = { ...ISSUE, mode: "ask", decisions: "issue" };
  // @ts-expect-error an issue run in mode normal has a delivery
  const silent: IssueRun = { ...ISSUE, mode: "normal", decisions: null };
  // @ts-expect-error a pr run is never driven
  const driven: PrRun = { ...PR, mode: "driven" };
  for (const record of [low, delivering, asking, silent, driven]) {
    assert.equal(parsed(record), null, JSON.stringify(record));
  }
});

test("the types refuse a scope that is no task-<k> and not merge", () => {
  // @ts-expect-error a scope is task-<k> or merge
  assert.equal(scopeState({}, "work").round, 1);
});
