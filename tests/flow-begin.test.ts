import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  captured,
  env,
  evidenceFile,
  FACT_KEYS,
  finding,
  FIXED,
  flow,
  flowJson,
  git,
  ISO_SECONDS,
  isDir,
  settingsSh,
  lines,
  main,
  mergeInProgress,
  planned,
  planText,
  printed,
  read,
  RECORD_KEYS,
  fromIssueIn,
  replyFile,
  roundFile,
  seatFile,
  setup,
  FROM_ISSUE,
  tmp,
  withOrigin,
  write,
  wt,
} from "./flow-fixtures.ts";

const approve = (workdir: string, scope: string): void => {
  roundFile(join(workdir, "review", `${scope}-round-1.md`), "None.", "None.", "approve");
};

const commit = (text: string): void => {
  write(join(wt, "a"), `${text}\n`);
  git(wt, "commit", "-q", "-am", text);
};

const stepOf = (): readonly unknown[] => {
  const d = flowJson("status", wt);
  return [d.next, d.scope];
};

const TAKES_ISSUE =
  "begin --entry issue takes --issue, --mode and, unless --mode is ask, --decisions";
const TAKES_PR = "begin --entry pr takes --pr, --head and --mode normal or express";
const NEEDS_MODE = "begin needs --mode ask, normal, express or driven";

const PR_FLAGS = [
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
  "--level",
  "high",
  "--source",
  "default",
] as const;

test("begin makes the work directory with review/, seats/ and run.json, and status reads back what begin wrote", () => {
  setup();
  const out = flowJson("begin", wt, ...FROM_ISSUE, "--level", "high", "--source", "default");
  assert.equal(out.status, "ok");
  const start: string = out.start;
  assert.equal(start, captured(git(wt, "rev-parse", "HEAD")));
  const workdir: string = out.workdir;
  const prefix = `${wt}/work-reports/`;
  assert.ok(workdir.startsWith(prefix), workdir);
  assert.match(
    workdir.slice(prefix.length),
    new RegExp(`^\\d{4}-\\d{2}-\\d{2}-\\d{4}-${start.slice(0, 7)}$`),
  );
  assert.ok(
    isDir(join(workdir, "review")) &&
      isDir(join(workdir, "seats")) &&
      existsSync(join(workdir, "run.json")),
    "begin did not make review/, seats/ and run.json",
  );
  const d = flowJson("status", wt);
  assert.deepEqual(
    [d.status, d.start, d.workdir, d.level, d.source, d.issue],
    ["ok", start, workdir, "high", "default", 5],
  );
});

test("begin records the level and source it is given, unchanged, in run.json and in status", () => {
  for (const [level, source] of [
    ["standard", "override"],
    ["high", "file"],
  ] as const) {
    setup();
    const out = flowJson("begin", wt, ...FROM_ISSUE, "--level", level, "--source", source);
    assert.deepEqual([out.level, out.source], [level, source]);
    const runJson = JSON.parse(read(join(out.workdir, "run.json")));
    assert.deepEqual([runJson.level, runJson.source], [level, source]);
    const d = flowJson("status", wt);
    assert.deepEqual([d.level, d.source], [level, source]);
  }
});

test("begin writes every field of each entry to run.json and prints them, and status reads them back", () => {
  const issue = { base: "main", issue: 5, designSession: null };
  const cases: readonly (readonly [
    "issue" | "pr",
    readonly string[],
    Readonly<Record<string, unknown>>,
  ])[] = [
    ["issue", FROM_ISSUE, { ...issue, mode: "normal", decisions: "issue" }],
    [
      "issue",
      ["--mode", "ask", "--entry", "issue", "--base", "main", "--issue", "5"],
      { ...issue, mode: "ask", decisions: null },
    ],
    ["issue", fromIssueIn("driven", "pr"), { ...issue, mode: "driven", decisions: "pr" }],
    [
      "pr",
      ["--head", "feat/x", "--entry", "pr", "--mode", "normal", "--pr", "7", "--base", "main"],
      { base: "main", head: "feat/x", pr: 7, mode: "normal" },
    ],
  ];
  for (const [entry, flags, fields] of cases) {
    const keys = RECORD_KEYS[entry];
    setup();
    const out = flowJson("begin", wt, ...flags, "--level", "standard", "--source", "file");
    const start = captured(git(wt, "rev-parse", "HEAD"));
    const opened: string = out.phases[0]?.start ?? "";
    const phases = entry === "issue" ? [{ phase: "design", start: opened, end: null }] : [];
    if (phases.length > 0) {
      assert.match(opened, ISO_SECONDS, flags.join(" "));
    }
    const expected = { start, entry, level: "standard", source: "file", ...fields, phases };
    const runJson = JSON.parse(read(join(out.workdir, "run.json")));
    assert.deepEqual(Object.keys(runJson), [...keys], flags.join(" "));
    assert.deepEqual(runJson, expected, flags.join(" "));
    assert.deepEqual(Object.keys(out), ["status", "start", "workdir", ...keys.slice(1)]);
    assert.deepEqual(out, { status: "ok", workdir: out.workdir, ...expected });
    const d = flowJson("status", wt);
    assert.deepEqual(Object.keys(d), ["status", ...keys, ...FACT_KEYS]);
    const record = Object.fromEntries(keys.map((key) => [key, d[key]]));
    assert.deepEqual(record, expected, `status after ${flags.join(" ")}`);
    assert.equal(d.workdir, out.workdir);
  }
});

