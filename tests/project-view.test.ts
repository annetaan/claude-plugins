import { test } from "node:test";
import assert from "node:assert/strict";
import { type ProjectNode, projectView } from "../plugins/annetaan/scripts/pure/project-view.ts";

const BODY =
  "From: `main`\nRoadmap: `docs/roadmap.md` Retry settings\n\n## Goal\n\nx\n\n## Design\n\ny\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n";

type Blocker = ProjectNode["blockedBy"]["nodes"][number];

const blocker = (
  number: number,
  state: Blocker["state"],
  stateReason: string | null = null,
): Blocker => ({
  number,
  title: `Project ${number}`,
  url: `https://github.com/o/r/issues/${number}`,
  state,
  stateReason,
});

const node = (extra: Partial<ProjectNode> = {}): ProjectNode => ({
  ...blocker(1, "OPEN"),
  body: BODY,
  labels: { nodes: [{ name: "project" }, { name: "doing" }] },
  blockedBy: { nodes: [] },
  ...extra,
});

const waiting = (...nodes: readonly Blocker[]): ProjectNode => node({ blockedBy: { nodes } });

test("projectView prints one flat object", () => {
  assert.deepEqual(projectView(waiting(blocker(5, "CLOSED", "COMPLETED"))), {
    number: 1,
    title: "Project 1",
    url: "https://github.com/o/r/issues/1",
    state: "OPEN",
    stateReason: null,
    labels: ["project", "doing"],
    waitsOn: [
      {
        number: 5,
        title: "Project 5",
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

test("only an issue closed as completed is merged, and a project starts once each one it waits on is", () => {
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
    const view = projectView(waiting(...blockers));
    assert.deepEqual([view.waitsOn.map((w) => w.merged), view.startable], [merged, startable]);
  }
});

test("a closed project is not startable", () => {
  const closed = projectView(node({ state: "CLOSED", stateReason: "COMPLETED" }));
  assert.equal(closed.startable, false);
});

test("waitsOn is sorted by number", () => {
  const view = projectView(waiting(blocker(10, "OPEN"), blocker(9, "OPEN"), blocker(100, "OPEN")));
  assert.deepEqual(
    view.waitsOn.map((w) => w.number),
    [9, 10, 100],
  );
});

test("lint holds the code of each rule the body breaks, and an empty body has no roadmap", () => {
  assert.deepEqual(projectView(node({ body: BODY.replace("## Design", "## Plan") })).lint, [
    "sections",
  ]);
  const empty = projectView(node({ body: null }));
  assert.equal(empty.roadmap, null);
  assert.ok(empty.lint.includes("sections"));
});
