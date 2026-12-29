import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  begun,
  blockText,
  designText,
  flow,
  flowJson,
  FROM_ISSUE,
  passes,
  read,
  setup,
  write,
  wt,
} from "./flow-fixtures.ts";
import { codesOf } from "./lint-codes.ts";

const LEVEL = ["--level", "standard", "--source", "file"] as const;

const OPTIONS = `# Options

## 1. Where the queue lives

### 1.1 One file

A file in the clone.

### 1.2 A store

A table on a server.

Dropped: none
`;

const withFork = (): string => {
  setup();
  const workdir = begun(...FROM_ISSUE, ...LEVEL);
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  write(join(workdir, "approaches/fork.md"), "Where the queue lives.\n");
  return workdir;
};

type Entry = Readonly<
  Record<"kind" | "path" | "agent" | "model" | "effort" | "runner" | "write", string>
> & { readonly fallback: unknown };

const stepOf = (step: string): readonly Entry[] => {
  const d = flowJson("approaches", wt);
  assert.deepEqual(Object.keys(d), ["status", "step", "prompts"]);
  assert.deepEqual([d.status, d.step], ["ok", step]);
  return d.prompts;
};

const phasesOf = (workdir: string): readonly (readonly [string, boolean])[] =>
  JSON.parse(read(join(workdir, "run.json"))).phases.map(
    (entry: { readonly phase: string; readonly end: string | null }) => [
      entry.phase,
      entry.end !== null,
    ],
  );

const wroteAll = (entries: readonly Entry[]): void => {
  for (const { write: path } of entries) {
    write(path, "# Written\n");
  }
};

test("approaches walks one run from fork.md to settle, with the entries of each step", () => {
  const workdir = withFork();
  const at = (name: string): string => join(workdir, "approaches", name);
  const onClaude = {
    agent: "workflow-approach",
    model: "opus",
    effort: "medium",
    fallback: null,
    runner: "claude",
  };

  const widen = stepOf("widen");
  assert.equal(widen.length, 2);
  assert.deepEqual(widen[0], {
    kind: "widen",
    path: join(workdir, "prompts/widen-claude.md"),
    ...onClaude,
    write: at("widen-claude.md"),
  });
  const { model, ...agy } = widen[1] ?? assert.fail("no second widening");
  assert.deepEqual(agy, {
    kind: "widen",
    path: join(workdir, "prompts/widen-agy.md"),
    agent: null,
    effort: null,
    fallback: null,
    runner: "agy",
    write: at("widen-agy.md"),
  });
  assert.ok(model.startsWith("gemini-"), model);
  assert.deepEqual(phasesOf(workdir), [
    ["design", true],
    ["approaches", false],
  ]);

  const [claude = "", other = ""] = widen.map(({ path }) => read(path));
  const without = (text: string): string => text.replace(/^Write: .*$/mu, "");
  assert.notEqual(claude, other);
  assert.equal(without(claude), without(other));
  assert.ok(claude.includes(`\nWrite: ${at("widen-claude.md")}\n`), claude);
  assert.ok(!claude.includes("fork.md"), claude);

  wroteAll(widen);
  assert.deepEqual(stepOf("narrow"), []);
  write(at("options.md"), OPTIONS);
  passes(at("options.md"), "options");
  const deepen = stepOf("deepen");
  assert.deepEqual(
    deepen,
    ["1-1", "1-2"].map((id) => ({
      kind: "deepen",
      path: join(workdir, `prompts/deepen-${id}.md`),
      ...onClaude,
      write: at(`option-${id}.md`),
    })),
  );
  assert.ok(read(deepen[1]?.path ?? "").includes(`option: 1.2 of ${at("options.md")}`));

  wroteAll(deepen);
  assert.deepEqual(stepOf("choose"), []);
  write(
    at("options.md"),
    OPTIONS.replace("Dropped:", "### 1.3 No queue\n\nAsk again.\n\nDropped:"),
  );
  const late = stepOf("deepen");
  assert.deepEqual(
    late.map((entry) => entry.write),
    [at("option-1-3.md")],
  );
  wroteAll(late);
  write(at("comparison.md"), `## Approaches\n\n${blockText()}\n`);
  const doubt = stepOf("doubt");
  assert.deepEqual(doubt, [
    { kind: "doubt", path: join(workdir, "prompts/doubt.md"), ...onClaude, write: at("doubt.md") },
  ]);
  wroteAll(doubt);
  assert.deepEqual(stepOf("settle"), []);
  assert.deepEqual(phasesOf(workdir), [
    ["design", true],
    ["approaches", true],
  ]);

  assert.equal(flowJson("status", wt).next, "approaches");
  write(join(workdir, "design.md"), designText(`## Approaches\n\n${blockText()}`));
  passes(join(workdir, "design.md"), "design");
  assert.equal(flowJson("status", wt).next, "plan-file");
});

test("approaches stops with no-run, with no-fork and with malformed, and writes no prompt", () => {
  setup();
  assert.equal(flowJson("approaches", wt).reason, "no-run");
  const workdir = begun(...FROM_ISSUE, ...LEVEL);
  assert.equal(flowJson("approaches", wt).reason, "no-fork");
  write(join(workdir, "approaches/fork.md"), "x\n");
  write(join(workdir, "approaches/widen-claude.md"), "x\n");
  write(join(workdir, "approaches/widen-agy.md"), "Not run: agy unavailable\n");
  write(join(workdir, "approaches/options.md"), OPTIONS.replace("Dropped: none\n", ""));
  const d = flowJson("approaches", wt);
  assert.deepEqual([d.status, d.reason, codesOf(d.reasons)], ["stop", "malformed", ["dropped"]]);
  assert.ok(d.message.includes("options.md"), d.message);
  assert.ok(!existsSync(join(workdir, "prompts")));
});

test("approaches exits 1 in a run from a pull request, and flow.sh prompt writes none of its kinds", () => {
  const workdir = withFork();
  for (const kind of ["widen", "deepen", "doubt"]) {
    assert.equal(flow("prompt", wt, kind).status, 1, kind);
  }
  assert.ok(!existsSync(join(workdir, "prompts")));
  setup();
  const pr = ["--entry", "pr", "--base", "main", "--pr", "7", "--head", "f", "--mode", "normal"];
  begun(...pr, ...LEVEL);
  const result = flow("approaches", wt);
  assert.equal(result.status, 1, result.stdout);
});
