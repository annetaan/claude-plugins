import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COMMANDS,
  TIERS,
  modeOf,
  readBy,
  select,
  sourcesOf,
  touchedBy,
  type Mode,
  type Tier,
  type Touched,
} from "./tiers.ts";

const ROOT = join(import.meta.dirname, "..");

const ALL = Object.keys(TIERS);
const keysOf = (tiers: readonly Tier[]): readonly string[] =>
  Object.entries(TIERS)
    .filter(([, tier]) => tiers.includes(tier))
    .map(([name]) => name)
    .toSorted();
const commandsOf = (tiers: readonly Tier[]): readonly string[] =>
  COMMANDS.filter(({ tier }) => tiers.includes(tier)).map(({ name }) => name);
const MODES: readonly Mode[] = ["ci", "pr", "default", "full", "all"];
const NONE: Touched = { verify: false, model: false, replay: false };
const EACH: Touched = { verify: true, model: true, replay: true };

const read = (path: string): string | null => {
  try {
    return readFileSync(join(ROOT, path), "utf8");
  } catch {
    return null;
  }
};

const SOURCES = sourcesOf(
  ALL.map((name) => `tests/${name}`),
  read,
);
const touchedByOne = (path: string): Touched => touchedBy([path], SOURCES);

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
    const selection = select(ALL, mode, touched);
    const row = `${mode} ${JSON.stringify(touched)}`;
    assert.ok(selection.kind === "run", row);
    assert.deepEqual(selection.tests, keysOf(tiers), row);
    assert.deepEqual(
      selection.commands.map(({ name }) => name),
      commandsOf(tiers),
      row,
    );
  }
});

test("the model tier holds the model check and its test", () => {
  assert.deepEqual(commandsOf(["model"]), ["model-check"]);
  assert.deepEqual(keysOf(["model"]), ["model-check.test.ts"]);
});

test("the replay tier holds the replay alone", () => {
  assert.deepEqual(commandsOf(["replay"]), ["drive-replay"]);
  assert.deepEqual(keysOf(["replay"]), []);
});

test("each command starts a file of the repository or of its dev dependencies", () => {
  for (const { name, script } of COMMANDS) {
    assert.ok(script.startsWith("node_modules/.bin/") || read(script) !== null, name);
  }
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
    assert.deepEqual(touchedByOne(path), { ...NONE, verify: true }, path);
  }
  for (const path of [
    "plugins/annetaan/scripts/flow.ts",
    "plugins/drive-issues/scripts/pure/worktree-list.ts",
  ]) {
    assert.deepEqual(touchedByOne(path), NONE, path);
  }
  assert.deepEqual(touchedBy([], SOURCES), NONE);
});

test("touchedBy gives model for what the model check reads, and replay too for what both read", () => {
  for (const path of [
    "plugins/drive-issues/skills/drive/model/coordination.qnt",
    "pnpm-lock.yaml",
    ".github/actions/quint-evaluator/action.yml",
  ]) {
    assert.deepEqual(touchedByOne(path), { ...NONE, model: true, replay: true }, path);
  }
  for (const path of [
    "tools/model-check.sh",
    "tools/model-check.ts",
    "tools/model-verdict.ts",
    "tests/model-check.test.ts",
  ]) {
    assert.deepEqual(touchedByOne(path), { ...NONE, model: true }, path);
  }
  for (const path of [
    "package.json",
    "tests/run.ts",
    "plugins/drive-issues/skills/drive/model/README.md",
  ]) {
    assert.deepEqual(touchedByOne(path), NONE, path);
  }
});

test("touchedBy gives replay for each file the replay loads and for no other", () => {
  for (const path of [
    "tools/drive-replay.sh",
    "tools/drive-replay.ts",
    "tools/drive-replay-state.ts",
    ...["claim", "dashboard", "give-back", "pick", "standing"].map(
      (name) => `plugins/drive-issues/skills/drive/scripts/pure/${name}.ts`,
    ),
    ...SOURCES.replay,
  ]) {
    assert.deepEqual(touchedByOne(path), { ...NONE, replay: true }, path);
  }
  for (const path of [
    "plugins/drive-issues/skills/drive/scripts/pure/report.ts",
    "plugins/drive-issues/scripts/pure/pmset.ts",
    "plugins/drive-issues/skills/drive/scripts/drive.ts",
    "tests/drive-pick.test.ts",
  ]) {
    assert.deepEqual(touchedByOne(path), NONE, path);
  }
});

test("readBy follows the relative imports that load code, and stops at a file it cannot read", () => {
  const texts: ReadonlyMap<string, string> = new Map([
    [
      "a/entry.ts",
      [
        'import { join } from "node:path";',
        'import {\n  one,\n  two,\n} from "../b/one.ts";',
        'import type { Shape } from "./shape.ts";',
        'export { gone } from "./gone.ts";',
      ].join("\n"),
    ],
    ["b/one.ts", 'import { deep } from "./deep.ts";\nimport { entry } from "../a/entry.ts";'],
    ["b/deep.ts", "export const deep = 1;"],
    ["a/shape.ts", 'import { never } from "./never.ts";'],
  ]);
  assert.deepEqual(
    readBy(["a/entry.ts"], (path) => texts.get(path) ?? null),
    ["a/entry.ts", "a/gone.ts", "b/deep.ts", "b/one.ts"],
  );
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