test("begin refuses a flag its entry does not take, a missing one and a repeated one, and names the entry's flags", () => {
  setup();
  const common = ["--level", "high", "--source", "default"] as const;
  const cases: readonly (readonly [readonly string[], string])[] = [
    [["--base", "main", ...common], "begin needs --entry issue or pr"],
    [["--entry", "other", "--base", "main", ...common], "begin needs --entry issue or pr"],
    ...["standalone", "sync"].map((entry): readonly [readonly string[], string] => [
      ["--entry", entry, "--base", "main", "--issue", "12", "--decisions", "issue", ...common],
      "begin needs --entry issue or pr",
    ]),
    [["--entry", "issue", ...common], "begin needs --base a branch"],
    [
      [...FROM_ISSUE, "--level", "2", "--source", "default"],
      "begin needs --level standard or high",
    ],
    [
      [...FROM_ISSUE, "--level", "high", "--source", "other"],
      "begin needs --source file, override or default",
    ],
    [
      ["--entry", "issue", "--base", "main", ...common, "--issue", "0"],
      "begin needs --issue a positive integer",
    ],
    [["--entry", "pr", "--base", "main", "--pr", "7", "--mode", "normal", ...common], TAKES_PR],
    [
      ["--entry", "issue", "--base", "main", "--mode", "normal", "--decisions", "issue", ...common],
      TAKES_ISSUE,
    ],
    [[...FROM_ISSUE, ...common, "--pr", "3"], TAKES_ISSUE],
    [[...FROM_ISSUE, "--base", "y", ...common], "begin: --base given twice"],
    [[...FROM_ISSUE, ...common, "--bogus"], "begin: --bogus is not a flag"],
    [["--entry", "issue", ...common, "--base"], "begin: --base needs a value"],
  ];
  for (const [flags, reason] of cases) {
    const result = flow("begin", wt, ...flags);
    assert.equal(result.status, 1, `begin ${flags.join(" ")}: ${result.stdout}`);
    assert.equal(lines(result.stderr).at(-1), `flow: ${reason}`, flags.join(" "));
  }
  const relative = flow("begin", "relative/wt", ...FROM_ISSUE, ...common);
  assert.equal(relative.status, 1);
  assert.match(relative.stderr, /must be absolute paths: relative\/wt/u);
  assert.ok(!existsSync(join(wt, "work-reports")), "a refused begin wrote under work-reports/");
});

test("begin: each mode of each entry is in run.json, begin and status, with decisions null in ask and absent in a pr run", () => {
  const common = ["--level", "high", "--source", "file"] as const;
  const pr = ["--entry", "pr", "--base", "main", "--pr", "7", "--head", "f"] as const;
  const cases: readonly (readonly [readonly string[], string, string | null | undefined])[] = [
    [fromIssueIn("ask"), "ask", null],
    ...["normal", "express", "driven"].flatMap((mode) =>
      ["issue", "pr"].map((decisions): readonly [readonly string[], string, string] => [
        fromIssueIn(mode, decisions),
        mode,
        decisions,
      ]),
    ),
    ...["normal", "express"].map((mode): readonly [readonly string[], string, undefined] => [
      [...pr, "--mode", mode],
      mode,
      undefined,
    ]),
  ];
  for (const [flags, mode, decisions] of cases) {
    setup();
    const out = flowJson("begin", wt, ...flags, ...common);
    const given = flags.join(" ");
    assert.deepEqual([out.status, out.mode, out.decisions], ["ok", mode, decisions], given);
    const runJson = JSON.parse(read(join(out.workdir, "run.json")));
    assert.deepEqual([runJson.mode, runJson.decisions], [mode, decisions], given);
    const d = flowJson("status", wt);
    assert.deepEqual([d.status, d.mode, d.decisions], ["ok", mode, decisions], given);
  }
});

