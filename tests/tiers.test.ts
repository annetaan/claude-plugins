import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { TIERS, modeOf, select, touchedBy, type Mode, type Tier, type Touched } from "./tiers.ts";

const ROOT = join(import.meta.dirname, "..");

const ALL = Object.keys(TIERS);
const keysOf = (tiers: readonly Tier[]): readonly string[] =>
  Object.entries(TIERS)
    .filter(([, tier]) => tiers.includes(tier))
    .map(([name]) => name)
    .toSorted();
const MODES: readonly Mode[] = ["ci", "pr", "default", "full", "all"];
const NONE: Touched = { verify: false, model: false, replay: false };
const EACH: Touched = { verify: true, model: true, replay: true };

const filesOf = (mode: Mode, touched: Touched): readonly string[] => {
  const selection = select(ALL, mode, touched);
  assert.equal(selection.kind, "run");
  return selection.kind === "run" ? selection.files : [];
};

test("each mode runs its own tiers, and the verify, model and replay tiers only as its row says", () => {
  const rows: readonly (readonly [Mode, Touched, readonly Tier[]])[] = [
    ["ci", NONE, ["ci"]],
    ["ci", { ...NONE, verify: true }, ["ci"]],
    ["ci", { ...NONE, replay: true }, ["ci"]],
    ["ci", EACH, ["ci", "model"]],
    ["pr", NONE, ["ci"]],
    ["pr", { ...NONE, verify: true }, ["ci"]],
    ["pr", { ...NONE, model: true }, ["ci", "model"]],
    ["pr", { ...NONE, replay: true }, ["ci", "replay"]],
    ["pr", EACH, ["ci", "model", "replay"]],
    ["default", NONE, ["ci", "full"]],
    ["default", { ...NONE, verify: true }, ["ci", "full", "verify"]],
    ["default", { ...NONE, model: true }, ["ci", "full", "model"]],
    ["default", { ...NONE, replay: true }, ["ci", "full", "replay"]],
    ["default", EACH, ["ci", "full", "verify", "model", "replay"]],
    ["full", NONE, ["ci", "full"]],
    ["full", EACH, ["ci", "full", "verify"]],
    ["all", NONE, ["ci", "full", "verify"]],
    ["all", EACH, ["ci", "full", "verify"]],
  ];
  for (const [mode, touched, tiers] of rows) {
    assert.deepEqual(filesOf(mode, touched), keysOf(tiers), `${mode} ${JSON.stringify(touched)}`);
  }
});

test("the model tier holds the model check and its test", () => {
  assert.deepEqual(keysOf(["model"]), ["model-check.sh", "model-check.test.ts"]);
});

test("the replay tier holds the replay alone", () => {
  assert.deepEqual(keysOf(["replay"]), ["drive-replay.sh"]);
});

test("a file with no entry is unlisted in every mode", () => {
  for (const mode of MODES) {
    assert.deepEqual(select([...ALL, "x.test.ts"], mode, NONE), {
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
      NONE,
    ),
    { kind: "stray", unlisted: [], missing: ["ts.test.ts"] },
  );
});

test("touchedBy gives verify for the lock, clock, fetch and worktree scripts of every plugin and nothing else", () => {
  for (const path of [
    ...["annetaan", "drive-issues"].flatMap((plugin) =>
      ["lock.ts", "clock.ts", "fetch.ts"].map((name) => `plugins/${plugin}/scripts/${name}`),
    ),
    "plugins/annetaan/scripts/worktree.ts",
    "plugins/annetaan/scripts/worktrees.ts",
    "plugins/drive-issues/skills/settings/scripts/worktree.ts",
  ]) {
    assert.deepEqual(touchedBy([path]), { ...NONE, verify: true }, path);
  }
  for (const path of [
    "plugins/annetaan/scripts/flow.ts",
    "plugins/drive-issues/scripts/pure/worktree-list.ts",
  ]) {
    assert.deepEqual(touchedBy([path]), NONE, path);
  }
  assert.deepEqual(touchedBy([]), NONE);
});

test("touchedBy gives model for what the model check reads, and replay too for what both read", () => {
  for (const path of [
    "plugins/drive-issues/skills/drive/model/coordination.qnt",
    "pnpm-lock.yaml",
    ".github/actions/quint-evaluator/action.yml",
  ]) {
    assert.deepEqual(touchedBy([path]), { ...NONE, model: true, replay: true }, path);
  }
  assert.deepEqual(touchedBy(["tests/model-check.ts"]), { ...NONE, model: true });
  for (const path of [
    "package.json",
    "tests/run.ts",
    "plugins/drive-issues/skills/drive/model/README.md",
  ]) {
    assert.deepEqual(touchedBy([path]), NONE, path);
  }
});

const IMPORT = /^(?:import|export) (?!type )[^;]*?from "(\.[^"]+)";/gmu;

const valueImportsOf = (path: string): readonly string[] =>
  [...readFileSync(join(ROOT, path), "utf8").matchAll(IMPORT)].map(([, target]) =>
    posix.join(posix.dirname(path), target ?? ""),
  );

const closureOf = (entries: readonly string[]): readonly string[] => {
  const reached = new Set(entries);
  for (const path of reached) {
    for (const target of valueImportsOf(path)) {
      reached.add(target);
    }
  }
  return [...reached].toSorted();
};

test("touchedBy gives replay for each file the replay runs", () => {
  const reached = closureOf(["tests/drive-replay.ts"]);
  for (const name of ["claim", "dashboard", "give-back", "pick", "standing"]) {
    assert.ok(reached.includes(`plugins/drive-issues/skills/drive/scripts/pure/${name}.ts`), name);
  }
  assert.deepEqual(
    reached.filter((path) => !touchedBy([path]).replay),
    [],
  );
  assert.deepEqual(touchedBy(["tests/drive-replay.sh"]), { ...NONE, replay: true });
  assert.deepEqual(touchedBy(["plugins/drive-issues/skills/drive/scripts/pure/report.ts"]), {
    ...NONE,
    replay: true,
  });
});

test("touchedBy gives no replay for a plugin script the replay does not run", () => {
  for (const path of [
    "plugins/drive-issues/scripts/pure/pmset.ts",
    "plugins/drive-issues/skills/drive/scripts/drive.ts",
    "tests/drive-pick.test.ts",
  ]) {
    assert.deepEqual(touchedBy([path]), NONE, path);
  }
});

test("modeOf takes nothing, ci, pr, full or all, and refuses the rest", () => {
  assert.equal(modeOf([]), "default");
  assert.equal(modeOf(["ci"]), "ci");
  assert.equal(modeOf(["pr"]), "pr");
  assert.equal(modeOf(["full"]), "full");
  assert.equal(modeOf(["all"]), "all");
  assert.equal(modeOf(["model"]), null);
  assert.equal(modeOf(["ci", "all"]), null);
  assert.equal(modeOf(["default"]), null);
});
