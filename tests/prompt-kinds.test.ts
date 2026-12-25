import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { PhaseStep } from "../plugins/annetaan/scripts/pure/phases.ts";
import {
  PROMPT_KINDS,
  promptCall,
  type PromptCall,
  type PromptKinds,
} from "../plugins/annetaan/scripts/pure/prompt-kinds.ts";

const TEMPLATES = join(import.meta.dirname, "../plugins/annetaan/skills/workflow/prompts");

const PLAIN = ["design", "design-review", "report", "decisions"] as const;
const SCOPED = ["work", "again", "respond", "commit"] as const;

test("the kinds are the prompt templates", () => {
  assert.deepEqual(
    Object.keys(PROMPT_KINDS)
      .map((kind) => `${kind}.md`)
      .toSorted(),
    readdirSync(TEMPLATES)
      .filter((name) => name !== "worktree-line.md")
      .toSorted(),
  );
});

test("promptCall reads each kind flow.sh prompt takes", () => {
  for (const kind of PLAIN) {
    assert.deepEqual(promptCall([kind]), { kind });
  }
  for (const kind of SCOPED) {
    for (const scope of ["task-1", "task-12", "merge"]) {
      assert.deepEqual(promptCall([kind, scope]), { kind, scope });
    }
  }
  assert.deepEqual(promptCall(["detail", "task-2"]), { kind: "detail", scope: "task-2" });
});

test("promptCall takes no unknown kind, no seat, no scope a kind does not take and no missing one", () => {
  const cases: readonly (readonly string[])[] = [
    [],
    ["other"],
    ["other", "task-1"],
    ["toString"],
    ["worktree-line"],
    ["seat"],
    ["seat", "task-1"],
    ["seat", "task-1", "a"],
    ...PLAIN.map((kind) => [kind, "task-1"]),
    ...[...SCOPED, "detail"].flatMap((kind) => [[kind], [kind, "task-2", "a"]]),
  ];
  for (const words of cases) {
    assert.equal(promptCall(words), null, words.join(" "));
  }
});

test("promptCall names a scope that is none, and a detail of the first task or of a merge", () => {
  for (const kind of [...SCOPED, "detail"]) {
    for (const word of ["", "work", "task-0", "task-1x"]) {
      assert.equal(promptCall([kind, word]), `no such scope: ${word}`);
    }
  }
  for (const scope of ["task-1", "merge"]) {
    assert.equal(
      promptCall(["detail", scope]),
      `detail needs task-<k> with k of 2 or more: ${scope}`,
    );
  }
});

test("each kind closes and opens the phases of its row", () => {
  assert.deepEqual(PROMPT_KINDS.design.phase, { close: null, open: "design" });
  assert.deepEqual(PROMPT_KINDS["design-review"].phase, {
    close: "others",
    open: "design-review",
  });
  assert.deepEqual(PROMPT_KINDS.report.phase, { close: "all", open: "finish" });
  assert.deepEqual(PROMPT_KINDS.decisions.phase, { close: null, open: null });
  assert.deepEqual(PROMPT_KINDS.detail.phase("task-2", 1), { close: null, open: null });
  for (const scope of ["task-2", "merge"] as const) {
    const steps: readonly (readonly [PhaseStep, PhaseStep])[] = [
      [PROMPT_KINDS.work.phase(scope, 1), { close: "all", open: scope }],
      [PROMPT_KINDS.seat.phase(scope, 3), { close: { phase: scope }, open: `${scope}-round-3` }],
      [
        PROMPT_KINDS.again.phase(scope, 3),
        { close: { phase: `${scope}-respond-2` }, open: `${scope}-round-3` },
      ],
      [PROMPT_KINDS.respond.phase(scope, 3), { close: "all", open: `${scope}-respond-2` }],
      [PROMPT_KINDS.commit.phase(scope, 3), { close: "all", open: null }],
    ];
    for (const [step, wanted] of steps) {
      assert.deepEqual(step, wanted);
    }
  }
});

test("the types refuse a call without what its kind takes, and a table without a kind", () => {
  // @ts-expect-error a work call has a scope
  const work: PromptCall = { kind: "work" };
  // @ts-expect-error a seat call has a seat
  const seat: PromptCall = { kind: "seat", scope: "task-1" };
  // @ts-expect-error a design call has no scope
  const design: PromptCall = { kind: "design", scope: "task-1" };
  const { report, ...rest } = PROMPT_KINDS;
  // @ts-expect-error a table holds every kind
  const table: PromptKinds = rest;
  assert.deepEqual([work.kind, seat.kind, design.kind], ["work", "seat", "design"]);
  assert.deepEqual({ ...table, report }, PROMPT_KINDS);
});