test("begin refuses a missing or unknown mode, a mode its entry does not take, decisions that break the mode's rule, and the flags express and driven", () => {
  setup();
  const common = ["--level", "high", "--source", "default"] as const;
  const issue = ["--entry", "issue", "--base", "main", "--issue", "5"] as const;
  const pr = ["--entry", "pr", "--base", "main", "--pr", "7", "--head", "f"] as const;
  const cases: readonly (readonly [readonly string[], string])[] = [
    [[...issue, "--decisions", "issue"], NEEDS_MODE],
    [fromIssueIn("other"), NEEDS_MODE],
    [pr, NEEDS_MODE],
    [[...pr, "--mode", "other"], NEEDS_MODE],
    [fromIssueIn("normal", "maybe"), "begin needs --decisions issue or pr"],
    [fromIssueIn("normal", "ask"), "begin needs --decisions issue or pr"],
    [[...fromIssueIn("ask"), "--decisions", "ask"], "begin needs --decisions issue or pr"],
    [[...fromIssueIn("ask"), "--decisions", "issue"], TAKES_ISSUE],
    ...["normal", "express", "driven"].map((mode): readonly [readonly string[], string] => [
      [...issue, "--mode", mode],
      TAKES_ISSUE,
    ]),
    [[...pr, "--mode", "ask"], TAKES_PR],
    [[...pr, "--mode", "driven"], TAKES_PR],
    [[...pr, "--mode", "normal", "--decisions", "issue"], TAKES_PR],
    [[...FROM_ISSUE, "--mode", "ask"], "begin: --mode given twice"],
    [[...FROM_ISSUE, "--express"], "begin: --express is not a flag"],
    [[...FROM_ISSUE, "--driven"], "begin: --driven is not a flag"],
    [[...pr, "--express"], "begin: --express is not a flag"],
  ];
  for (const [flags, reason] of cases) {
    const result = flow("begin", wt, ...flags, ...common);
    assert.equal(result.status, 1, `begin ${flags.join(" ")}: ${result.stdout}`);
    assert.equal(lines(result.stderr).at(-1), `flow: ${reason}`, flags.join(" "));
  }
  assert.ok(!existsSync(join(wt, "work-reports")), "a refused begin wrote under work-reports/");
});

test("status exits 1 on a run.json with no mode, a mode its entry does not take, or decisions that break the mode's rule", () => {
  const issue = fromIssueIn("normal");
  const pr = ["--entry", "pr", "--base", "main", "--pr", "7", "--head", "f", "--mode", "normal"];
  const cases: readonly (readonly [readonly string[], Readonly<Record<string, unknown>>])[] = [
    [issue, { mode: undefined }],
    [issue, { mode: "other" }],
    [issue, { decisions: undefined }],
    [issue, { decisions: null }],
    [issue, { decisions: "ask" }],
    [fromIssueIn("ask"), { decisions: "issue" }],
    [pr, { mode: undefined }],
    [pr, { mode: "ask" }],
    [pr, { mode: "driven" }],
    [pr, { decisions: "issue" }],
  ];
  for (const [flags, change] of cases) {
    setup();
    const path = join(begun(...flags, "--level", "high", "--source", "default"), "run.json");
    const given = `${flags.join(" ")} ${Object.entries(change).flat().join(" ")}`;
    assert.equal(flowJson("status", wt).status, "ok", given);
    write(path, `${JSON.stringify({ ...JSON.parse(read(path)), ...change })}\n`);
    const result = flow("status", wt);
    assert.equal(result.status, 1, given);
    assert.match(result.stderr, /holds no run\.json of this plugin version/u, given);
  }
});

test("status: a committed run with not-approved.md and no approve gives next finish", () => {
  setup();
  const workdir = begun(...fromIssueIn("express"), "--level", "high", "--source", "default");
  write(join(workdir, "design.md"), "# Design\n");
  planned(workdir, "Fix the cache");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  git(wt, "switch", "-q", "-c", "feat");
  write(join(wt, "a"), "the change\n");
  write(join(workdir, "not-approved.md"), "- No seat reported in round 1.\n");
  assert.deepEqual(stepOf(), ["commit", "task-1"]);
  commit("the capped commit");
  assert.deepEqual(stepOf(), ["bring-base-in", null]);
  mergeInProgress();
  assert.deepEqual(stepOf(), ["merge-task", "merge"]);
});

