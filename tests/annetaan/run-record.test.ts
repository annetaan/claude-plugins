import { test } from "node:test";
import assert from "node:assert/strict";
import { scopeState } from "../../plugins/annetaan/scripts/pure/review-file.ts";
import {
  beginFields,
  nextStep,
  parseRecord,
  runPull,
  designSessionOf,
  type BeginFlags,
  type IssueRun,
  type ListedPull,
  type PrRun,
  type RunRecord,
  type RunState,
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
  pullRequest: null,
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
    ...(["normal", "auto", "driven"] as const).flatMap((mode) =>
      (["issue", "pr"] as const).map((decisions): readonly [BeginFlags, RunRecord] => [
        { ...FROM_ISSUE, "--mode": mode, "--decisions": decisions },
        { ...ISSUE, mode, decisions },
      ]),
    ),
    ...(["normal", "auto"] as const).map((mode): readonly [BeginFlags, RunRecord] => [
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

test("parseRecord gives null for a mode of another name", () => {
  for (const record of [
    { ...ISSUE, mode: "auto", decisions: "issue" },
    { ...PR, mode: "auto" },
  ]) {
    assert.notEqual(parseRecord(JSON.stringify(record)), null);
    assert.equal(parseRecord(JSON.stringify({ ...record, mode: "quick" })), null);
  }
});

test("beginFields names the flags of the entry when one is missing or belongs to the other entry", () => {
  const issue = "begin --entry issue takes --issue, --mode and, unless --mode is ask, --decisions";
  const pr = "begin --entry pr takes --pr, --head and --mode normal or auto";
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

test("parseRecord reads the pullRequest of a run from an issue, null or a number with the commit it was recorded at", () => {
  const recorded = { number: 5, commit: START };
  assert.deepEqual(parsed(ISSUE, { pullRequest: null }), ISSUE);
  assert.deepEqual(parsed(ISSUE, { pullRequest: recorded }), { ...ISSUE, pullRequest: recorded });
  for (const value of [
    undefined,
    5,
    "5",
    [5, START],
    {},
    { number: 5 },
    { commit: START },
    { ...recorded, url: "https://github.com/o/r/pull/5" },
    { ...recorded, commit: "" },
    { ...recorded, commit: null },
    { ...recorded, number: 0 },
    { ...recorded, number: -1 },
    { ...recorded, number: 1.5 },
    { ...recorded, number: "5" },
  ]) {
    assert.equal(parsed(ISSUE, { pullRequest: value }), null, JSON.stringify(value));
  }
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

const DESIGNED: IssueRun = {
  ...ISSUE,
  designSession: { runner: "claude", conversationId: null },
};

const ASKED: IssueRun = { ...DESIGNED, mode: "ask", decisions: null };

const APPROVED =
  "# Round\n\n## Earlier findings\n\nNone.\n\n## New findings\n\nNone.\n\n## Verdict\n\napprove\n";

const HEAD_OID = "b93401cd2bfc1e8834e825ff78c2abe2162a151e";

const RECORDED = { number: 7, commit: HEAD_OID } as const;

const EARLIER = { number: 7, commit: START } as const;

const PUSHED: RunState = {
  branch: "feat",
  commit: HEAD_OID,
  progress: ["1234567 the change"],
  dirty: false,
  merging: false,
  pushed: true,
  delivered: null,
  tasks: ["the change"],
  fork: false,
  designed: true,
  files: {
    design: "/w/design.md",
    plan: "/w/plan.md",
    details: ["/w/detail/task-1.md"],
    merge: null,
    notApproved: null,
    log: "/w/log.md",
    decisions: null,
  },
  review: { "review/task-1-round-1.md": APPROVED },
};

const finishOf = (record: RunRecord, state: Partial<RunState> = {}) =>
  nextStep(record, { ...PUSHED, ...state });

test("nextStep of a run with no branch asks the open questions once the design, the plan and task 1's detail are there", () => {
  const unbranched = { branch: null, progress: [], pushed: false, review: {} };
  const files = { ...PUSHED.files, log: null };
  assert.equal(finishOf(DESIGNED, { ...unbranched, files }).next, "open-questions");
  assert.equal(
    finishOf(DESIGNED, { ...unbranched, files: { ...files, details: [] } }).next,
    "plan-file",
  );
});

test("nextStep goes to approaches with a fork and no design, and to design-file for a design that is missing or fails its lint", () => {
  const unbranched = { branch: null, progress: [], pushed: false, review: {} };
  const files = { ...PUSHED.files, log: null };
  const missing = { ...unbranched, designed: false, files: { ...files, design: null } };
  assert.equal(finishOf(DESIGNED, { ...missing, fork: true }).next, "approaches");
  assert.equal(finishOf(DESIGNED, missing).next, "design-file");
  assert.equal(
    finishOf(DESIGNED, { ...unbranched, files, fork: true, designed: false }).next,
    "design-file",
  );
  assert.equal(finishOf(ISSUE, { ...missing, fork: true }).next, "design");
});

test("nextStep of a pushed run from an issue is done only with its pull request and every decision at HEAD", () => {
  assert.deepEqual(
    [
      finishOf({ ...ASKED, pullRequest: null }).next,
      finishOf({ ...ASKED, pullRequest: RECORDED }).next,
      finishOf({ ...DESIGNED, pullRequest: RECORDED }, { delivered: null }).next,
      finishOf({ ...DESIGNED, pullRequest: RECORDED }, { delivered: START }).next,
      finishOf({ ...DESIGNED, pullRequest: RECORDED }, { delivered: HEAD_OID }).next,
    ],
    ["pull-request", "done", "decisions", "decisions", "done"],
  );
});

test("nextStep of a pushed commit the recorded pull request does not name is pull-request", () => {
  assert.equal(finishOf(DESIGNED, { delivered: HEAD_OID }).next, "pull-request");
  assert.equal(finishOf({ ...ASKED, pullRequest: EARLIER }).next, "pull-request");
  for (const delivered of [null, START]) {
    assert.equal(
      finishOf({ ...DESIGNED, pullRequest: EARLIER }, { delivered }).next,
      "pull-request",
      String(delivered),
    );
  }
});

test("nextStep keeps a run at its recorded commit in the finish once its branch is gone from origin", () => {
  const gone = { pushed: false };
  assert.equal(
    finishOf({ ...DESIGNED, pullRequest: RECORDED }, { ...gone, delivered: HEAD_OID }).next,
    "done",
  );
  assert.equal(finishOf({ ...ASKED, pullRequest: RECORDED }, gone).next, "done");
  assert.equal(finishOf({ ...DESIGNED, pullRequest: RECORDED }, gone).next, "decisions");
});

test("nextStep pushes a commit that follows a delivered run, whether its branch is behind on origin or gone", () => {
  const later = { pushed: false, delivered: START };
  assert.equal(finishOf({ ...DESIGNED, pullRequest: EARLIER }, later).next, "push");
  assert.equal(
    finishOf({ ...DESIGNED, pullRequest: EARLIER }, { ...later, delivered: null }).next,
    "push",
  );
  assert.equal(finishOf({ ...ASKED, pullRequest: EARLIER }, { pushed: false }).next, "push");
});

const pull = (number: number, changed: Partial<ListedPull> = {}): ListedPull => ({
  number,
  url: `https://github.com/o/r/pull/${number}`,
  state: "OPEN",
  headRefOid: START,
  isCrossRepository: false,
  ...changed,
});

test("runPull takes the open pull request, else one at HEAD, and never an older one or one from a fork", () => {
  const merged = pull(8, { state: "MERGED", headRefOid: HEAD_OID });
  const closed = pull(6, { state: "CLOSED" });
  const fork = pull(9, { headRefOid: HEAD_OID, isCrossRepository: true });
  assert.deepEqual(runPull([fork, merged, closed, pull(7)], HEAD_OID), pull(7));
  assert.deepEqual(runPull([fork, closed, merged], HEAD_OID), merged);
  assert.equal(runPull([closed], HEAD_OID), null);
  assert.equal(runPull([fork], HEAD_OID), null);
  assert.equal(runPull([], HEAD_OID), null);
});
