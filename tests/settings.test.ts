import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";

const script = join(import.meta.dirname, "../plugins/annetaan/scripts/settings.sh");

const tmp = mkdtempSync(join(tmpdir(), "settings-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
mkdirSync(home);
const env = {
  ...process.env,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};
const bin = join(tmp, "bin");
const fakePath = `${bin}:${process.env["PATH"] ?? ""}`;
const ghArgs = join(tmp, "gh-args");

const origin = join(tmp, "origin.git");
const seed = join(tmp, "seed");
const clone = join(tmp, "clone");
const plain = join(tmp, "plain");
const FILE = ".claude/annetaan-settings.md";

const gitResult = (cwd: string, ...args: readonly string[]) =>
  spawnSync("git", args, { cwd, env, encoding: "utf8" });

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = gitResult(cwd, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const captured = (text: string): string => text.replace(/\n+$/, "");

const lines = (text: string): string[] => {
  const all = text.split("\n");
  return all.at(-1) === "" ? all.slice(0, -1) : all;
};

const printed = (result: SpawnSyncReturns<string>): string => {
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  return result.stdout;
};

git(tmp, "init", "-q", "--bare", "-b", "trunk", origin);
assert.equal(gitResult(tmp, "clone", "-q", origin, seed).status, 0);
git(seed, "checkout", "-q", "-b", "trunk");
writeFileSync(join(seed, "README.md"), "readme\n");
git(seed, "add", "README.md");
git(seed, "commit", "-q", "-m", "init");
git(seed, "push", "-q", "origin", "trunk");
git(tmp, "clone", "-q", origin, clone);
git(clone, "checkout", "-q", "-b", "feat");

mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
if [ "$1" = "api" ]; then
  printf '%s\\n' "$*" >> "$FX_GH_ARGS"
  if [ -n "\${FX_GH_COMMENTS_FAIL:-}" ]; then echo "gh: comments unreachable" >&2; exit 1; fi
  printf '%s' "\${FX_GH_COMMENTS:-}"
  exit 0
fi
printf '%s\\n' "$*" > "$FX_GH_ARGS"
if [ -n "\${FX_GH_FAIL:-}" ]; then echo "gh: not logged in" >&2; exit 1; fi
printf '%s\\n' "$FX_GH_JSON"
`,
  { mode: 0o755 },
);

const publish = (text: string | Buffer): void => {
  mkdirSync(join(seed, ".claude"), { recursive: true });
  writeFileSync(join(seed, FILE), Buffer.concat([Buffer.from(text), Buffer.from("\n")]));
  git(seed, "add", FILE);
  git(seed, "commit", "-q", "-m", "level");
  git(seed, "push", "-q", "origin", "trunk");
};

const levelFile = (level: string, evaluated: string, reviewBy: string, runners = ""): string =>
  `---\nlevel: ${level}\n${runners}evaluated: ${evaluated}\nreview-by: ${reviewBy}\n---\nrationale`;

const DEFAULT_RUNNERS = {
  "workflow-design": "claude",
  "workflow-design-reviewer": "agy",
  "issue-planner": "agy",
};

type Setting = {
  model: string;
  effort: string;
  fallback: { model: string; effort: string } | null;
};

type Shown = {
  level: string;
  source: string;
  warning: string | null;
  ref: string;
  evaluated: string;
  reviewBy: string;
  runners: Record<string, string>;
  express: boolean;
  decisions: string;
  driveRuns: { runs: number | null; problem: string | null; lines: readonly string[] };
  kept: readonly string[];
  line: string;
  agents: Record<string, Setting>;
  seats: Record<string, Setting>;
};

const showIn = (dir: string, ...args: readonly string[]): Shown =>
  JSON.parse(
    printed(spawnSync("bash", [script, "show", dir, ...args], { cwd: tmp, env, encoding: "utf8" })),
  );

const show = (...args: readonly string[]): Shown => showIn(clone, ...args);

const levelSource = (d: Shown): string => `${d.level} ${d.source}`;

const oneLineWarning = (d: Shown): void => {
  assert.equal(typeof d.warning, "string", JSON.stringify(d));
  assert.ok(!(d.warning ?? "").includes("\n"), JSON.stringify(d));
};

const exitsOne = (...args: readonly string[]): void => {
  const result = spawnSync("bash", [script, ...args], { cwd: tmp, env, encoding: "utf8" });
  assert.equal(result.status, 1, `settings.sh ${args.join(" ")}: ${result.stdout}${result.stderr}`);
};

type Fixture = {
  json: string;
  fail?: boolean;
  comments?: string;
  commentsFail?: boolean;
  args?: readonly string[];
};

const history = (dir: string, fx: Fixture) =>
  spawnSync("bash", [script, "history", dir, ...(fx.args ?? [])], {
    cwd: tmp,
    env: {
      ...env,
      PATH: fakePath,
      FX_GH_ARGS: ghArgs,
      FX_GH_JSON: fx.json,
      ...(fx.fail === true ? { FX_GH_FAIL: "1" } : {}),
      ...(fx.comments === undefined ? {} : { FX_GH_COMMENTS: fx.comments }),
      ...(fx.commentsFail === true ? { FX_GH_COMMENTS_FAIL: "1" } : {}),
    },
    encoding: "utf8",
  });

const PR_FIELDS = "number,url,title,body,mergedAt,mergeCommit,headRefName,labels";

const merged = (number: number, mergedAt: string, body: string) => ({
  number,
  url: `u${number}`,
  title: `pr ${number}`,
  body,
  mergedAt,
  mergeCommit: null,
  headRefName: `feat/${number}`,
  labels: [],
});

const listHistory = (fx: Fixture) => JSON.parse(printed(history(clone, fx)));

const dot = "·";
const line = (
  level: string,
  source: string,
  r: number,
  f: number,
  runner = "claude",
  t = 1,
): string =>
  `Level: ${level} (${source}) ${dot} design ${runner} ${dot} tasks ${t} ${dot} rounds ${r} ${dot} findings ${f}`;

const prs = JSON.stringify([
  merged(
    1,
    "2026-11-10T00:00:00Z",
    `Implements #3\nPart of #1\n\n${line("high", "default", 9, 9)}\n\nbody\n\n${line("standard", "file", 3, 4, "claude", 2)}\n`,
  ),
  merged(2, "2026-11-05T00:00:00Z", `x\n\n${line("high", "override", 2, 3)}`),
  merged(3, "2026-11-06T00:00:00Z", "no line here"),
  merged(4, "2026-11-08T00:00:00Z", `a\r\n\r\n${line("standard", "file", 4, 1)}\r\n`),
  merged(5, "2026-11-09T00:00:00Z", line("standard", "override", 1, 0)),
  merged(6, "2026-11-11T00:00:00Z", `x\n\nLevel: 2 (file) ${dot} rounds 1 ${dot} findings 0\n`),
]);