test("status: a committed run with neither approve nor not-approved.md gives implement in task-1", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  write(join(workdir, "design.md"), "# Design\n");
  planned(workdir, "Fix the cache");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  git(wt, "switch", "-q", "-c", "feat");
  commit("a commit before any approve");
  assert.deepEqual(stepOf(), ["implement", "task-1"]);
});

test("begin stops with not-ignored and writes nothing when work-reports/ is not ignored", () => {
  setup();
  const exclude = join(main, ".git/info/exclude");
  const kept = lines(read(exclude)).filter((line) => line !== "work-reports/");
  writeFileSync(exclude, kept.map((line) => `${line}\n`).join(""));
  assert.equal(
    flowJson("begin", wt, ...FROM_ISSUE, "--level", "high", "--source", "default").reason,
    "not-ignored",
  );
  assert.ok(
    !existsSync(join(wt, "work-reports")),
    "begin wrote under work-reports/ when it is not ignored",
  );
});

test("begin during a merge in progress takes the commit the merge started on", () => {
  setup();
  const beforeMerge = mergeInProgress();
  assert.equal(
    flowJson("begin", wt, ...FROM_ISSUE, "--level", "high", "--source", "default").start,
    beforeMerge,
  );
  assert.ok(
    existsSync(join(main, ".git/worktrees/run-test/MERGE_HEAD")),
    "begin removed MERGE_HEAD",
  );
});

test("a second begin in the same worktree stops with begun and writes nothing", () => {
  setup();
  const first = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const before = read(join(first, "run.json"));
  write(join(wt, "a"), "moved on\n");
  git(wt, "commit", "-q", "-am", "moved on");
  const d = flowJson("begin", wt, ...FROM_ISSUE, "--level", "standard", "--source", "override");
  assert.equal(d.status, "stop");
  assert.equal(d.reason, "begun");
  assert.match(d.message, new RegExp(first));
  assert.equal(read(join(first, "run.json")), before);
  assert.deepEqual(readdirSync(join(wt, "work-reports")), [first.split("/").at(-1)]);
  assert.equal(flowJson("status", wt).workdir, first);
});

test("status reads the worktree's one run.json past directories with no run.json, and exits 1 on two", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  mkdirSync(join(wt, "work-reports/9999-12-31-2359-fffffff"), { recursive: true });
  mkdirSync(join(wt, "work-reports/not-a-run"), { recursive: true });
  write(join(wt, "work-reports/not-a-run/run.json"), read(join(workdir, "run.json")));
  assert.equal(flowJson("status", wt).workdir, workdir);
  const second = join(wt, "work-reports/9999-12-31-2359-eeeeeee");
  write(join(second, "run.json"), read(join(workdir, "run.json")));
  const result = flow("status", wt);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /two runs under /u);
  assert.ok(
    result.stderr.includes(workdir.split("/").at(-1) ?? "") &&
      result.stderr.includes("9999-12-31-2359-eeeeeee"),
    result.stderr,
  );
});

test("status exits 1 on a run.json whose entry is standalone", () => {
  setup();
  const path = join(begun(...FROM_ISSUE, "--level", "high", "--source", "default"), "run.json");
  const record = JSON.parse(read(path));
  assert.equal(record.entry, "issue");
  write(path, `${JSON.stringify({ ...record, entry: "standalone" })}\n`);
  const result = flow("status", wt);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /holds no run\.json of this plugin version/u);
});

test("status exits 1 on a run.json without entry", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const path = join(workdir, "run.json");
  const start = captured(git(wt, "rev-parse", "HEAD"));
  write(path, `${JSON.stringify({ start, level: "high", source: "default", issue: null })}\n`);
  const result = flow("status", wt);
  assert.equal(result.status, 1, result.stdout);
  assert.ok(result.stderr.includes(path), result.stderr);
  assert.equal(result.stdout, "");
});

