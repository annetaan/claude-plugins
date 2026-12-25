import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  bin,
  captured,
  env,
  fakePath,
  finding,
  flow,
  flowJson,
  git,
  settingsSh,
  lines,
  main,
  printed,
  read,
  refused,
  roundFile,
  runAsync,
  setup,
  FROM_ISSUE,
  fromIssueIn,
  tmp,
  twoFindings,
  write,
  wt,
} from "./flow-fixtures.ts";
import {
  currentSignatures,
  formatImpossibleEntry,
  modelSignature,
  parseImpossibleFile,
  type ImpossibleEntry,
} from "../../plugins/annetaan/scripts/pure/impossible.ts";
import { halfwayMessage } from "../../plugins/annetaan/scripts/pure/cut.ts";
import { stampOf } from "../../plugins/annetaan/scripts/pure/reports.ts";

const FILE = join(main, "IMPOSSIBLE.md");
const EXCLUDE = join(main, ".git/info/exclude");
const LEVEL = ["--level", "standard", "--source", "file"] as const;

const today = (): string => {
  const now = new Date();
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

const history = () => {
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "gh"),
    '#!/usr/bin/env bash\nif [ "$1 $2" = "issue list" ]; then echo "[]"; exit 0; fi\necho "[]"\n',
    { mode: 0o755 },
  );
  return JSON.parse(
    printed(
      spawnSync("bash", [settingsSh, "history", wt], {
        cwd: main,
        env: { ...env, PATH: fakePath },
        encoding: "utf8",
      }),
    ),
  );
};