test("show: no file on origin gives standard from default with no warning", () => {
  const d = show();
  assert.equal(d.level, "standard");
  assert.equal(d.source, "default");
  assert.equal(d.warning, null);
  assert.equal(d.ref, "origin/trunk");
  assert.deepEqual(d.runners, DEFAULT_RUNNERS);
});

test("show: the file on origin's default branch gives its level from file", () => {
  publish(levelFile("high", "2026-11-20", "2099-02-18"));
  const d = show();
  assert.equal(levelSource(d), "high file");
  assert.equal(`${d.evaluated} ${d.reviewBy}`, "2026-11-20 2099-02-18");
  assert.equal(d.warning, null);
});

test("show: a working-tree or feature-branch copy is ignored", () => {
  mkdirSync(join(clone, ".claude"), { recursive: true });
  writeFileSync(join(clone, FILE), levelFile("standard", "2026-11-20", "2099-02-18"));
  git(clone, "add", FILE);
  git(clone, "commit", "-q", "-m", "local level");
  assert.equal(levelSource(show()), "high file");
});

test("show: <level> overrides with source override", () => {
  assert.equal(levelSource(show("standard")), "standard override");
});

test("show: a past review-by warns and keeps the level", () => {
  publish(levelFile("standard", "2020-01-01", "2020-03-31"));
  const d = show();
  assert.equal(levelSource(d), "standard file");
  assert.ok(d.warning?.includes("review-by 2020-03-31 has passed"), JSON.stringify(d));
});