test("design-session records agy with its conversationId or claude in run.json, a later call replaces the earlier one, and status reads it back", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const path = join(workdir, "run.json");
  const begunRecord = JSON.parse(read(path));
  const agy = { runner: "agy", conversationId: "conv-1" };
  assert.deepEqual(flowJson("design-session", wt, "agy", "conv-1"), {
    status: "ok",
    designSession: agy,
  });
  let runJson = JSON.parse(read(path));
  assert.deepEqual(Object.keys(runJson), [...RECORD_KEYS.issue]);
  const [design] = runJson.phases;
  assert.match(design.end, ISO_SECONDS);
  assert.ok(design.end >= design.start, JSON.stringify(design));
  const phases = [{ ...begunRecord.phases[0], end: design.end }];
  assert.deepEqual(runJson, { ...begunRecord, designSession: agy, phases });
  assert.deepEqual(flowJson("status", wt).designSession, agy);
  const claude = { runner: "claude", conversationId: null };
  assert.deepEqual(flowJson("design-session", wt, "claude"), {
    status: "ok",
    designSession: claude,
  });
  runJson = JSON.parse(read(path));
  assert.deepEqual(Object.keys(runJson), [...RECORD_KEYS.issue]);
  assert.deepEqual(runJson, { ...begunRecord, designSession: claude, phases });
  const d = flowJson("status", wt);
  assert.deepEqual(Object.fromEntries(RECORD_KEYS.issue.map((key) => [key, d[key]])), {
    ...begunRecord,
    designSession: claude,
    phases,
  });
});

test("design-session exits 1 on a run from a pull request and leaves run.json as it was", () => {
  setup();
  const path = join(begun(...PR_FLAGS), "run.json");
  const before = read(path);
  const result = flow("design-session", wt, "claude");
  assert.equal(result.status, 1, result.stdout);
  assert.equal(
    lines(result.stderr).at(-1),
    "flow: design-session needs a run begun with --entry issue",
  );
  assert.equal(read(path), before);
});

test("status exits 1 on a run.json that holds the keys of both entries, and leaves it as it was", () => {
  const cases: readonly (readonly [readonly string[], Readonly<Record<string, unknown>>])[] = [
    [[...FROM_ISSUE, "--level", "high", "--source", "default"], { head: null, pr: null }],
    [PR_FLAGS, { issue: null, decisions: null, designSession: null }],
  ];
  for (const [flags, other] of cases) {
    setup();
    const path = join(begun(...flags), "run.json");
    write(path, `${JSON.stringify({ ...JSON.parse(read(path)), ...other })}\n`);
    const before = read(path);
    const result = flow("status", wt);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /holds no run\.json of this plugin version/u);
    assert.equal(read(path), before);
  }
});

test("design-session stops with no-run without a run, and exits 1 on a bad runner, a missing or blank conversationId, an extra word or a relative path", () => {
  setup();
  assert.equal(flowJson("design-session", wt, "claude").reason, "no-run");
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const path = join(workdir, "run.json");
  const before = read(path);
  for (const words of [["agy"], ["agy", "  "], ["claude", "x"], ["other"]]) {
    const result = flow("design-session", wt, ...words);
    assert.equal(result.status, 1, `${words.join(" ")}: ${result.stdout}`);
    assert.equal(
      lines(result.stderr).at(-1),
      "flow: design-session needs agy <conversationId> or claude",
      words.join(" "),
    );
  }
  for (const words of [["agy", "a", "b"], []]) {
    const result = flow("design-session", wt, ...words);
    assert.equal(result.status, 1, `${words.join(" ")}: ${result.stdout}`);
  }
  const relative = flow("design-session", "relative/wt", "claude");
  assert.equal(relative.status, 1);
  assert.match(relative.stderr, /must be absolute paths: relative\/wt/u);
  assert.equal(read(path), before);
});

test("status exits 1 on a run.json whose designSession is not null, agy with an id, or claude with null", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const path = join(workdir, "run.json");
  const { designSession: _dropped, ...without } = JSON.parse(read(path));
  for (const runJson of [
    without,
    { ...without, designSession: { runner: "agy", conversationId: "" } },
    { ...without, designSession: { runner: "claude", conversationId: "x" } },
    { ...without, designSession: { runner: "other", conversationId: null } },
  ]) {
    write(path, `${JSON.stringify(runJson)}\n`);
    const result = flow("status", wt);
    assert.equal(result.status, 1, `${JSON.stringify(runJson)}: ${result.stdout}`);
    assert.ok(result.stderr.includes(path), result.stderr);
    assert.equal(result.stdout, "");
  }
});

test("status exits 1 on a run.json whose phases is missing or holds an entry out of shape", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const path = join(workdir, "run.json");
  const { phases: _dropped, ...without } = JSON.parse(read(path));
  const at = "2026-12-03T01:00:00Z";
  for (const runJson of [
    without,
    { ...without, phases: null },
    { ...without, phases: [{ phase: "design", start: at }] },
    { ...without, phases: [{ phase: "design", start: at, end: 3 }] },
    { ...without, phases: [{ phase: 1, start: at, end: null }] },
    { ...without, phases: [{ phase: "design", start: at, end: null, extra: true }] },
  ]) {
    write(path, `${JSON.stringify(runJson)}\n`);
    const result = flow("status", wt);
    assert.equal(result.status, 1, `${JSON.stringify(runJson)}: ${result.stdout}`);
    assert.ok(result.stderr.includes(path), result.stderr);
  }
  write(
    path,
    `${JSON.stringify({ ...without, phases: [{ phase: "design", start: at, end: at }] })}\n`,
  );
  assert.deepEqual(flowJson("status", wt).phases, [{ phase: "design", start: at, end: at }]);
});

