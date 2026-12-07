import { test } from "node:test";
import assert from "node:assert/strict";
import { reasonsOf } from "../plugins/annetaan/scripts/pure/issue-body.ts";
import {
  type IssueRecord,
  type IssueView,
  type ParentNode,
  type ParentView,
  type Project,
  type SubIssueNode,
  findCycle,
  fingerprint,
  issueRecords,
  nextStep,
  orderGraph,
  projectView,
  runOrder,
  stopWhy,
  walkOrder,
} from "../plugins/annetaan/scripts/pure/project-view.ts";
import { codesOf } from "./lint-codes.ts";

const NO_DECISIONS = { total: 0, settled: 0, open: 0, contradictory: 0, byModel: 0, overturned: 0 };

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
  decisions: NO_DECISIONS,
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
  order: [2],
  orderCheck: { ok: true, unknown: [], duplicate: [], early: [], missing: [] },
  runOrder: [2],
  stopAt: null,
  waiting: [],
  held: [],
  roadmap: null,
  breakage: [],
  lint: { ok: true, reasons: [] },
  decisions: NO_DECISIONS,
  modelDecisions: [],
  ...extra,
});

const view = (p: Partial<ParentView>, issues: readonly IssueView[] = [issue(2)]): Project => ({
  parent: parent(p),
  issues,
});

const why = (v: Project): readonly [string, string, readonly number[], string | null] => {
  const next = nextStep(v);
  return [next.next, next.why, next.issues, next.url];
};

const pr = (state: string) => ({ number: 9, state, isDraft: false, url: "https://x/pull/9" });
const waited = (merged: boolean, state = "OPEN") => ({
  number: 5,
  title: "Earlier",
  url: null,
  state,
  stateReason: null,
  project: true,
  base: "pj/5",
  merged,
});

const OPEN = { ok: false, reasons: reasonsOf(["decisions-open"], "") };
const CONTRADICTORY = {
  ok: false,
  reasons: reasonsOf(["decisions-open", "decisions-contradictory"], ""),
};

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
    readonly [string, string, readonly number[], string | null],
  ])[] = [
    [view({ state: "CLOSED" }), ["done", "closed", [], null]],
    [view({ merged: true }), ["user", "cleanup", [], null]],
    [view({ baseExists: false, waitsOn: [waited(false)] }), ["user", "waits", [], null]],
    [view({ baseExists: false, waitsOn: [waited(false)] }, []), ["user", "waits", [], null]],
    [
      view({ baseExists: false, waitsOn: [waited(false)], lint: OPEN }, []),
      ["user", "waits", [], null],
    ],
    [
      view({ baseExists: false, waitsOn: [waited(false)], lint: CONTRADICTORY }, []),
      ["user", "waits", [], null],
    ],
    [view({}, []), ["split", "file", [], null]],
    [view({ lint: OPEN }, []), ["user", "decisions", [1], null]],
    [view({ lint: CONTRADICTORY }, []), ["user", "contradictory", [1], null]],
    [
      view({ baseExists: false, waitsOn: [waited(false, "CLOSED")] }),
      ["doctor", "waits-closed", [], null],
    ],
    [view({}, [issue(2), issue(3, { pr: pr("MERGED") })]), ["issue", "close-merged", [3], null]],
    [
      view({ projectPr: projectPr("MERGEABLE") }, [issue(2, { state: "CLOSED" })]),
      ["user", "merge-project-pr", [], "https://x/pull/1"],
    ],
    [
      view({ projectPr: projectPr("UNKNOWN") }, [issue(2, { state: "CLOSED" })]),
      ["user", "merge-project-pr", [], "https://x/pull/1"],
    ],
    [
      view({ projectPr: projectPr("CONFLICTING") }, [issue(2, { state: "CLOSED" })]),
      ["project-pr", "conflict", [], "https://x/pull/1"],
    ],
    [view({}, [issue(2, { state: "CLOSED" })]), ["project-pr", "open", [], null]],
    [view({ runOrder: [] }), ["doctor", "order", [], null]],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "blocker" } }),
      ["doctor", "blocker", [2], null],
    ],
    [view({ runOrder: [], stopAt: { number: 2, why: "stub" } }), ["doctor", "stub", [2], null]],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "contradictory" } }),
      ["user", "contradictory", [2], null],
    ],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "decisions" } }),
      ["user", "decisions", [2], null],
    ],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "not-ready" } }),
      ["doctor", "not-ready", [2], null],
    ],
    [
      view({ runOrder: [], stopAt: { number: 2, why: "blocked" } }),
      ["doctor", "blocked", [2], null],
    ],
    [view({ runOrder: [3] }, [issue(2), issue(3)]), ["issue", "workable", [3], null]],
    [
      view({ runOrder: [3], stopAt: { number: 4, why: "not-ready" } }, [
        issue(2),
        issue(3),
        issue(4),
      ]),
      ["issue", "workable", [3], null],
    ],
    [
      view({ roadmap: due(true) }, [issue(2, { state: "CLOSED" })]),
      ["doctor", "roadmap-task", [], null],
    ],
    [
      view({ roadmap: due(false) }, [issue(2, { state: "CLOSED" })]),
      ["project-pr", "open", [], null],
    ],
    [
      view({ roadmap: due(null) }, [issue(2, { state: "CLOSED" })]),
      ["project-pr", "open", [], null],
    ],
    [
      view({ roadmap: due(true) }, [
        issue(2, { state: "CLOSED" }),
        issue(3, { state: "CLOSED", stateReason: "NOT_PLANNED", designPaths: ["roadmap.md"] }),
      ]),
      ["project-pr", "open", [], null],
    ],
    [
      view({ roadmap: { ...due(true), tasks: [2, 3] } }, [
        issue(2, { state: "CLOSED", stateReason: "COMPLETED", designPaths: ["roadmap.md"] }),
        issue(3, { state: "CLOSED", stateReason: "COMPLETED", designPaths: ["roadmap.md"] }),
      ]),
      ["project-pr", "open", [], null],
    ],
    [view({}), ["issue", "workable", [2], null]],
    [
      view({}, [issue(2), issue(5, { pr: pr("MERGED") }), issue(3, { pr: pr("MERGED") })]),
      ["issue", "close-merged", [3, 5], null],
    ],
    [
      view({ runOrder: [4, 2, 3] }, [
        issue(2),
        issue(3, { workable: false, blockedBy: [{ number: 2, state: "OPEN", parent: 1 }] }),
        issue(4),
      ]),
      ["issue", "workable", [4, 2], null],
    ],
    [
      view(
        {
          runOrder: [],
          held: [
            { number: 2, why: "decisions", on: [] },
            { number: 3, why: "behind", on: [2] },
            { number: 4, why: "contradictory", on: [] },
          ],
        },
        [
          issue(2, { workable: false }),
          issue(3, { workable: false }),
          issue(4, { workable: false }),
        ],
      ),
      ["user", "held", [2, 4], null],
    ],
    [
      view(
        {
          runOrder: [],
          held: [{ number: 2, why: "decisions", on: [] }],
          orderCheck: { ok: true, unknown: [], duplicate: [], early: [], missing: [5] },
        },
        [issue(2, { workable: false }), issue(5, { workable: false })],
      ),
      ["doctor", "order", [], null],
    ],
  ];
  for (const [v, want] of cases) {
    assert.deepEqual(why(v), want);
  }
});

