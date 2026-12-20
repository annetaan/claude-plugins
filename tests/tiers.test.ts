import { test } from "node:test";
import assert from "node:assert/strict";
import { TIERS, modeOf, select, touchedBy, type Mode, type Tier, type Touched } from "./tiers.ts";

const ALL = Object.keys(TIERS);
const keysOf = (tiers: readonly Tier[]): readonly string[] =>
  Object.entries(TIERS)
    .filter(([, tier]) => tiers.includes(tier))
    .map(([name]) => name)
    .toSorted();
const MODES: readonly Mode[] = ["ci", "default", "full", "all"];
const NEITHER: Touched = { verify: false, model: false };
const BOTH: Touched = { verify: true, model: true };

const filesOf = (mode: Mode, touched: Touched): readonly string[] => {
  const selection = select(ALL, mode, touched);
  assert.equal(selection.kind, "run");
  return selection.kind === "run" ? selection.files : [];
};

test("each mode runs its own tiers, and the verify and model tiers only as its row says", () => {
  const rows: readonly (readonly [Mode, Touched, readonly Tier[]])[] = [
    ["ci", NEITHER, ["ci"]],
    ["ci", { verify: true, model: false }, ["ci"]],
    ["ci", BOTH, ["ci", "model"]],
    ["default", NEITHER, ["ci", "full"]],
    ["default", { verify: true, model: false }, ["ci", "full", "verify"]],
    ["default", { verify: false, model: true }, ["ci", "full", "model"]],
    ["default", BOTH, ["ci", "full", "verify", "model"]],
    ["full", NEITHER, ["ci", "full"]],
    ["full", BOTH, ["ci", "full", "verify"]],
    ["all", NEITHER, ["ci", "full", "verify"]],
    ["all", BOTH, ["ci", "full", "verify"]],
  ];
  for (const [mode, touched, tiers] of rows) {
    assert.deepEqual(filesOf(mode, touched), keysOf(tiers), `${mode} ${JSON.stringify(touched)}`);
  }
});

test("the model tier holds the model check and its test", () => {
  assert.deepEqual(keysOf(["model"]), ["model-check.sh", "model-check.test.ts"]);
});

test("a file with no entry is unlisted in every mode", () => {
  for (const mode of MODES) {
    assert.deepEqual(select([...ALL, "x.test.ts"], mode, NEITHER), {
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
      NEITHER,
    ),
    { kind: "stray", unlisted: [], missing: ["ts.test.ts"] },
  );
});

test("touchedBy gives verify for the lock, clock, fetch and worktree paths and nothing else", () => {
  for (const name of ["lock.ts", "clock.ts", "fetch.ts", "worktrees.ts"]) {
    assert.deepEqual(touchedBy([`plugins/annetaan/scripts/${name}`]), {
      verify: true,
      model: false,
    });
  }
  assert.deepEqual(touchedBy(["plugins/annetaan/scripts/flow.ts"]), NEITHER);
  assert.deepEqual(touchedBy([]), NEITHER);
});

test("touchedBy gives model for what the model check reads and nothing else", () => {
  for (const path of [
    "plugins/annetaan/skills/ex-drive/model/coordination.qnt",
    "pnpm-lock.yaml",
    "tests/model-check.ts",
    ".github/actions/quint-evaluator/action.yml",
  ]) {
    assert.deepEqual(touchedBy([path]), { verify: false, model: true }, path);
  }
  for (const path of [
    "package.json",
    "tests/run.ts",
    "plugins/annetaan/skills/ex-drive/model/README.md",
  ]) {
    assert.deepEqual(touchedBy([path]), NEITHER, path);
  }
});

test("modeOf takes nothing, ci, full or all, and refuses the rest", () => {
  assert.equal(modeOf([]), "default");
  assert.equal(modeOf(["ci"]), "ci");
  assert.equal(modeOf(["full"]), "full");
  assert.equal(modeOf(["all"]), "all");
  assert.equal(modeOf(["model"]), null);
  assert.equal(modeOf(["ci", "all"]), null);
  assert.equal(modeOf(["default"]), null);
});