test("show: an invalid file, a numeric level included, falls back to standard with a warning", () => {
  publish(levelFile("2", "2026-11-20", "2099-02-18"));
  const numeric = show();
  assert.equal(levelSource(numeric), "standard default");
  assert.ok(
    numeric.warning?.includes(`origin/trunk:${FILE}: level is not standard or high; ignored`),
    JSON.stringify(numeric),
  );
  publish(levelFile("high", "yesterday", "2099-02-18"));
  const date = show();
  assert.equal(levelSource(date), "standard default");
  assert.ok(date.warning?.includes("ignored"), JSON.stringify(date));
  publish(
    Buffer.concat([
      Buffer.from("---\nlevel: high"),
      Buffer.from([0xe9]),
      Buffer.from("\nevaluated: 2026-11-20\nreview-by: 2099-02-18\n---\nrationale"),
    ]),
  );
  const latin = show();
  assert.equal(levelSource(latin), "standard default");
  oneLineWarning(latin);
});

test("show: runners come per role from the file, the rest from the defaults, and stay under a level override", () => {
  publish(
    levelFile(
      "high",
      "2026-11-20",
      "2099-02-18",
      "runners:\n  workflow-design: agy\n  workflow-design-reviewer: claude\n  issue-planner: claude\n",
    ),
  );
  const full = {
    "workflow-design": "agy",
    "workflow-design-reviewer": "claude",
    "issue-planner": "claude",
  };
  assert.deepEqual(show().runners, full);
  assert.deepEqual(show("standard").runners, full);
  assert.equal(levelSource(show()), "high file");
  publish(levelFile("high", "2026-11-20", "2099-02-18", "runners:\n  issue-planner: claude\n"));
  const partial = show();
  assert.equal(levelSource(partial), "high file");
  assert.deepEqual(partial.runners, { ...DEFAULT_RUNNERS, "issue-planner": "claude" });
  assert.equal("runner" in partial, false);
});

test("show: drive-runs on the default branch is in driveRuns with its line, and not in kept", () => {
  publish(levelFile("high", "2026-11-20", "2099-02-18", "drive-runs: 4\n"));
  const d = show();
  assert.deepEqual(d.driveRuns, { runs: 4, problem: null, lines: ["drive-runs: 4"] });
  assert.deepEqual(d.kept, []);
});

test("show: a legacy runner line, a role named twice or a bad value ignores the file with a warning", () => {
  const cases = [
    ["runner: claude\n", "runner is replaced by runners"],
    ["runners: agy\n", "runners must be a role mapping"],
    ["runners:\n  issue-planner: codex\n", "runner for issue-planner is not agy or claude"],
    [
      "runners:\n  issue-planner: agy\n  issue-planner: agy\n",
      "duplicate runner role: issue-planner",
    ],
  ] as const;
  for (const [block, why] of cases) {
    publish(levelFile("high", "2026-11-20", "2099-02-18", block));
    const d = show();
    assert.equal(levelSource(d), "standard default", block);
    assert.deepEqual(d.runners, DEFAULT_RUNNERS, block);
    assert.ok(d.warning?.includes(`origin/trunk:${FILE}: ${why}; ignored`), JSON.stringify(d));
  }
});

test("show: an unknown runner role keeps the rest of the file", () => {
  publish(
    levelFile(
      "high",
      "2026-11-20",
      "2099-02-18",
      "runners:\n  workflow-worker: agy\n  issue-planner: claude\nexpress: true\ndecisions: pr\n",
    ),
  );
  const d = show();
  assert.equal(levelSource(d), "high file");
  assert.deepEqual(d.runners, { ...DEFAULT_RUNNERS, "issue-planner": "claude" });
  assert.deepEqual([d.express, d.decisions], [true, "pr"]);
  oneLineWarning(d);
  assert.equal(
    d.warning,
    `origin/trunk:${FILE}: unknown runner role: workflow-worker; use workflow-design, workflow-design-reviewer or issue-planner`,
  );
});