test("nextStep sends a parent decision a human ticked over the model's to doctor, and stops on an open or contradictory one, before the project's pull request merges", () => {
  const changed = { decisions: { ...NO_DECISIONS, total: 1, settled: 1, overturned: 1 } };
  const closed = [issue(2, { state: "CLOSED" })];
  const cases: readonly (readonly [
    Project,
    readonly [string, string, readonly number[], string | null],
  ])[] = [
    [view(changed), ["doctor", "decision-changed", [1], null]],
    [
      view(changed, [issue(2), issue(3, { pr: pr("MERGED") })]),
      ["doctor", "decision-changed", [1], null],
    ],
    [view(changed, closed), ["doctor", "decision-changed", [1], null]],
    [
      view({ ...changed, projectPr: projectPr("MERGEABLE") }, closed),
      ["doctor", "decision-changed", [1], null],
    ],
    [
      view({ ...changed, projectPr: projectPr("CONFLICTING") }, closed),
      ["doctor", "decision-changed", [1], null],
    ],
    [view({ ...changed, merged: true }, closed), ["user", "cleanup", [], null]],
    [view({ ...changed, state: "CLOSED" }, closed), ["done", "closed", [], null]],
    [view({ ...changed }, []), ["split", "file", [], null]],
    [view({ lint: OPEN }), ["user", "decisions", [1], null]],
    [
      view({ lint: OPEN, projectPr: projectPr("MERGEABLE") }, closed),
      ["user", "decisions", [1], null],
    ],
    [view({ lint: CONTRADICTORY }), ["user", "contradictory", [1], null]],
    [
      view({ lint: CONTRADICTORY, projectPr: projectPr("MERGEABLE") }, closed),
      ["user", "contradictory", [1], null],
    ],
    [view({ lint: OPEN, merged: true }, closed), ["user", "cleanup", [], null]],
    [
      view({ decisions: { ...NO_DECISIONS, total: 1, settled: 1, byModel: 1 } }),
      ["issue", "workable", [2], null],
    ],
  ];
  for (const [v, want] of cases) {
    assert.deepEqual(why(v), want, JSON.stringify(v.parent.decisions));
  }
});

const MODEL_PARENT = (first: string, second: string): string =>
  `From: \`main\`\n\n## Goal\n\nG.\n\n## Design\n\nD.\n\n## Decisions\n\n### D1. Which store?\n\nOnly you know: x.\n\n- [x] Postgres (recommended)\n  a\n- [ ] SQLite\n  b\n\n### D2. Which name?\n\nOnly you know: y.\n\n- ${first}\n  a\n- ${second}\n  b\n\n## Out of scope\n\nNone.\n`;

