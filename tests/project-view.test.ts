import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type IssueRecord,
  type IssueView,
  type ParentView,
  type Project,
  type SubIssueNode,
  findCycle,
  fingerprint,
  issueRecords,
  nextStep,
  orderGraph,
  runOrder,
  stopWhy,
  walkOrder,
} from "../plugins/annetaan/scripts/pure/project-view.ts";
import type { SplitView } from "../plugins/annetaan/scripts/pure/split-proposal.ts";

const issue = (number: number, extra: Partial<IssueView> = {}): IssueView => ({
  number,
  title: `Task ${number}`,
  url: `https://github.com/o/r/issues/${number}`,
  wantedTitle: `Task ${number}`,
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  labels: ["ready"],
  blockedBy: [],
  blocking: [],
  stub: false,
  leftBroken: [],
  designPaths: [],
  decisions: { total: 0, settled: 0, open: 0, contradictory: 0 },
  lint: { ok: true, reasons: [] },
  pr: null,
  workable: true,
  ...extra,
});

const parent = (extra: Partial<ParentView> = {}): ParentView => ({
  number: 1,
  title: "Project",
  url: "https://github.com/o/r/issues/1",
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  labels: ["project"],
  base: "pj/1",
  from: "main",
  baseExists: true,
  merged: false,
  projectPr: null,
  waitsOn: [],
  waitedOnBy: [],
  startable: false,
  split: null,
  order: [2],
  orderCheck: { ok: true, unknown: [], duplicate: [], early: [], missing: [] },
  runOrder: [2],
  stopAt: null,
  waiting: [],
  roadmap: null,
  breakage: [],
  lint: { ok: true, reasons: [] },
  ...extra,
});

const view = (p: Partial<ParentView>, issues: readonly IssueView[] = [issue(2)]): Project => ({
  parent: parent(p),
  issues,
});

const why = (v: Project): readonly [string, string, number | null, string | null] => {
  const next = nextStep(v);
  return [next.next, next.why, next.issue, next.url];
};

const pr = (state: string) => ({ number: 9, state, isDraft: false, url: "https://x/pull/9" });
const waited = (merged: boolean, state = "OPEN") => ({
  number: 5,
  title: "Earlier",
  url: null,
  state,
  stateReason: null,
  base: "pj/5",
  merged,
});

const proposal = (extra: Partial<SplitView> = {}): SplitView => ({
  url: "https://github.com/o/r/issues/1#issuecomment-7",
  createdAt: "2000-01-01T00:00:00Z",
  updatedAt: "2000-01-01T00:00:00Z",
  waitsOn: [],
  decisions: { total: 1, settled: 1, open: 0, contradictory: 0 },
  approved: true,
  stale: false,
  ...extra,
});
const PROPOSAL = proposal().url;

const projectPr = (mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN") => ({
  url: "https://x/pull/1",
  number: 1,
  mergeable,
});

const due = (onBase: boolean | null) => ({
  path: "roadmap.md",
  entry: "X",
  task: null,
  tasks: [],
  onBase,
});