test("show: a byte that is not UTF-8 in the rationale keeps the file's level", () => {
  publish(
    Buffer.concat([
      Buffer.from(`${levelFile("standard", "2026-11-20", "2099-02-18")}\nRationale: caf`),
      Buffer.from([0xe9]),
      Buffer.from(" in latin-1"),
    ]),
  );
  assert.equal(levelSource(show()), "standard file");
});

test("show: an unreachable origin falls back to standard with a one-line warning", () => {
  git(clone, "remote", "set-url", "origin", join(tmp, "gone.git"));
  const d = show();
  assert.equal(levelSource(d), "standard default");
  assert.ok(d.warning?.includes("cannot read origin's default branch"), JSON.stringify(d));
  assert.ok(d.warning?.includes("; level standard unless overridden"), JSON.stringify(d));
  assert.deepEqual(d.runners, DEFAULT_RUNNERS);
  oneLineWarning(d);
  assert.equal(levelSource(show("standard")), "standard override");
  git(clone, "remote", "set-url", "origin", origin);
  const noOrigin = join(tmp, "no-origin");
  git(tmp, "init", "-q", noOrigin);
  const bare = showIn(noOrigin);
  assert.equal(levelSource(bare), "standard default");
  oneLineWarning(bare);
});

test("show: a numeric level and a directory outside a clone exit 1", () => {
  for (const n of ["1", "2", "3", "4"]) {
    exitsOne("show", clone, n);
  }
  mkdirSync(plain);
  exitsOne("show", plain);
});

test("show: line reads level <level> (<source>) from file, override and default", () => {
  publish(levelFile("high", "2026-11-20", "2099-02-18"));
  assert.equal(show().line, "level high (file)");
  assert.equal(show("standard").line, "level standard (override)");
  const noOrigin = join(tmp, "no-origin-line");
  git(tmp, "init", "-q", noOrigin);
  assert.equal(showIn(noOrigin).line, "level standard (default)");
});

const levels = ["standard", "high"] as const;

test("show: agents holds the levelled agents with the table's values at standard and high", () => {
  const want = {
    standard: {
      "workflow-design": ["opus", "medium"],
      "workflow-design-reviewer": ["opus", "medium"],
      "issue-planner": ["opus", "medium"],
      "workflow-worker": ["opus", "medium"],
    },
    high: {
      "workflow-design": ["fable", "medium"],
      "workflow-design-reviewer": ["fable", "medium"],
      "issue-planner": ["fable", "medium"],
      "workflow-worker": ["opus", "high"],
    },
  };
  for (const level of levels) {
    const got = Object.fromEntries(
      Object.entries(show(level).agents).map(([name, agent]) => [
        name,
        [agent.model, agent.effort],
      ]),
    );
    assert.deepEqual(got, want[level], level);
  }
});

test("show: seats is a at standard and a, b at high, each with its model and effort", () => {
  const a = { model: "opus", effort: "high", fallback: null };
  const b = { model: "fable", effort: "medium", fallback: { model: "opus", effort: "medium" } };
  const want = { standard: { a }, high: { a, b } };
  for (const level of levels) {
    const { seats } = show(level);
    assert.deepEqual(seats, want[level], level);
    assert.deepEqual(Object.keys(seats), Object.keys(want[level]), level);
  }
});

test("show: every entry of agents and seats carries fallback opus at its effort when its model is fable, and null otherwise", () => {
  for (const level of levels) {
    const { agents, seats } = show(level);
    const entries = [...Object.entries(agents), ...Object.entries(seats)];
    for (const [name, { model, effort, fallback }] of entries) {
      assert.deepEqual(
        fallback,
        model === "fable" ? { model: "opus", effort } : null,
        `${level} ${name}`,
      );
    }
    if (level === "high") {
      assert.ok(
        entries.some(([, entry]) => entry.fallback !== null),
        JSON.stringify(entries),
      );
    }
  }
});