const stoppedAtCap = (): string => {
  setup();
  const workdir = begun(
    "--entry",
    "issue",
    "--base",
    "main",
    "--issue",
    "390",
    "--mode",
    "normal",
    "--decisions",
    "issue",
    ...LEVEL,
  );
  flowJson("design-session", wt, "agy", "conv-1");
  write(join(workdir, "design.md"), "# Design: Keep an IMPOSSIBLE.md\n\n## 2. The design\n");
  const R = join(workdir, "review");
  roundFile(
    join(R, "task-1-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  roundFile(
    join(R, "task-1-round-2.md"),
    "- R1.1 resolved\n- R1.2 stands: still stale",
    captured(finding("R2.1")),
    "changes-requested",
  );
  return workdir;
};

const STANDARD_AGY = "design=agy, worker=opus/medium, review=opus/high";

test("impossible: a run stopped at the cap appends its entry, excludes the file and leaves git status clean", () => {
  const workdir = stoppedAtCap();
  const before = read(EXCLUDE);
  const d = flowJson("impossible", wt, "--reason", "round-cap", "--missing", "check");
  const entry: ImpossibleEntry = {
    date: today(),
    request: "#390 Design: Keep an IMPOSSIBLE.md",
    level: "standard",
    source: "file",
    runner: "agy",
    model: STANDARD_AGY,
    reason: "round-cap",
    check:
      "task-1 round 2 left open R1.2 the cache keeps a stale value, R2.1 the cache keeps a stale value",
    missing: "a check was missing",
    report: `work-reports/${basename(workdir)}`,
  };
  assert.deepEqual(d, { status: "ok", path: FILE, action: "appended", entry });
  assert.deepEqual(parseImpossibleFile(read(FILE)), [entry]);
  assert.ok(read(FILE).startsWith("# Impossible\n"));
  assert.ok(read(FILE).endsWith(formatImpossibleEntry(entry)));
  assert.equal(read(EXCLUDE), `${before}/IMPOSSIBLE.md\n`);
  assert.equal(git(main, "status", "--porcelain"), "");
  assert.equal(git(wt, "status", "--porcelain"), "");

  const h = history();
  assert.deepEqual(h.impossible, { path: FILE, entries: [entry], signatures: currentSignatures() });
});

test("impossible: a second stop of the same run updates its entry, leaves an older one with a former reason byte for byte, and history lists both", () => {
  stoppedAtCap();
  const handWritten = `# Impossible\n\nMy notes.\n\n## 2026-01-02 · an older run\n\n- Level: high (file)\n- Runner: claude\n- Model: old\n- Reason: decision\n- Check: -\n- Missing: -\n- Report: work-reports/2026-01-02-0000-bbbbbbb\n\nWhy I stopped it.\n`;
  write(FILE, handWritten);
  const first = flowJson("impossible", wt, "--reason", "round-cap");
  assert.equal(first.action, "appended");
  const second = flowJson(
    "impossible",
    wt,
    "--reason",
    "user-stop",
    "--check",
    "R2.1  still\nfails",
    "--missing",
    "vague",
  );
  assert.equal(second.action, "updated");
  assert.deepEqual(
    [second.entry.reason, second.entry.check, second.entry.missing],
    ["user-stop", "R2.1 still fails", "the goal was vague"],
  );
  assert.equal(read(FILE), `${handWritten}\n${formatImpossibleEntry(second.entry)}`);
  const [older, own, ...others] = history().impossible.entries;
  assert.deepEqual([older.request, older.reason], ["an older run", "decision"]);
  assert.deepEqual([own, others], [second.entry, []]);
  assert.equal(lines(read(EXCLUDE)).filter((line) => line === "/IMPOSSIBLE.md").length, 1);
});

test("impossible: two worktrees of one clone stopping at once keep both entries", async () => {
  const workdir = stoppedAtCap();
  const other = join(main, ".claude/worktrees/run-two");
  git(main, "worktree", "add", "-q", "--detach", ".claude/worktrees/run-two", "HEAD");
  const otherWorkdir = flowJson("begin", other, ...FROM_ISSUE, ...LEVEL).workdir;
  assert.notEqual(basename(otherWorkdir), basename(workdir));
  const [one, two] = await Promise.all([
    runAsync("impossible", wt, "--reason", "round-cap"),
    runAsync("impossible", other, "--reason", "user-stop"),
  ]);
  assert.equal(one.code, 0, one.stderr);
  assert.equal(two.code, 0, two.stderr);
  assert.deepEqual(
    parseImpossibleFile(read(FILE))
      .map((entry) => `${entry.report} ${entry.reason} ${entry.runner} ${entry.request}`)
      .toSorted((x, y) => x.localeCompare(y)),
    [
      `work-reports/${basename(otherWorkdir)} user-stop none #5`,
      `work-reports/${basename(workdir)} round-cap agy #390 Design: Keep an IMPOSSIBLE.md`,
    ].toSorted((x, y) => x.localeCompare(y)),
  );
});

test("begin: a name another worktree's or the main worktree's work-reports/ holds gets the next free suffix, so each stop keeps its own entry", () => {
  setup();
  const other = join(main, ".claude/worktrees/run-two");
  git(main, "worktree", "add", "-q", "--detach", ".claude/worktrees/run-two", "HEAD");
  const start = captured(git(wt, "rev-parse", "--short=7", "HEAD"));
  const now = new Date();
  const names = [now, new Date(now.getTime() + 60_000)].map((at) => `${stampOf(at)}-${start}`);
  for (const name of names) {
    mkdirSync(join(main, "work-reports", name), { recursive: true });
    mkdirSync(join(other, "work-reports", `${name}-2`), { recursive: true });
  }
  const workdir = begun(...FROM_ISSUE, ...LEVEL);
  assert.ok(names.map((name) => `${name}-3`).includes(basename(workdir)), workdir);
  const otherWorkdir = flowJson("begin", other, ...FROM_ISSUE, ...LEVEL).workdir;
  assert.notEqual(basename(otherWorkdir), basename(workdir));
  flowJson("impossible", wt, "--reason", "round-cap");
  flowJson("impossible", other, "--reason", "user-stop");
  assert.deepEqual(
    parseImpossibleFile(read(FILE)).map((entry) => [entry.reason, entry.report]),
    [
      ["round-cap", `work-reports/${basename(workdir)}`],
      ["user-stop", `work-reports/${basename(otherWorkdir)}`],
    ],
  );
});

test("impossible: the exclude line reaches only the root, so a docs/IMPOSSIBLE.md of the repository still shows", () => {
  setup();
  begun(...FROM_ISSUE, ...LEVEL);
  flowJson("impossible", wt, "--reason", "round-cap");
  write(join(wt, "docs/IMPOSSIBLE.md"), "# A page\n");
  write(join(wt, "IMPOSSIBLE.md"), "# root\n");
  assert.equal(
    git(wt, "status", "--porcelain", "--untracked-files=all"),
    "?? docs/IMPOSSIBLE.md\n",
  );
  assert.equal(git(main, "status", "--porcelain"), "");
});

test("impossible: a run from a pull request exits 1 and writes no IMPOSSIBLE.md", () => {
  setup();
  begun(
    "--entry",
    "pr",
    "--base",
    "main",
    "--pr",
    "7",
    "--head",
    "feat/x",
    "--mode",
    "normal",
    ...LEVEL,
  );
  const excludeBefore = read(EXCLUDE);
  const result = flow("impossible", wt, "--reason", "round-cap");
  assert.deepEqual([result.status, result.stdout], [1, ""]);
  assert.match(result.stderr, /impossible needs a run begun with --entry issue/u);
  assert.equal(existsSync(FILE), false);
  assert.equal(read(EXCLUDE), excludeBefore);
});

test("impossible: the request is the issue alone before a design and the issue with the design heading after, and the runner is none before a design session", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, ...LEVEL);
  const bare = flowJson("impossible", wt, "--reason", "design-failed");
  assert.deepEqual(
    [bare.entry.request, bare.entry.runner, bare.entry.model, bare.entry.check, bare.entry.missing],
    ["#5", "none", modelSignature("standard", "none"), "-", "-"],
  );
  write(join(workdir, "design.md"), "intro\n# Design:   add a  cache\n");
  flowJson("design-session", wt, "claude");
  const named = flowJson("impossible", wt, "--reason", "design-failed");
  assert.deepEqual(
    [named.action, named.entry.request, named.entry.runner, named.entry.model],
    ["updated", "#5 Design: add a cache", "claude", modelSignature("standard", "claude")],
  );
  assert.equal(parseImpossibleFile(read(FILE)).length, 1);
});