test("nextStep gives each why", () => {
  const cases: readonly (readonly [
    Project,
    readonly [string, string, number | null, string | null],
  ])[] = [
    [view({ state: "CLOSED" }), ["done", "closed", null, null]],
    [view({ merged: true }), ["user", "cleanup", null, null]],
    [view({ baseExists: false, waitsOn: [waited(false)] }), ["user", "waits", null, null]],
    [view({ baseExists: false, waitsOn: [waited(false)] }, []), ["user", "waits", null, null]],
    [view({}, []), ["split", "draft", null, null]],
    [view({ split: proposal({ stale: true }) }, []), ["split", "draft", null, null]],
    [
      view({ split: proposal({ approved: false }) }, []),
      ["user", "split-proposal", null, PROPOSAL],
    ],
    [
      view(
        { split: proposal({ decisions: { total: 1, settled: 0, open: 1, contradictory: 0 } }) },
        [],
      ),
      ["user", "split-proposal", null, PROPOSAL],
    ],
    [
      view(
        { split: proposal({ decisions: { total: 1, settled: 0, open: 0, contradictory: 1 } }) },
        [],
      ),
      ["user", "split-proposal", null, PROPOSAL],
    ],
    [view({ split: proposal() }, []), ["split", "file", null, null]],
    [
      view({ baseExists: false, waitsOn: [waited(false, "CLOSED")] }),
      ["doctor", "waits-closed", null, null],
    ],
    [view({}, [issue(2), issue(3, { pr: pr("MERGED") })]), ["issue", "close-merged", 3, null]],
    [
      view({ projectPr: projectPr("MERGEABLE") }, [issue(2, { state: "CLOSED" })]),
      ["user", "merge-project-pr", null, "https://x/pull/1"],
    ],
    [
      view({ projectPr: projectPr("UNKNOWN") }, [issue(2, { state: "CLOSED" })]),
      ["user", "merge-project-pr", null, "https://x/pull/1"],
    ],
    [
      view({ projectPr: projectPr("CONFLICTING") }, [issue(2, { state: "CLOSED" })]),
      ["project-pr", "conflict", null, "https://x/pull/1"],
    ],
    [view({}, [issue(2, { state: "CLOSED" })]), ["project-pr", "open", null, null]],
    [view({ runOrder: [] }), ["doctor", "order", null, null]],
    [view({ runOrder: [], stopAt: { number: 2, why: "blocker" } }), ["doctor", "blocker", 2, null]],
    [view({ runOrder: [], stopAt: { number: 2, why: "stub" } }), ["doctor", "stub", 2, null]],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "contradictory" } }),
      ["user", "contradictory", 2, null],
    ],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "decisions" } }),
      ["user", "decisions", 2, null],
    ],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "not-ready" } }),
      ["doctor", "not-ready", 2, null],
    ],
    [view({ runOrder: [], stopAt: { number: 2, why: "blocked" } }), ["doctor", "blocked", 2, null]],
    [view({ runOrder: [3] }, [issue(2), issue(3)]), ["issue", "workable", 3, null]],
    [
      view({ runOrder: [3], stopAt: { number: 4, why: "not-ready" } }, [
        issue(2),
        issue(3),
        issue(4),
      ]),
      ["issue", "workable", 3, null],
    ],
    [
      view({ roadmap: due(true) }, [issue(2, { state: "CLOSED" })]),
      ["doctor", "roadmap-task", null, null],
    ],
    [
      view({ roadmap: due(false) }, [issue(2, { state: "CLOSED" })]),
      ["project-pr", "open", null, null],
    ],
    [
      view({ roadmap: due(null) }, [issue(2, { state: "CLOSED" })]),
      ["project-pr", "open", null, null],
    ],
    [
      view({ roadmap: due(true) }, [
        issue(2, { state: "CLOSED" }),
        issue(3, { state: "CLOSED", stateReason: "NOT_PLANNED", designPaths: ["roadmap.md"] }),
      ]),
      ["project-pr", "open", null, null],
    ],
    [
      view({ roadmap: { ...due(true), tasks: [2, 3] } }, [
        issue(2, { state: "CLOSED", stateReason: "COMPLETED", designPaths: ["roadmap.md"] }),
        issue(3, { state: "CLOSED", stateReason: "COMPLETED", designPaths: ["roadmap.md"] }),
      ]),
      ["project-pr", "open", null, null],
    ],
    [view({}), ["issue", "workable", 2, null]],
  ];
  for (const [v, want] of cases) {
    assert.deepEqual(why(v), want);
  }
});

test("the fingerprint is equal for equal views and differs when a label changes", () => {
  assert.equal(fingerprint(view({})), fingerprint(view({})));
  assert.notEqual(
    fingerprint(view({})),
    fingerprint(view({}, [issue(2, { labels: ["blocker"] })])),
  );
  assert.notEqual(fingerprint(view({})), fingerprint(view({ labels: ["project", "doing"] })));
  const withSplit = fingerprint(view({ split: proposal() }));
  assert.notEqual(fingerprint(view({})), withSplit);
  assert.notEqual(withSplit, fingerprint(view({ split: proposal({ stale: true }) })));
  assert.notEqual(
    withSplit,
    fingerprint(view({ split: proposal({ updatedAt: "2000-01-02T00:00:00Z" }) })),
  );
  assert.notEqual(
    fingerprint(view({ projectPr: projectPr("MERGEABLE") })),
    fingerprint(view({ projectPr: projectPr("CONFLICTING") })),
  );
  assert.match(fingerprint(view({})), /^[0-9a-f]{64}$/);
});

const node = (number: number, ...blockers: readonly number[]): SubIssueNode => ({
  number,
  url: `https://github.com/o/r/issues/${number}`,
  title: `Task ${number}`,
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  body: "To be drawn.",
  labels: { nodes: [] },
  blockedBy: { nodes: blockers.map((b) => ({ number: b, state: "OPEN", parent: { number: 1 } })) },
  blocking: { nodes: [] },
});

