import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  COMMANDS,
  modeOf,
  readBy,
  select,
  sourcesOf,
  tierOf,
  touchedBy,
  type Mode,
  type Tier,
  type Touched,
} from "../tiers.ts";

const ROOT = join(import.meta.dirname, "../..");

const PLUGINS = ["annetaan", "drive-issues"];
const PLACED: Readonly<Record<Tier, readonly string[]>> = {
  quick: ["tests/annetaan/a.test.ts", "tests/repository/b.test.ts"],
  slow: ["tests/annetaan/a.slow.test.ts", "tests/drive-issues/c.slow.test.ts"],
  race: ["tests/repository/b.race.test.ts"],
  model: ["tests/repository/d.model.test.ts"],
  replay: [],
  ffmpeg: ["tests/annetaan/e.ffmpeg.test.ts"],
};
const ALL = Object.values(PLACED).flat();
const commandsOf = (tiers: readonly Tier[]): readonly string[] =>
  COMMANDS.filter(({ tier }) => tiers.includes(tier)).map(({ name }) => name);
const MODES: readonly Mode[] = ["commit", "push", "pull-request", "runtime", "main"];
const NONE: Touched = { race: false, model: false, replay: false };
const EACH: Touched = { race: true, model: true, replay: true };

const read = (path: string): string | null => {
  try {
    return readFileSync(join(ROOT, path), "utf8");
  } catch {
    return null;
  }
};

const REPOSITORY_TESTS = readdirSync(join(ROOT, "tests"), { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".test.ts"))
  .map((path) => `tests/${path}`);
const SOURCES = sourcesOf(REPOSITORY_TESTS, read);
const touchedByOne = (path: string): Touched => touchedBy([path], SOURCES);

test("each mode runs its own tiers, and the race, model and replay tiers only as its row says", () => {
  const rows: readonly (readonly [Mode, Touched, readonly Tier[]])[] = [
    ["commit", NONE, ["quick"]],
    ["commit", { ...NONE, race: true }, ["quick"]],
    ["commit", { ...NONE, replay: true }, ["quick"]],
    ["commit", EACH, ["quick", "model"]],
    ["pull-request", NONE, ["quick"]],
    ["pull-request", { ...NONE, race: true }, ["quick"]],
    ["pull-request", { ...NONE, model: true }, ["quick", "model"]],
    ["pull-request", { ...NONE, replay: true }, ["quick", "replay"]],
    ["pull-request", EACH, ["quick", "model", "replay"]],
    ["push", NONE, ["quick", "slow"]],
    ["push", { ...NONE, race: true }, ["quick", "slow", "race"]],
    ["push", { ...NONE, model: true }, ["quick", "slow", "model"]],
    ["push", { ...NONE, replay: true }, ["quick", "slow", "replay"]],
    ["push", EACH, ["quick", "slow", "race", "model", "replay"]],
    ["runtime", NONE, ["quick", "slow"]],
    ["runtime", EACH, ["quick", "slow", "race"]],
    ["main", NONE, ["quick", "slow", "race"]],
    ["main", EACH, ["quick", "slow", "race"]],
  ];
  for (const [mode, touched, tiers] of rows) {
    const selection = select(ALL, PLUGINS, mode, touched);
    const row = `${mode} ${JSON.stringify(touched)}`;
    assert.ok(selection.kind === "run", row);
    assert.deepEqual(selection.tests, tiers.flatMap((tier) => PLACED[tier]).toSorted(), row);
    assert.deepEqual(
      selection.commands.map(({ name }) => name),
      commandsOf(tiers),
      row,
    );
  }
});

test("the model tier holds the model check and its test", () => {
  assert.deepEqual(commandsOf(["model"]), ["model-check"]);
  assert.deepEqual(
    REPOSITORY_TESTS.filter((path) => tierOf(path) === "model"),
    ["tests/repository/model-check.model.test.ts"],
  );
});

test("the replay tier holds the replay alone", () => {
  assert.deepEqual(commandsOf(["replay"]), ["drive-replay"]);
});

test("no command stands in the ffmpeg tier", () => {
  assert.deepEqual(commandsOf(["ffmpeg"]), []);
});

test("tierOf reads the tier from the infix of a test's name, and gives null for any other infix", () => {
  const rows: readonly (readonly [string, Tier | null])[] = [
    ["x.test.ts", "quick"],
    ["x.slow.test.ts", "slow"],
    ["x.race.test.ts", "race"],
    ["x.model.test.ts", "model"],
    ["x.ffmpeg.test.ts", "ffmpeg"],
    ["x.quick.test.ts", null],
    ["x.replay.test.ts", null],
    ["x.fast.test.ts", null],
    ["x.y.slow.test.ts", null],
    ["x.ts", null],
  ];
  for (const [name, tier] of rows) {
    assert.equal(tierOf(`tests/annetaan/${name}`), tier, name);
  }
});

test("each command starts a file of the repository or of its dev dependencies", () => {
  for (const { name, script } of COMMANDS) {
    assert.ok(script.startsWith("node_modules/.bin/") || read(script) !== null, name);
  }
});

test("a test outside the directories of the plugins and of the repository, or with an unknown infix, is stray in every mode", () => {
  for (const mode of MODES) {
    for (const path of [
      "tests/x.test.ts",
      "tests/helpers/x.test.ts",
      "tests/annetaan/x.fast.test.ts",
    ]) {
      assert.deepEqual(
        select([...ALL, path], PLUGINS, mode, NONE),
        { kind: "stray", paths: [path] },
        `${mode} ${path}`,
      );
    }
  }
  assert.deepEqual(select(["tests/z.test.ts", ...ALL, "tests/a.test.ts"], PLUGINS, "push", NONE), {
    kind: "stray",
    paths: ["tests/a.test.ts", "tests/z.test.ts"],
  });
});

test("touchedBy gives race for the lock, clock, fetch and worktree scripts of every plugin and nothing else", () => {
  for (const path of [
    ...["annetaan", "drive-issues"].flatMap((plugin) =>
      ["lock.ts", "clock.ts", "fetch.ts"].map((name) => `plugins/${plugin}/scripts/${name}`),
    ),
    "plugins/annetaan/scripts/worktree.ts",
    "plugins/annetaan/scripts/worktrees.ts",
    "plugins/drive-issues/skills/settings/scripts/worktree.ts",
  ]) {
    assert.deepEqual(touchedByOne(path), { ...NONE, race: true }, path);
  }
  for (const path of [
    "plugins/annetaan/skills/workflow/scripts/flow.ts",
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
    "tests/repository/model-check.model.test.ts",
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
    "tests/drive-issues/drive-pick.test.ts",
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

test("modeOf takes nothing, commit, pull-request, runtime or main, and refuses the rest", () => {
  assert.equal(modeOf([]), "push");
  assert.equal(modeOf(["commit"]), "commit");
  assert.equal(modeOf(["pull-request"]), "pull-request");
  assert.equal(modeOf(["runtime"]), "runtime");
  assert.equal(modeOf(["main"]), "main");
  assert.equal(modeOf(["push"]), null);
  assert.equal(modeOf(["model"]), null);
  assert.equal(modeOf(["commit", "main"]), null);
});
