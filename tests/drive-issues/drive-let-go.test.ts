import { test } from "node:test";
import assert from "node:assert/strict";
import {
  askOfLostReturn,
  type LabelEvent,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/label-repair.ts";
import {
  letGoStep,
  lostPrs,
  newerWorktrees,
  type LetGo,
  type LetGoStep,
  type ListedPr,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/let-go.ts";
import type { IssueEnd } from "../../plugins/drive-issues/skills/drive/scripts/pure/pick.ts";

const ME = "me";

const MACHINES = new Set(["me", "rival"]);

const ENTRY: LetGo = {
  terminal: "t3",
  issue: 5,
  createdMs: Date.parse("2026-12-01T00:00:00Z"),
  error: null,
};

const end = (
  assignees: readonly string[],
  labels: readonly string[] = ["driving"],
  open = true,
): IssueEnd => ({
  number: 5,
  url: "https://github.com/o/r/issues/5",
  open,
  closedAtMs: open ? null : 1,
  prs: [],
  assignees,
  labels,
  cutAtMs: null,
  stopComment: null,
});

const stepOf = (
  found: IssueEnd | undefined,
  contested: ReadonlyMap<number, ReadonlySet<string>> = new Map(),
): LetGoStep => letGoStep(ENTRY, found, ME, MACHINES, contested);

test("letGoStep 1: an issue that could not be read waits", () => {
  assert.equal(stepOf(undefined), "wait");
});

test("letGoStep 2: an issue a person took with doing drops, a planned issue too", () => {
  assert.equal(stepOf(end(["rival"], ["driving", "doing"])), "drop");
  assert.equal(stepOf(end([], ["doing"])), "drop");
  assert.equal(stepOf(end(["rival"], ["planned", "driving", "doing"])), "drop");
});

test("letGoStep 3: an issue of this login drops, and waits while a takeover from it is announced", () => {
  const fromMe = new Map([[5, new Set(["me"])]]);
  assert.equal(stepOf(end(["Me"])), "drop");
  assert.equal(stepOf(end(["me"]), fromMe), "wait");
  assert.equal(stepOf(end(["me"]), new Map([[5, new Set(["dead"])]])), "drop");
  assert.equal(stepOf(end(["me"], ["driving"], false), fromMe), "drop");
});

test("letGoStep 4: an issue of nobody waits while it is open and drops once it is closed", () => {
  assert.equal(stepOf(end([])), "wait");
  assert.equal(stepOf(end([], [], false)), "drop");
});

test("letGoStep 5: an issue of another machine is cleaned once it is driving or closed", () => {
  assert.equal(stepOf(end(["Rival"])), "clean");
  assert.equal(stepOf(end(["rival"], ["planned", "driving"])), "clean");
  assert.equal(stepOf(end(["rival"], [])), "wait");
  assert.equal(stepOf(end(["rival"], [], false)), "clean");
});

test("letGoStep 6: an issue of a person with no machine comment drops", () => {
  assert.equal(stepOf(end(["ann"])), "drop");
  assert.equal(stepOf(end(["ann"], [], false)), "drop");
});

const PR: ListedPr = {
  number: 9,
  url: "https://github.com/o/r/pull/9",
  state: "OPEN",
  author: { login: "Me" },
  createdAt: "2026-12-01T00:00:00Z",
  headRefName: "feat/5",
  headRefOid: "abc",
  isCrossRepository: false,
  closingIssuesReferences: [
    { url: "https://github.com/o/r/issues/4" },
    { url: "https://github.com/O/r/issues/5" },
  ],
};

const chosen = (more: Partial<ListedPr>): boolean =>
  lostPrs(ENTRY, ME, [{ ...PR, ...more }]).length === 1;

test("lostPrs takes an open or closed pull request of the login that closes the issue, from the entry's time on", () => {
  assert.deepEqual(lostPrs(ENTRY, ME, [PR]), [PR]);
  assert.ok(chosen({ state: "CLOSED" }));
  assert.ok(chosen({ createdAt: "2026-12-02T00:00:00Z" }));
});

test("lostPrs leaves every other pull request", () => {
  const others: readonly Partial<ListedPr>[] = [
    { state: "MERGED" },
    { isCrossRepository: true },
    { author: { login: "rival" } },
    { createdAt: "2026-11-30T23:59:59Z" },
    { closingIssuesReferences: [] },
    { closingIssuesReferences: [{ url: "https://github.com/o/r/issues/55" }] },
    { closingIssuesReferences: [{ url: "https://github.com/o/other/issues/5" }] },
  ];
  for (const more of others) {
    assert.equal(chosen(more), false, JSON.stringify(more));
  }
});

test("newerWorktrees names those that exist and changed at the entry's time or later", () => {
  const { createdMs } = ENTRY;
  assert.deepEqual(
    newerWorktrees(ENTRY, [
      { path: "/w/older", mtimeMs: createdMs - 1 },
      { path: "/w/same", mtimeMs: createdMs },
      { path: "/w/newer", mtimeMs: createdMs + 1 },
      { path: "/w/gone", mtimeMs: null },
    ]),
    ["/w/same", "/w/newer"],
  );
});

const event = (name: string, actor: string | null, more: Partial<LabelEvent> = {}): LabelEvent => ({
  event: name,
  actor,
  label: null,
  body: null,
  ...more,
});

const RETURNED = event("commented", "rival", { body: "**[drive]** Returned: the run stopped." });
const ask = (actor: string | null): LabelEvent => event("labeled", actor, { label: "ask" });

test("askOfLostReturn holds for an ask another login added right after its return comment", () => {
  assert.equal(askOfLostReturn([RETURNED, ask("rival")], ME), true);
  assert.equal(askOfLostReturn([RETURNED, event("assigned", ME), ask("Rival")], ME), true);
  const driving = event("unlabeled", "rival", { label: "driving" });
  assert.equal(askOfLostReturn([RETURNED, ask("rival"), driving], ME), true);
});

test("askOfLostReturn fails for every other ask", () => {
  const cases: readonly (readonly LabelEvent[])[] = [
    [],
    [RETURNED],
    [ask("rival")],
    [RETURNED, ask("ann")],
    [RETURNED, ask(null)],
    [RETURNED, event("assigned", "rival"), ask("rival")],
    [event("commented", "rival", { body: "Returned: no marker" }), ask("rival")],
    [RETURNED, ask("rival"), event("unlabeled", ME, { label: "ask" }), ask("ann")],
  ];
  for (const events of cases) {
    assert.equal(askOfLostReturn(events, ME), false, JSON.stringify(events));
  }
  const mine = event("commented", ME, { body: "**[drive]** Returned: mine." });
  assert.equal(askOfLostReturn([mine, ask(ME)], ME), false);
});
