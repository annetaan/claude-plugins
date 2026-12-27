import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type PlannedIssueNode,
  plannedIssueView,
} from "../../plugins/annetaan/scripts/pure/planned-issue-view.ts";

const BODY =
  "Roadmap: `docs/roadmap.md` Retry settings\n\n## Goal\n\nx\n\n## Design\n\ny\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n";

type Blocker = PlannedIssueNode["blockedBy"]["nodes"][number];

const blocker = (
  number: number,
  state: Blocker["state"],
  stateReason: string | null = null,
): Blocker => ({
  number,
  title: `Issue ${number}`,
  url: `https://github.com/o/r/issues/${number}`,
  state,
  stateReason,
});

const node = (extra: Partial<PlannedIssueNode> = {}): PlannedIssueNode => ({
  ...blocker(1, "OPEN"),
  body: BODY,
  labels: { nodes: [{ name: "planned" }, { name: "doing" }] },
  blockedBy: { nodes: [] },
  ...extra,
});

const waiting = (...nodes: readonly Blocker[]): PlannedIssueNode => node({ blockedBy: { nodes } });

test("plannedIssueView prints one flat object", () => {
  assert.deepEqual(plannedIssueView(waiting(blocker(5, "CLOSED", "COMPLETED"))), {
    number: 1,
    title: "Issue 1",
    url: "https://github.com/o/r/issues/1",
    state: "OPEN",
    stateReason: null,
    labels: ["planned", "doing"],
    waitsOn: [
      {
        number: 5,
        title: "Issue 5",
        url: "https://github.com/o/r/issues/5",
        state: "CLOSED",
        stateReason: "COMPLETED",
        merged: true,
      },
    ],
    startable: true,
    roadmap: { path: "docs/roadmap.md", entry: "Retry settings" },
    lint: [],
  });
});

test("only an issue closed as completed is merged, and a planned issue starts once each one it waits on is", () => {
  const cases: readonly (readonly [readonly Blocker[], readonly boolean[], boolean])[] = [
    [[], [], true],
    [[blocker(5, "CLOSED", "COMPLETED")], [true], true],
    [[blocker(5, "CLOSED", "NOT_PLANNED")], [false], false],
    [[blocker(5, "CLOSED", "DUPLICATE")], [false], false],
    [[blocker(5, "OPEN")], [false], false],
    [[blocker(5, "OPEN", "REOPENED")], [false], false],
    [[blocker(5, "CLOSED", "COMPLETED"), blocker(6, "OPEN")], [true, false], false],
  ];
  for (const [blockers, merged, startable] of cases) {
    const view = plannedIssueView(waiting(...blockers));
    assert.deepEqual([view.waitsOn.map((w) => w.merged), view.startable], [merged, startable]);
  }
});

test("a closed planned issue is not startable", () => {
  const closed = plannedIssueView(node({ state: "CLOSED", stateReason: "COMPLETED" }));
  assert.equal(closed.startable, false);
});

test("waitsOn is sorted by number", () => {
  const view = plannedIssueView(
    waiting(blocker(10, "OPEN"), blocker(9, "OPEN"), blocker(100, "OPEN")),
  );
  assert.deepEqual(
    view.waitsOn.map((w) => w.number),
    [9, 10, 100],
  );
});

test("lint holds the code of each rule the body breaks, and an empty body has no roadmap", () => {
  assert.deepEqual(plannedIssueView(node({ body: BODY.replace("## Design", "## Plan") })).lint, [
    "sections",
  ]);
  const empty = plannedIssueView(node({ body: null }));
  assert.equal(empty.roadmap, null);
  assert.ok(empty.lint.includes("sections"));
});