test("history: no file on origin gives since null and no --search", () => {
  git(seed, "rm", "-q", FILE);
  git(seed, "commit", "-q", "-m", "no level");
  git(seed, "push", "-q", "origin", "trunk");
  const d = listHistory({ json: "[]" });
  assert.equal(d.status, "ok");
  assert.equal(d.since, null);
  const args = readFileSync(ghArgs, "utf8");
  assert.ok(!args.includes("--search"), args);
  assert.deepEqual(lines(args), [`pr list --state merged --limit 1000 --json ${PR_FIELDS}`]);
});

test("history: evaluated on origin gives --search merged:>2026-11-01 and since", () => {
  publish(levelFile("standard", "2026-11-01", "2099-02-18"));
  const d = listHistory({ json: "[]" });
  assert.equal(d.since, "2026-11-01");
  const args = readFileSync(ghArgs, "utf8");
  assert.ok(args.includes("--search merged:>2026-11-01"), args);
});

test("history: a bad runner ignores the file and gives since null and no --search", () => {
  publish(levelFile("standard", "2026-11-01", "2099-02-18", "runners:\n  issue-planner: codex\n"));
  const d = listHistory({ json: "[]" });
  assert.equal(d.status, "ok");
  assert.equal(d.since, null);
  const args = readFileSync(ghArgs, "utf8");
  assert.ok(!args.includes("--search"), args);
  assert.ok(lines(args).includes(`pr list --state merged --limit 1000 --json ${PR_FIELDS}`), args);
});

test("history: an unknown runner role keeps the evaluated date", () => {
  publish(levelFile("standard", "2026-11-01", "2099-02-18", "runners:\n  workflow-worker: agy\n"));
  const d = listHistory({ json: "[]" });
  assert.equal(d.since, "2026-11-01");
  const args = readFileSync(ghArgs, "utf8");
  assert.ok(args.includes("--search merged:>2026-11-01"), args);
});

test("history: runs and groups split by level and source, standard before high, sendBacks = rounds - tasks", () => {
  const d = listHistory({ json: prs });
  assert.equal(d.prs, 6);
  assert.deepEqual(
    d.runs.map((run: { pr: number }) => run.pr),
    [2, 4, 5, 1],
  );
  assert.deepEqual(d.runs.at(-1), {
    pr: 1,
    url: "u1",
    mergedAt: "2026-11-10T00:00:00Z",
    level: "standard",
    source: "file",
    designRunner: "claude",
    tasks: 2,
    rounds: 3,
    findings: 4,
    reverted: false,
    fixWithin14d: false,
    phases: [],
    issue: null,
    designReview: null,
  });
  const quiet = { reverted: 0, revertRate: 0, fixWithin14d: 0, fixRate: 0 };
  const note = (n: number): string =>
    `only ${n} run${n === 1 ? "" : "s"}; ten runs is not enough to compare two designs`;
  assert.deepEqual(d.groups, [
    {
      level: "standard",
      source: "file",
      runs: 2,
      tasks: 3,
      rounds: 7,
      findings: 5,
      sendBacks: 4,
      sendBacksPerRun: 2,
      findingsPerRun: 2.5,
      ...quiet,
      sampleNote: note(2),
    },
    {
      level: "standard",
      source: "override",
      runs: 1,
      tasks: 1,
      rounds: 1,
      findings: 0,
      sendBacks: 0,
      sendBacksPerRun: 0,
      findingsPerRun: 0,
      ...quiet,
      sampleNote: note(1),
    },
    {
      level: "high",
      source: "override",
      runs: 1,
      tasks: 1,
      rounds: 2,
      findings: 3,
      sendBacks: 1,
      sendBacksPerRun: 1,
      findingsPerRun: 3,
      ...quiet,
      sampleNote: note(1),
    },
  ]);
  assert.deepEqual(d.reverts, { prs: 6, ...quiet, sampleNote: note(6) });
  assert.deepEqual(d.phases, []);
  assert.equal("decisionWaits" in d, false);
});