test("impossible records cut-failed with the message of the cut", () => {
  setup();
  begun(...fromIssueIn("driven"), ...LEVEL);
  const message = halfwayMessage(5, [12], null);
  const { status, entry } = flowJson(
    "impossible",
    wt,
    "--reason",
    "cut-failed",
    "--check",
    message,
  );
  assert.deepEqual(
    [status, entry.request, entry.reason, entry.check],
    ["ok", "#5", "cut-failed", message],
  );
  assert.deepEqual(parseImpossibleFile(read(FILE)), [entry]);
});

test("impossible: a worktree with no run stops no-run and one outside a clone stops unknown", () => {
  setup();
  const none = flowJson("impossible", wt, "--reason", "round-cap");
  assert.deepEqual([none.status, none.reason], ["stop", "no-run"]);
  const outside = flowJson("impossible", join(tmp, "nowhere"), "--reason", "round-cap");
  assert.deepEqual([outside.status, outside.reason], ["stop", "unknown"]);
  assert.equal(existsSync(FILE), false);
});

test("impossible: bad flags, an unknown reason and a relative path exit 1", () => {
  setup();
  begun(...FROM_ISSUE, ...LEVEL);
  refused("impossible", wt);
  refused("impossible", wt, "--reason", "tired");
  refused("impossible", wt, "--reason", "round-cap", "--why", "x");
  refused("impossible", wt, "--reason", "round-cap", "--reason", "user-stop");
  refused("impossible", wt, "--reason", "round-cap", "--check");
  refused("impossible", "relative/wt", "--reason", "round-cap");
  refused("impossible");
  assert.equal(flow("impossible", wt, "--reason", "round-cap").status, 0);
});

test("level history: a clone with no IMPOSSIBLE.md gives no entries and every signature", () => {
  setup();
  const h = history();
  assert.deepEqual(h.impossible, { path: FILE, entries: [], signatures: currentSignatures() });
  assert.deepEqual(Object.keys(h.impossible.signatures), ["standard", "high"]);
  for (const level of ["standard", "high"]) {
    assert.deepEqual(Object.keys(h.impossible.signatures[level]), ["agy", "claude"]);
  }
});