test("status prints branch, agents, seats, progress and files from git, the level and the work directory", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const show = JSON.parse(
    printed(
      spawnSync("bash", [settingsSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" }),
    ),
  );
  let d = flowJson("status", wt);
  assert.deepEqual(d.agents, show.agents);
  assert.deepEqual(d.seats, show.seats);
  assert.deepEqual(d.seats.b.fallback, { model: "opus", effort: "medium" });
  assert.deepEqual(d.agents["workflow-design"].fallback, { model: "opus", effort: "medium" });
  assert.equal(d.agents["workflow-worker"].fallback, null);
  assert.deepEqual(Object.keys(d.seats), ["a", "b"]);
  assert.deepEqual(d.progress, []);
  assert.equal(d.branch, null);
  assert.deepEqual(d.files, {
    design: null,
    plan: null,
    details: [],
    merge: null,
    notApproved: null,
    designReview: null,
    log: null,
    decisionsRecord: null,
  });
  write(join(wt, "a"), "the first commit\n");
  git(wt, "commit", "-q", "-am", "the first commit");
  git(wt, "switch", "-q", "-c", "b");
  const names = [
    "design.md",
    "merge.md",
    "not-approved.md",
    "design-review.md",
    "log.md",
    "decisions.json",
  ];
  for (const name of names) {
    write(join(workdir, name), "# File\n");
  }
  write(join(workdir, "plan.md"), "# Plan\n");
  write(join(workdir, "detail/task-10.md"), "ten\n");
  write(join(workdir, "detail/task-2.md"), "two\n");
  write(join(workdir, "detail/notes.md"), "not a detail\n");
  d = flowJson("status", wt);
  assert.deepEqual(d.progress, [captured(git(wt, "log", "--oneline", "-1"))]);
  assert.equal(d.branch, "b");
  assert.equal(d.tasks, null, "a plan.md that does not lint gives no tasks");
  assert.deepEqual(d.files, {
    design: join(workdir, "design.md"),
    plan: join(workdir, "plan.md"),
    details: [join(workdir, "detail/task-2.md"), join(workdir, "detail/task-10.md")],
    merge: join(workdir, "merge.md"),
    notApproved: join(workdir, "not-approved.md"),
    designReview: join(workdir, "design-review.md"),
    log: join(workdir, "log.md"),
    decisionsRecord: join(workdir, "decisions.json"),
  });
  write(join(workdir, "plan.md"), planText("the first", "the second"));
  assert.deepEqual(flowJson("status", wt).tasks, ["the first", "the second"]);
});

test("status names each step of a run from an issue and its scope: the design, the rounds, the base, the push and the decisions", () => {
  setup();
  withOrigin();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const R = join(workdir, "review");
  assert.deepEqual(stepOf(), ["design", null]);
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  assert.deepEqual(stepOf(), ["design-file", null]);
  write(join(workdir, "design.md"), "# Design\n");
  assert.deepEqual(stepOf(), ["plan-file", null]);
  write(join(workdir, "plan.md"), planText("Fix the cache"));
  assert.deepEqual(stepOf(), ["plan-file", null], "no detail/task-1.md");
  write(join(workdir, "detail/task-1.md"), "# Task 1\n");
  assert.deepEqual(stepOf(), ["design-review", null]);
  write(join(workdir, "design-review.md"), "# Design review\n");
  assert.deepEqual(stepOf(), ["open-questions", null]);
  git(wt, "switch", "-q", "-c", "feat");
  assert.deepEqual(stepOf(), ["implement", "task-1"]);
  write(join(wt, "a"), "the change\n");
  assert.deepEqual(stepOf(), ["implement", "task-1"]);
  evidenceFile(join(R, "task-1-evidence.md"));
  assert.deepEqual(stepOf(), ["seats", "task-1"]);
  seatFile(join(R, "task-1-round-1-a.md"), "one");
  assert.deepEqual(stepOf(), ["seats", "task-1"]);
  seatFile(join(R, "task-1-round-1-b.md"), "none");
  assert.deepEqual(stepOf(), ["verify", "task-1"]);
  for (let r = 1; r <= 5; r += 1) {
    roundFile(
      join(R, `task-1-round-${r}.md`),
      r === 1 ? "None." : `- R${r - 1}.1 resolved`,
      captured(finding(`R${r}.1`)),
      "changes-requested",
    );
    assert.deepEqual(stepOf(), [r === 5 ? "round-cap" : "respond", "task-1"], `round ${r}`);
    replyFile(join(R, `task-1-round-${r}-reply.md`), `- R${r}.1 ${FIXED}`);
    assert.deepEqual(stepOf(), ["seats", "task-1"], `the reply of round ${r}`);
  }
  seatFile(join(R, "task-1-round-6-a.md"), "none");
  seatFile(join(R, "task-1-round-6-b.md"), "none");
  assert.deepEqual(stepOf(), ["verify", "task-1"]);
  roundFile(join(R, "task-1-round-6.md"), "- R5.1 resolved", "None.", "approve");
  assert.deepEqual(stepOf(), ["commit", "task-1"]);
  commit("the change");
  assert.deepEqual(stepOf(), ["bring-base-in", null]);
  mergeInProgress();
  assert.deepEqual(stepOf(), ["merge-task", "merge"]);
  write(join(workdir, "merge.md"), "# Merge\n");
  assert.deepEqual(stepOf(), ["implement", "merge"]);
  approve(workdir, "merge");
  assert.deepEqual(stepOf(), ["commit", "merge"]);
  commit("the merge");
  assert.deepEqual(stepOf(), ["bring-base-in", null]);
  write(join(workdir, "log.md"), "# Log\n");
  assert.deepEqual(stepOf(), ["push", null]);
  git(wt, "push", "-q", "-u", "origin", "feat");
  assert.deepEqual(stepOf(), ["decisions", null]);
  commit("a commit after the push");
  assert.deepEqual(stepOf(), ["push", null]);
  git(wt, "push", "-q", "origin", "feat");
  assert.deepEqual(stepOf(), ["decisions", null]);
  git(wt, "commit", "-q", "--allow-empty", "-m", "a commit someone else pushed");
  git(wt, "push", "-q", "origin", "feat");
  git(wt, "reset", "-q", "--keep", "HEAD~1");
  assert.deepEqual(stepOf(), ["decisions", null], "origin's branch moved past HEAD");
  write(join(workdir, "decisions.json"), "[]\n");
  assert.deepEqual(stepOf(), ["done", null]);
});

test("status: a pushed run from an issue in mode ask is done", () => {
  setup();
  withOrigin();
  const workdir = begun(...fromIssueIn("ask"), "--level", "high", "--source", "default");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  write(join(workdir, "design.md"), "# Design\n");
  planned(workdir, "Fix the cache");
  write(join(workdir, "design-review.md"), "# Design review\n");
  git(wt, "switch", "-q", "-c", "feat");
  write(join(wt, "a"), "the change\n");
  approve(workdir, "task-1");
  commit("the change");
  write(join(workdir, "log.md"), "# Log\n");
  assert.deepEqual(stepOf(), ["push", null]);
  git(wt, "push", "-q", "-u", "origin", "feat");
  assert.deepEqual(stepOf(), ["done", null]);
  commit("a commit after the push");
  assert.deepEqual(stepOf(), ["push", null]);
  git(wt, "push", "-q", "origin", "feat");
  assert.deepEqual(stepOf(), ["done", null]);
});

test("status keeps a run from an issue with design.md, plan.md and detail/task-1.md and no design session at design", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  planned(workdir, "the first", "the second");
  assert.deepEqual(stepOf(), ["design", null]);
  write(join(workdir, "design.md"), "# Design\n");
  assert.deepEqual(stepOf(), ["design", null]);
});