test("history: a numeric Level: line is in unread and in no run", () => {
  assert.deepEqual(listHistory({ json: prs }).unread, [
    {
      pr: 6,
      line: "Level: 2 (file) · rounds 1 · findings 0",
    },
  ]);
});

test("history: gh failing gives stop gh", () => {
  const failing = JSON.parse(printed(history(clone, { json: "[]", fail: true })));
  assert.equal(`${failing.status} ${failing.reason}`, "stop gh");
  assert.ok(String(failing.message).includes("gh: not logged in"), JSON.stringify(failing));
  const notJson = listHistory({ json: "not json" });
  assert.equal(`${notJson.status} ${notJson.reason}`, "stop gh");
});

test("history: --since <date> replaces the settings file's evaluated date", () => {
  publish(levelFile("standard", "2026-10-01", "2099-02-18"));
  const d = listHistory({ json: "[]", args: ["--since", "2026-11-01"] });
  assert.equal(d.since, "2026-11-01");
  const args = readFileSync(ghArgs, "utf8");
  assert.ok(args.includes("--search merged:>2026-11-01"), args);
  assert.ok(!args.includes("2026-10-01"), args);
});

test("history: --since without a valid YYYY-MM-DD date exits 1", () => {
  exitsOne("history", clone, "--since");
  exitsOne("history", clone, "--since", "2026-13-01");
  exitsOne("history", clone, "--since", "yesterday");
  exitsOne("history", clone, "--since", "2026-11-01", "extra");
  exitsOne("history", clone, "--until", "2026-11-01");
});

const commitFile = (path: string, text: string, message: string): string => {
  writeFileSync(join(clone, path), text);
  git(clone, "add", path);
  git(clone, "commit", "-q", "-m", message);
  return captured(git(clone, "rev-parse", "HEAD"));
};

const pull = (
  number: number,
  mergedAt: string,
  title: string,
  oid: string | null,
  body: string,
  headRefName = `feat/${number}`,
) => ({
  ...merged(number, mergedAt, body),
  title,
  mergeCommit: oid === null ? null : { oid },
  headRefName,
});

const ran = (n: number): string =>
  `only ${n} run${n === 1 ? "" : "s"}; ten runs is not enough to compare two designs`;

test("history: one run reports phases, reverts and 14-day same-line fixes with sample notes", () => {
  const widget = commitFile("widget.txt", "a\nb\nc\nd\ne\n", "Add the widget");
  const fix = commitFile("widget.txt", "a\nb\nC\nd\ne\n", "Tidy the widget");
  const gadget = commitFile("gadget.txt", "g\nh\ni\n", "Add the gadget");
  git(clone, "revert", "--no-edit", gadget);
  const revert = captured(git(clone, "rev-parse", "HEAD"));
  const level = line("standard", "file", 1, 0);
  const json = JSON.stringify([
    pull(
      10,
      "2026-11-10T00:00:00Z",
      "Add the widget",
      widget,
      [
        "body",
        "Phase: design 2026-11-09T00:00:00Z..2026-11-09T00:30:00Z",
        "Phase: task-1 2026-11-09T00:30:00Z..2026-11-09T01:30:00Z",
        level,
      ].join("\n"),
    ),
    pull(11, "2026-11-12T00:00:00Z", "Tidy the widget", fix, level, "fix/widget"),
    pull(12, "2026-11-13T00:00:00Z", "Add the gadget", gadget, level),
    pull(13, "2026-11-14T00:00:00Z", "Back out the gadget", revert, ""),
    pull(
      14,
      "2026-11-15T00:00:00Z",
      "Fix the widget again",
      "0123456789abcdef0123456789abcdef01234567",
      "",
    ),
  ]);
  const d = listHistory({ json, args: ["--since", "2026-11-01"] });
  assert.equal(d.since, "2026-11-01");
  assert.deepEqual(
    d.runs.map((r: { pr: number; reverted: boolean; fixWithin14d: boolean }) => [
      r.pr,
      r.reverted,
      r.fixWithin14d,
    ]),
    [
      [10, false, true],
      [11, false, false],
      [12, true, false],
    ],
  );
  assert.deepEqual(
    d.groups.map(
      (g: {
        level: string;
        runs: number;
        reverted: number;
        revertRate: number;
        fixWithin14d: number;
        fixRate: number;
        sampleNote: string;
      }) => [g.level, g.runs, g.reverted, g.revertRate, g.fixWithin14d, g.fixRate, g.sampleNote],
    ),
    [["standard", 3, 1, 0.33, 1, 0.33, ran(3)]],
  );
  assert.deepEqual(d.reverts, {
    prs: 5,
    reverted: 1,
    revertRate: 0.2,
    fixWithin14d: 1,
    fixRate: 0.2,
    sampleNote: ran(5),
  });
  assert.deepEqual(
    d.phases.map((p: { phase: string; runs: number; totalSeconds: number; sampleNote: string }) => [
      p.phase,
      p.runs,
      p.totalSeconds,
      p.sampleNote,
    ]),
    [
      ["design", 1, 1800, ran(1)],
      ["implement", 1, 3600, ran(1)],
    ],
  );
});

