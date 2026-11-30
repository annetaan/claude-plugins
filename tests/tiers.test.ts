import { test } from "node:test";
import assert from "node:assert/strict";
import { TIERS, modeOf, select, touches, type Mode, type Tier } from "./tiers.ts";

const ALL = Object.keys(TIERS);
const keysOf = (tiers: readonly Tier[]): readonly string[] =>
  Object.entries(TIERS)
    .filter(([, tier]) => tiers.includes(tier))
    .map(([name]) => name)
    .toSorted();
const MODES: readonly Mode[] = ["ci", "default", "all"];

test("ci mode runs the ci entries only", () => {
  assert.deepEqual(select(ALL, "ci", true), { kind: "run", files: keysOf(["ci"]) });
});

test("a file with no entry is unlisted in every mode", () => {
  for (const mode of MODES) {
    assert.deepEqual(select([...ALL, "x.test.ts"], mode, false), {
      kind: "stray",
      unlisted: ["x.test.ts"],
      missing: [],
    });
  }
});

test("an entry with no file is missing", () => {
  assert.deepEqual(
    select(
      ALL.filter((name) => name !== "ts.test.ts"),
      "default",
      false,
    ),
    { kind: "stray", unlisted: [], missing: ["ts.test.ts"] },
  );
});

test("default adds verify only when touched", () => {
  const untouched = select(ALL, "default", false);
  const touched = select(ALL, "default", true);
  assert.equal(untouched.kind, "run");
  assert.equal(touched.kind, "run");
  if (untouched.kind !== "run" || touched.kind !== "run") {
    return;
  }
  assert.deepEqual(untouched.files, keysOf(["ci", "full"]));
  assert.deepEqual(
    touched.files.filter((name) => !untouched.files.includes(name)),
    keysOf(["verify"]),
  );
});

test("all runs every entry", () => {
  assert.deepEqual(select(ALL, "all", false), { kind: "run", files: ALL.toSorted() });
});

test("touches matches the lock, clock, fetch and worktree paths and nothing else", () => {
  assert.equal(touches(["plugins/annetaan/scripts/lock.ts"]), true);
  assert.equal(touches(["plugins/annetaan/scripts/clock.ts"]), true);
  assert.equal(touches(["plugins/annetaan/scripts/fetch.ts"]), true);
  assert.equal(touches(["plugins/annetaan/skills/workflow/scripts/worktrees.ts"]), true);
  assert.equal(touches(["plugins/annetaan/skills/workflow/scripts/flow.ts"]), false);
  assert.equal(touches([]), false);
});

test("modeOf takes nothing, ci or all, and refuses the rest", () => {
  assert.equal(modeOf([]), "default");
  assert.equal(modeOf(["ci"]), "ci");
  assert.equal(modeOf(["all"]), "all");
  assert.equal(modeOf(["full"]), null);
  assert.equal(modeOf(["ci", "all"]), null);
  assert.equal(modeOf(["default"]), null);
});