const names = (...labels: readonly string[]): SubIssueNode["labels"] => ({
  nodes: labels.map((name) => ({ name })),
});

const STUB = "## Design\n\nTo be drawn.";
const OPEN_DECISION = "## Decisions\n\n### D1. Open\n\nOnly you know: x.\n\n- [ ] A\n- [ ] B";
const BOTH_TICKED = "## Decisions\n\n### D1. Both\n\nOnly you know: x.\n\n- [x] A\n- [x] B";

const record = (n: SubIssueNode): IssueRecord => {
  const [only] = issueRecords([n]);
  assert.ok(only);
  return only;
};

test("stopWhy gives the first reason that applies", () => {
  const ready = names("ready");
  const cases: readonly (readonly [SubIssueNode, ReadonlySet<number>, boolean, string | null])[] = [
    [{ ...node(2), labels: ready }, new Set(), false, null],
    [{ ...node(2), labels: names("ready", "blocker") }, new Set(), false, null],
    [{ ...node(2), labels: names("blocker") }, new Set(), false, "blocker"],
    [{ ...node(2), labels: names("blocker"), body: STUB }, new Set(), false, "blocker"],
    [{ ...node(2), labels: ready, body: STUB }, new Set(), false, "stub"],
    [{ ...node(2), labels: ready, body: BOTH_TICKED }, new Set(), false, "contradictory"],
    [{ ...node(2), labels: ready, body: OPEN_DECISION }, new Set(), false, "decisions"],
    [node(2), new Set(), false, "not-ready"],
    [{ ...node(2, 7), labels: ready }, new Set(), false, "blocked"],
    [{ ...node(2, 7), labels: ready }, new Set([7]), false, null],
    [{ ...node(2), labels: ready }, new Set(), true, "waits"],
  ];
  for (const [n, taken, waits, want] of cases) {
    assert.equal(stopWhy(record(n), taken, waits), want);
  }
});

test("walkOrder takes the workable issues from the top and stops at the first that is not", () => {
  const ready = names("ready");
  const issues = issueRecords([
    { ...node(2), labels: ready },
    { ...node(3, 4), labels: ready },
    node(4),
    { ...node(5), labels: ready, state: "CLOSED", stateReason: "COMPLETED" },
    node(6),
    { ...node(7), labels: ready },
    node(8),
  ]);
  const prs = new Map([
    [4, pr("MERGED")],
    [8, pr("MERGED")],
  ]);
  const graph = orderGraph(issues, [2, 5, 3, 6, 4, 7]);
  assert.deepEqual(walkOrder(graph, prs, true, false), {
    runOrder: [4, 8, 2, 3],
    stopAt: { number: 6, why: "not-ready" },
    waiting: [7],
  });
  assert.deepEqual(walkOrder(graph, prs, false, false), {
    runOrder: [4, 8],
    stopAt: null,
    waiting: [],
  });
  assert.deepEqual(walkOrder(orderGraph(issues, []), prs, true, false), {
    runOrder: [4, 8],
    stopAt: null,
    waiting: [],
  });
  assert.deepEqual(walkOrder(orderGraph(issues, [2, 7]), new Map(), true, false), {
    runOrder: [2, 7],
    stopAt: null,
    waiting: [],
  });
  assert.deepEqual(walkOrder(orderGraph(issues, [2, 7]), new Map(), true, true), {
    runOrder: [],
    stopAt: { number: 2, why: "waits" },
    waiting: [7],
  });
});

test("runOrder sorts numbers as numbers", () => {
  const graph = orderGraph(issueRecords([node(10), node(9), node(100)]), []);
  assert.deepEqual(runOrder(graph), { result: [9, 10, 100], cycle: [] });
  assert.deepEqual(
    runOrder(orderGraph(issueRecords([node(10), node(9), node(100, 9)]), [100, 9])).result,
    [9, 100, 10],
  );
});

test("findCycle names the cycle the blocked-by relationships make", () => {
  const graph = orderGraph(issueRecords([node(2, 3), node(3, 2), node(4)]), []);
  assert.deepEqual(runOrder(graph), { result: [4], cycle: [2, 3, 2] });
  assert.deepEqual(findCycle(graph, new Set([2, 3])), [2, 3, 2]);
  assert.deepEqual(findCycle(graph, new Set([4])), []);
});