test("history: design runners, and a rejected design review finding a fix pull request changed within 14 days", () => {
  mkdirSync(join(clone, "lib"), { recursive: true });
  const base = commitFile("lib/core.txt", "1\n2\n3\n", "Add the core");
  const fix = commitFile("lib/other.txt", "x\n", "Fix the other part");
  const json = JSON.stringify([
    pull(
      30,
      "2026-11-20T00:00:00Z",
      "Add the core",
      base,
      `Closes #40\n\nbody\n\n${line("standard", "file", 2, 3, "agy")}`,
    ),
    pull(31, "2026-11-22T00:00:00Z", "Fix the other part", fix, "fix"),
    pull(32, "2026-11-23T00:00:00Z", "Something", null, line("standard", "file", 1, 0, "claude")),
  ]);
  const comment = [
    "**[workflow]** Design",
    "",
    "# Design",
    "",
    "## Design review",
    "",
    "- DR1 taken (lib/core.txt): t — r",
    "- DR2 rejected (lib/): t — r",
    "",
  ].join("\n");
  const d = listHistory({
    json,
    comments: `${JSON.stringify({ body: comment })}\n`,
    args: ["--since", "2026-11-01"],
  });
  assert.equal(d.status, "ok", JSON.stringify(d));
  assert.deepEqual(
    d.runs.map(
      (r: { pr: number; designRunner: string; issue: number | null; designReview: unknown }) => [
        r.pr,
        r.designRunner,
        r.issue,
        r.designReview,
      ],
    ),
    [
      [30, "agy", 40, { taken: 1, rejected: 1, missed: [{ finding: 2, fixedBy: 31 }], unread: [] }],
      [32, "claude", null, null],
    ],
  );
  assert.deepEqual(
    d.designRunners.map(
      (g: {
        designRunner: string;
        runs: number;
        reviewed: number;
        taken: number;
        rejected: number;
        missed: number;
        sampleNote: string;
      }) => [g.designRunner, g.runs, g.reviewed, g.taken, g.rejected, g.missed, g.sampleNote],
    ),
    [
      ["agy", 1, 1, 1, 1, 1, ran(1)],
      ["claude", 1, 0, 0, 0, 0, ran(1)],
    ],
  );
  assert.ok(
    lines(readFileSync(ghArgs, "utf8")).includes(
      'api repos/{owner}/{repo}/issues/40/comments --paginate --jq .[] | select(.body | startswith("**[workflow]** Design")) | {body}',
    ),
    readFileSync(ghArgs, "utf8"),
  );
  const failing = listHistory({ json, commentsFail: true, args: ["--since", "2026-11-01"] });
  assert.equal(`${failing.status} ${failing.reason}`, "stop gh");
  assert.ok(String(failing.message).includes("gh: comments unreachable"), JSON.stringify(failing));
});