test("status walks the plan: plan-file, each task's steps in task-<k>, detail before task 2, then the base", () => {
  setup();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const R = join(workdir, "review");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  write(join(workdir, "design.md"), "# Design\n");
  assert.deepEqual(stepOf(), ["plan-file", null], "no plan.md");
  write(join(workdir, "plan.md"), "## Tasks\n\n### 1. the first\n\n### 2. the second\n");
  write(join(workdir, "detail/task-1.md"), "# Task 1\n");
  assert.deepEqual(stepOf(), ["plan-file", null], "a plan.md with no Reason: lines");
  write(join(workdir, "plan.md"), planText("the first", "the second", "the third"));
  assert.deepEqual(flowJson("status", wt).tasks, ["the first", "the second", "the third"]);
  write(join(workdir, "design-review.md"), "# Design review\n");
  git(wt, "switch", "-q", "-c", "feat");
  assert.deepEqual(stepOf(), ["implement", "task-1"]);
  write(join(wt, "a"), "task 1\n");
  evidenceFile(join(R, "task-1-evidence.md"));
  assert.deepEqual(stepOf(), ["seats", "task-1"]);
  approve(workdir, "task-1");
  assert.deepEqual(stepOf(), ["commit", "task-1"]);
  commit("the first");
  assert.deepEqual(stepOf(), ["detail", "task-2"], "task 1 committed, no detail/task-2.md");
  write(join(workdir, "detail/task-2.md"), "# Task 2\n");
  assert.deepEqual(stepOf(), ["implement", "task-2"]);
  write(join(wt, "a"), "task 2\n");
  approve(workdir, "task-2");
  assert.deepEqual(stepOf(), ["commit", "task-2"]);
  commit("the second");
  assert.deepEqual(stepOf(), ["detail", "task-3"]);
  write(join(workdir, "detail/task-3.md"), "# Task 3\n");
  assert.deepEqual(stepOf(), ["implement", "task-3"]);
  approve(workdir, "task-3");
  write(join(wt, "a"), "task 3\n");
  assert.deepEqual(stepOf(), ["commit", "task-3"]);
  commit("the third");
  assert.deepEqual(stepOf(), ["bring-base-in", null], "every task committed");
});

