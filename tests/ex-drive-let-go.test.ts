import { test } from "node:test";
import assert from "node:assert/strict";
import {
  askOfLostReturn,
  type LabelEvent,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/label-repair.ts";
import {
  letGoStep,
  ownBranch,
  type LetGo,
  type LetGoStep,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/let-go.ts";
import type { IssueEnd } from "../plugins/annetaan/skills/ex-drive/scripts/pure/pick.ts";

const ME = "me";

const MACHINES = new Set(["me", "rival"]);

const entryOf = (kind: LetGo["kind"]): LetGo => ({
  terminal: "t3",
  kind,
  issue: 5,
  createdMs: 1,
  owned: null,
  error: null,
});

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
});

const stepOf = (
  found: IssueEnd | undefined,
  kind: LetGo["kind"] = "workflow",
  contested: ReadonlyMap<number, ReadonlySet<string>> = new Map(),
): LetGoStep => letGoStep(entryOf(kind), found, ME, MACHINES, contested);

test("letGoStep 1: an issue that could not be read waits", () => {
  assert.equal(stepOf(undefined), "wait");
});

test("letGoStep 2: an issue a person took with doing drops, and doing on a project decides nothing", () => {
  assert.equal(stepOf(end(["rival"], ["driving", "doing"])), "drop");
  assert.equal(stepOf(end([], ["doing"])), "drop");
  assert.equal(stepOf(end(["rival"], ["project", "driving", "doing"]), "pj-auto"), "clean");
});

test("letGoStep 3: an issue of this login drops, and waits while a takeover from it is announced", () => {
  const fromMe = new Map([[5, new Set(["me"])]]);
  assert.equal(stepOf(end(["Me"])), "drop");
  assert.equal(stepOf(end(["me"]), "workflow", fromMe), "wait");
  assert.equal(stepOf(end(["me"]), "workflow", new Map([[5, new Set(["dead"])]])), "drop");
  assert.equal(stepOf(end(["me"], ["driving"], false), "workflow", fromMe), "drop");
});

test("letGoStep 4: an issue of nobody waits while it is open and drops once it is closed", () => {
  assert.equal(stepOf(end([])), "wait");
  assert.equal(stepOf(end([], [], false)), "drop");
});

test("letGoStep 5: an issue of another machine is cleaned once it is driving or closed", () => {
  assert.equal(stepOf(end(["Rival"])), "clean");
  assert.equal(stepOf(end(["rival"], [])), "wait");
  assert.equal(stepOf(end(["rival"], [], false)), "clean");
});

test("letGoStep 6: an issue of a person with no machine comment drops", () => {
  assert.equal(stepOf(end(["ann"])), "drop");
  assert.equal(stepOf(end(["ann"], [], false)), "drop");
});

test("ownBranch leaves out a project's base branch and the default branch", () => {
  assert.equal(ownBranch("feat/5", "main"), "feat/5");
  for (const branch of [null, "main", "pj/5"]) {
    assert.equal(ownBranch(branch, "main"), null);
  }
});

const event = (name: string, actor: string | null, more: Partial<LabelEvent> = {}): LabelEvent => ({
  event: name,
  actor,
  label: null,
  body: null,
  ...more,
});

const RETURNED = event("commented", "rival", { body: "**[ex-drive]** Returned: the run stopped." });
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
  const mine = event("commented", ME, { body: "**[ex-drive]** Returned: mine." });
  assert.equal(askOfLostReturn([mine, ask(ME)], ME), false);
});