test("history: no <dir>, a directory outside a clone or a missing one exits 1 without running gh", () => {
  exitsOne("history");
  rmSync(ghArgs, { force: true });
  assert.equal(history(plain, { json: "[]" }).status, 1);
  const missing = history(join(tmp, "missing"), { json: "[]" });
  assert.equal(missing.status, 1, `${missing.stdout}${missing.stderr}`);
  assert.notEqual(captured(missing.stderr), "");
  assert.ok(!captured(missing.stderr).includes("\n"), missing.stderr);
  assert.ok(!existsSync(ghArgs), existsSync(ghArgs) ? readFileSync(ghArgs, "utf8") : "");
});

test("skill prints the path of an installed skill and null for another", () => {
  const main = realpathSync(clone);
  const config = join(tmp, "config");
  const calls = join(tmp, "claude-calls");
  const skillIn = (dir: string, name: string): string => {
    const path = join(dir, "skills", name, "SKILL.md");
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `# ${name}\n`);
    return path;
  };
  const plugin = (id: string, enabled: boolean) => ({
    id,
    version: "1.0.0",
    scope: "user",
    enabled,
    installPath: join(tmp, "plugins", id),
  });
  const plugins = [plugin("acme@shop", true), plugin("off@shop", false)];
  const ofPlugin = skillIn(join(tmp, "plugins/acme@shop"), "fix");
  skillIn(join(tmp, "plugins/off@shop"), "fix");
  const ofProject = skillIn(join(main, ".claude"), "both");
  skillIn(config, "both");
  const ofUser = skillIn(config, "own");
  const ofHome = skillIn(join(home, ".claude"), "at-home");
  writeFileSync(
    join(bin, "claude"),
    `#!/usr/bin/env bash
printf '%s\\n' "$PWD" "$*" >> "$FX_CLAUDE_CALLS"
if [ -n "\${FX_CLAUDE_FAIL:-}" ]; then echo "no list" >&2; exit 1; fi
printf '%s\\n' "$FX_CLAUDE_JSON"
`,
    { mode: 0o755 },
  );
  const linked = join(tmp, "linked");
  git(clone, "worktree", "add", "-q", "--detach", linked);
  const skill = (name: string, more: Readonly<Record<string, string>> = {}, dir = linked) => {
    rmSync(calls, { force: true });
    return spawnSync("bash", [script, "skill", dir, name], {
      cwd: tmp,
      env: {
        ...env,
        PATH: fakePath,
        CLAUDE_CONFIG_DIR: config,
        FX_CLAUDE_CALLS: calls,
        FX_CLAUDE_JSON: JSON.stringify(plugins),
        ...more,
      },
      encoding: "utf8",
    });
  };
  const pathOf = (name: string): unknown => {
    const { status, path } = JSON.parse(printed(skill(name)));
    assert.equal(status, "ok");
    return path;
  };
  assert.equal(pathOf("acme:fix"), ofPlugin);
  assert.deepEqual(lines(readFileSync(calls, "utf8")), [main, "plugin list --json"]);
  assert.equal(pathOf("off:fix"), null);
  assert.equal(pathOf("acme:other"), null);
  assert.equal(pathOf("shop:fix"), null);
  assert.equal(pathOf("both"), ofProject);
  assert.equal(pathOf("own"), ofUser);
  assert.equal(pathOf("gone"), null);
  assert.equal(existsSync(calls), false);
  const withoutConfig = Object.fromEntries(
    Object.entries(env).filter(([name]) => name !== "CLAUDE_CONFIG_DIR"),
  );
  const atHome = spawnSync("bash", [script, "skill", clone, "at-home"], {
    cwd: tmp,
    env: withoutConfig,
    encoding: "utf8",
  });
  assert.equal(JSON.parse(printed(atHome)).path, ofHome);
  const unread = skill("acme:fix", { FX_CLAUDE_FAIL: "1" });
  assert.equal(unread.status, 1, unread.stdout);
  assert.equal(unread.stderr, "settings: cannot read the installed plugins: exit 1: no list\n");
  assert.equal(skill("own", { FX_CLAUDE_FAIL: "1" }).status, 0);
  exitsOne("skill", clone);
  exitsOne("skill", clone, "a", "b");
  exitsOne("skill", plain, "own");
});