test("status: a capped task ends the plan: commit in the capped task, then the base, and no later task runs", () => {
  setup();
  const workdir = begun(...fromIssueIn("express"), "--level", "high", "--source", "default");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  write(join(workdir, "design.md"), "# Design\n");
  planned(workdir, "the first", "the second", "the third");
  write(join(workdir, "detail/task-2.md"), "# Task 2\n");
  write(join(workdir, "design-review.md"), "# Design review\n");
  git(wt, "switch", "-q", "-c", "feat");
  write(join(wt, "a"), "task 1\n");
  approve(workdir, "task-1");
  commit("the first");
  write(join(wt, "a"), "task 2\n");
  assert.deepEqual(stepOf(), ["implement", "task-2"]);
  write(join(workdir, "not-approved.md"), "- R5.1 stands.\n- Not started: task 3.\n");
  assert.deepEqual(stepOf(), ["commit", "task-2"]);
  commit("the second, not approved");
  assert.deepEqual(stepOf(), ["bring-base-in", null]);
});

test("status names each step of a pr run: bring-base-in, the merge task and its rounds, the push to the head, and done", () => {
  setup();
  withOrigin();
  const workdir = begun(...PR_FLAGS);
  const R = join(workdir, "review");
  assert.deepEqual(stepOf(), ["bring-base-in", null]);
  mergeInProgress();
  assert.deepEqual(stepOf(), ["merge-task", "merge"]);
  write(join(workdir, "merge.md"), "# Merge\n");
  assert.deepEqual(stepOf(), ["implement", "merge"]);
  evidenceFile(join(R, "merge-evidence.md"));
  assert.deepEqual(stepOf(), ["seats", "merge"]);
  seatFile(join(R, "merge-round-1-a.md"), "none");
  seatFile(join(R, "merge-round-1-b.md"), "none");
  assert.deepEqual(stepOf(), ["verify", "merge"]);
  roundFile(join(R, "merge-round-1.md"), "None.", "None.", "approve");
  assert.deepEqual(stepOf(), ["commit", "merge"]);
  commit("the merge");
  assert.deepEqual(stepOf(), ["push", null]);
  assert.equal(flowJson("status", wt).branch, null);
  git(wt, "push", "-q", "origin", "HEAD:refs/heads/feat/x");
  assert.deepEqual(stepOf(), ["done", null]);
});

test("status goes from bring-base-in straight to push for a pr run whose merge the repository's merge-resolver settled, with no merge round", () => {
  setup();
  withOrigin();
  begun(...PR_FLAGS);
  assert.deepEqual(stepOf(), ["bring-base-in", null]);
  mergeInProgress();
  commit("the merge the command settled");
  assert.deepEqual(stepOf(), ["push", null]);
  git(wt, "push", "-q", "origin", "HEAD:refs/heads/feat/x");
  assert.deepEqual(stepOf(), ["done", null]);
});

test("status stops with no-run when no directory holds a run.json, and begin stops with unknown outside a worktree", () => {
  setup();
  assert.equal(flowJson("status", wt).reason, "no-run");
  assert.equal(
    flowJson("begin", tmp, ...FROM_ISSUE, "--level", "high", "--source", "default").reason,
    "unknown",
  );
});