const parentNode = (body: string): ParentNode => ({
  number: 1,
  url: "https://github.com/o/r/issues/1",
  title: "Project",
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  body,
  labels: { nodes: [{ name: "project" }] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
  subIssues: { totalCount: 1, nodes: [node(2)] },
});

const shownParent = (body: string): ParentView =>
  projectView({
    parent: parentNode(body),
    from: "main",
    roadmap: null,
    graph: orderGraph(issueRecords([{ ...node(2), labels: names("ready") }]), [2]),
    prs: new Map(),
    own: { exists: true, reached: false, openPr: null, roadmapText: null },
    waitsOn: [],
    express: false,
  }).parent;

test("projectView counts the parent's decisions and lists each it carries (by model), standing or overturned", () => {
  const standing = shownParent(MODEL_PARENT("[x] `bar` (recommended) (by model)", "[ ] `baz`"));
  assert.deepEqual(standing.decisions, {
    total: 2,
    settled: 2,
    open: 0,
    contradictory: 0,
    byModel: 1,
    overturned: 0,
  });
  assert.deepEqual(standing.modelDecisions, [
    { number: 2, question: "Which name?", option: "`bar` (recommended)", overturned: false },
  ]);
  assert.deepEqual(nextStep({ parent: standing, issues: [] }).next, "split");
  const overturned = shownParent(MODEL_PARENT("[ ] `bar` (recommended) (by model)", "[x] `baz`"));
  assert.deepEqual([overturned.decisions.byModel, overturned.decisions.overturned], [0, 1]);
  assert.deepEqual(overturned.modelDecisions, [
    { number: 2, question: "Which name?", option: "`bar` (recommended)", overturned: true },
  ]);
  assert.deepEqual(overturned.lint, { ok: true, reasons: [] });
  const settled = shownParent(MODEL_PARENT("[ ] `bar` (recommended)", "[x] `baz`"));
  assert.deepEqual([settled.decisions.overturned, settled.modelDecisions], [0, []]);
  const unticked = shownParent(MODEL_PARENT("[ ] `bar` (recommended) (by model)", "[ ] `baz`"));
  assert.deepEqual(
    [unticked.decisions.open, codesOf(unticked.lint.reasons), unticked.modelDecisions.length],
    [1, ["decisions-open"], 1],
  );
  const both = shownParent(MODEL_PARENT("[x] `bar` (recommended) (by model)", "[x] `baz`"));
  assert.deepEqual(
    [both.decisions.contradictory, codesOf(both.lint.reasons)],
    [1, ["decisions-contradictory"]],
  );
});

test("the fingerprint is equal for equal views and differs when a label changes", () => {
  assert.equal(fingerprint(view({})), fingerprint(view({})));
  assert.notEqual(
    fingerprint(view({})),
    fingerprint(view({}, [issue(2, { labels: ["blocker"] })])),
  );
  assert.notEqual(fingerprint(view({})), fingerprint(view({ labels: ["project", "doing"] })));
  assert.notEqual(fingerprint(view({})), fingerprint(view({ updatedAt: "2000-01-02T00:00:00Z" })));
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
  assert.deepEqual(walkOrder(graph, prs, true, false, false), {
    runOrder: [4, 8, 2, 3],
    stopAt: { number: 6, why: "not-ready" },
    waiting: [7],
    held: [],
  });
  assert.deepEqual(walkOrder(graph, prs, false, false, false), {
    runOrder: [4, 8],
    stopAt: null,
    waiting: [],
    held: [],
  });
  assert.deepEqual(walkOrder(orderGraph(issues, []), prs, true, false, false), {
    runOrder: [4, 8],
    stopAt: null,
    waiting: [],
    held: [],
  });
  assert.deepEqual(walkOrder(orderGraph(issues, [2, 7]), new Map(), true, false, false), {
    runOrder: [2, 7],
    stopAt: null,
    waiting: [],
    held: [],
  });
  assert.deepEqual(walkOrder(orderGraph(issues, [2, 7]), new Map(), true, true, false), {
    runOrder: [],
    stopAt: { number: 2, why: "waits" },
    waiting: [7],
    held: [],
  });
});

test("walkOrder with express holds an issue on a decision and what waits on it, and takes the rest", () => {
  const ready = names("ready");
  const issues = issueRecords([
    { ...node(2), labels: ready, body: OPEN_DECISION },
    { ...node(3, 2), labels: ready },
    { ...node(4), labels: ready, body: BOTH_TICKED },
    { ...node(5, 3), labels: ready },
    { ...node(6), labels: ready },
    node(7),
    { ...node(8), labels: ready },
  ]);
  const graph = orderGraph(issues, [2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(walkOrder(graph, new Map(), true, false, true), {
    runOrder: [6],
    stopAt: { number: 7, why: "not-ready" },
    waiting: [8],
    held: [
      { number: 2, why: "decisions", on: [] },
      { number: 3, why: "behind", on: [2] },
      { number: 4, why: "contradictory", on: [] },
      { number: 5, why: "behind", on: [3] },
    ],
  });
  assert.deepEqual(walkOrder(graph, new Map(), true, false, false), {
    runOrder: [],
    stopAt: { number: 2, why: "decisions" },
    waiting: [3, 4, 5, 6, 7, 8],
    held: [],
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
