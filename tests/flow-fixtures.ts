import { after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { flow as runFlow } from "../plugins/annetaan/scripts/flow.ts";
import { codesOf, type Reason } from "./lint-codes.ts";
import { within } from "./within.ts";

process.env["TZ"] = "Asia/Tokyo";

export const script = join(import.meta.dirname, "../plugins/annetaan/scripts/flow.sh");
export const scripts = dirname(script);
export const levelSh = join(scripts, "level.sh");

export const tmp = mkdtempSync(join(tmpdir(), "flow-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
mkdirSync(home);

const issueBin = join(tmp, "issue-bin");
const issueFile = join(tmp, "issue.json");
const terminalFile = join(tmp, "terminal.json");
mkdirSync(issueBin);
writeFileSync(
  join(issueBin, "gh"),
  `#!/usr/bin/env bash
if [ "$*" != "issue view 5 --json labels,comments" ]; then echo "unexpected gh $*" >&2; exit 1; fi
if [ ! -e '${issueFile}' ]; then echo "HTTP 503" >&2; exit 1; fi
cat '${issueFile}'
`,
  { mode: 0o755 },
);
writeFileSync(
  join(issueBin, "hc"),
  `#!/usr/bin/env bash
if [ "$*" != "get --json t3" ]; then echo "no terminal: $*" >&2; exit 1; fi
cat '${terminalFile}'
`,
  { mode: 0o755 },
);

export const issueReads = (
  issue: { readonly labels?: readonly string[]; readonly comments?: readonly string[] } | null,
): void => {
  if (issue === null) {
    rmSync(issueFile, { force: true });
    return;
  }
  const { labels = [], comments = [] } = issue;
  writeFileSync(
    issueFile,
    JSON.stringify({
      labels: labels.map((name) => ({ name })),
      comments: comments.map((body) => ({ body })),
    }),
  );
};

export const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "HC_TERMINAL_ID")),
  PATH: `${issueBin}:${process.env["PATH"] ?? ""}`,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

export const drivenEnv = (n: number): typeof env & { readonly HC_TERMINAL_ID: string } => {
  writeFileSync(
    terminalFile,
    JSON.stringify({
      address: "t3",
      created_ms: 1,
      labels: { "annetaan.ex-drive": "run", "annetaan.ex-drive.issue": String(n) },
    }),
  );
  return { ...env, HC_TERMINAL_ID: "t3" };
};

export const bin = join(tmp, "bin");
export const fakePath = `${bin}:${process.env["PATH"] ?? ""}`;

const work = join(tmp, "work");
export const main = join(realpathSync(tmp), "work");
export const wt = join(main, ".claude/worktrees/run-test");
export const report = join(wt, "work-reports/2026-01-01-0000-aaaaaaa");

export const gitResult = (cwd: string, ...args: readonly string[]) =>
  spawnSync("git", args, { cwd, env, encoding: "utf8" });

export const git = (cwd: string, ...args: readonly string[]): string => {
  const result = gitResult(cwd, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

git(tmp, "config", "--global", "init.defaultBranch", "main");

export const read = (path: string): string => readFileSync(path, "utf8");

export const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

export const captured = (text: string): string => text.replace(/\n+$/, "");

export const lines = (text: string): string[] => {
  const all = text.split("\n");
  return all.at(-1) === "" ? all.slice(0, -1) : all;
};

export const isDir = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

type Exited = { readonly status: number | null; readonly stdout: string; readonly stderr: string };

export const printed = (result: Exited): string => {
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  return result.stdout;
};

export const flow = (...args: readonly string[]): Exited => {
  const { code, stdout, stderr } = within(main, env, () => runFlow(args));
  return { status: code, stdout, stderr };
};

export const flowJson = (...args: readonly string[]) => JSON.parse(printed(flow(...args)));

export const startFlow = (...args: readonly string[]): Exited =>
  spawnSync("bash", [script, ...args], { cwd: main, env, encoding: "utf8" });

export const startFlowJson = (...args: readonly string[]) =>
  JSON.parse(printed(startFlow(...args)));

export const refused = (...args: readonly string[]): void => {
  const result = flow(...args);
  assert.equal(result.status, 1, `flow.sh ${args.join(" ")}: ${result.stdout}${result.stderr}`);
};

type Ran = { code: number | null; stdout: string; stderr: string };

export const runAsync = (...args: readonly string[]) =>
  new Promise<Ran>((resolve, reject) => {
    const child = spawn("bash", [script, ...args], { cwd: main, env });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });

export const setup = (): void => {
  issueReads({});
  rmSync(work, { recursive: true, force: true });
  git(tmp, "init", "-q", work);
  write(join(main, "a"), "one\n");
  write(join(main, "c"), "cee\n");
  git(main, "add", "a", "c");
  git(main, "commit", "-q", "-m", "init");
  appendFileSync(
    join(main, ".git/info/exclude"),
    "work-reports/\n.claude/worktrees/\nnode_modules/\n",
  );
  git(main, "worktree", "add", "-q", "--detach", ".claude/worktrees/run-test", "HEAD");
};

export const dirty = (): void => {
  write(join(wt, "a"), "two\n");
  write(join(wt, "c"), "staged\n");
  git(wt, "add", "c");
  write(join(wt, "b"), "new\n");
  write(join(wt, "node_modules/x"), "dep\n");
};

export const probe = (seat: string, name: string, text: string): string => {
  const dir = join(report, "seats", seat, name);
  write(join(dir, "run.sh"), `${text}\n`);
  return dir;
};

export const begun = (...args: readonly string[]): string => flowJson("begin", wt, ...args).workdir;

export const STANDALONE = [
  "--entry",
  "standalone",
  "--base",
  "main",
  "--issue",
  "5",
  "--decisions",
  "issue",
] as const;

export const ASK = [
  "--entry",
  "standalone",
  "--base",
  "main",
  "--issue",
  "5",
  "--decisions",
  "ask",
] as const;

export const mergeInProgress = (): string => {
  write(join(wt, "a"), "side\n");
  git(wt, "commit", "-q", "-am", "side");
  const beforeMerge = captured(git(wt, "rev-parse", "HEAD"));
  git(main, "branch", "other", "HEAD");
  git(main, "checkout", "-q", "other");
  write(join(main, "a"), "other\n");
  git(main, "commit", "-q", "-am", "other");
  assert.notEqual(gitResult(wt, "merge", "-q", "other").status, 0, "the merge did not conflict");
  assert.ok(existsSync(join(main, ".git/worktrees/run-test/MERGE_HEAD")), "no merge in progress");
  return beforeMerge;
};

export const RECORD_KEYS = [
  "start",
  "entry",
  "base",
  "head",
  "level",
  "source",
  "issue",
  "pr",
  "express",
  "decisions",
  "designSession",
  "phases",
] as const;

export const ISO_SECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u;

export const FACT_KEYS = [
  "workdir",
  "branch",
  "agents",
  "seats",
  "progress",
  "dirty",
  "merging",
  "tasks",
  "next",
  "files",
  "scope",
] as const;

export const SCOPE_KEYS = ["round", "cap", "verdict", "open", "seatFiles", "evidence"] as const;

export const CMD =
  "`/abs/plugin/scripts/flow.sh run /abs/wt a /abs/wt/work-reports/2026-09-19-1346-a1b2c3d/seats/a/probe`";

export const passes = (path: string, kind: string): void => {
  const d = flowJson("lint", path);
  assert.deepEqual([d.status, d.ok, d.kind, d.reasons], ["ok", true, kind, []], `lint ${path}`);
};

export const gives = (path: string, reasons: readonly string[]): readonly Reason[] => {
  const d = flowJson("lint", path);
  assert.deepEqual([d.ok, codesOf(d.reasons)], [false, reasons], `lint ${path}`);
  return d.reasons;
};

export type Pair = readonly [string, string];

export const swap = (path: string, ...pairs: readonly Pair[]): void => {
  const text = pairs.reduce((acc, [old, replacement]) => {
    const parts = acc.split(old);
    assert.equal(parts.length, 2, `${JSON.stringify(old)} is not in ${path} once`);
    return parts.join(replacement);
  }, read(path));
  writeFileSync(path, text);
};

export const breaks = (file: string, reason: string, ...pairs: readonly Pair[]): string => {
  const good = captured(read(file));
  swap(file, ...pairs);
  const d = flowJson("lint", file);
  assert.deepEqual(
    [d.ok, codesOf(d.reasons)],
    [false, [reason]],
    `lint ${file} did not give only ${reason}`,
  );
  writeFileSync(file, `${good}\n`);
  passes(file, d.kind);
  return d.reasons[0].fix;
};

export const evidenceFile = (path: string): void => {
  write(
    path,
    `# Evidence

## Acceptance criteria

- keeps: the tests pass
  - ran: bash tests/run.sh
  - saw: ok
- changes: the retry stops at zero attempts
  - before: exit 1, FAIL
  - ran: bash tests/retry.sh
  - saw: PASS
- changes: the browser flow works
  - not run: no browser here

## Flows

- sign out, then sign in again
  - ran: bash tests/signin.sh
  - saw: 3 passed

## Reproduced first

- ran: bash tests/retry.sh before the fix
  - saw: FAIL stops at zero attempts
`,
  );
};

export const seatFile = (path: string, findings?: "none" | "one"): void => {
  const body =
    findings === "none"
      ? "None."
      : `### 1. the cache keeps a stale value\n\nCommand: ${CMD}\nPrinted: exit 1, stale\nRequired: the value is fresh`;
  write(path, `# Seat\n\n## Findings\n\n${body}\n\n## Not run\n\nNone.\n`);
};

export const finding = (id: string): string =>
  `### ${id} the cache keeps a stale value\n\nFound by: a, b\nCommand: ${CMD}\nPrinted: exit 1, stale\nRequired: the value is fresh\nBreaks: the second sign-in shows the old value\n`;

export const twoFindings = (first: string, second: string): string =>
  captured(`${finding(first)}\n${finding(second)}`);

export const roundFile = (path: string, earlier: string, fresh: string, verdict: string): void => {
  write(
    path,
    `# Round\n\nSeats: a on opus, b on fable\n\n## Earlier findings\n\n${earlier}\n\n## New findings\n\n${fresh}\n\n## Dropped\n\n- a: none\n- b: none\n\n## Not run\n\nNone.\n\n## Verdict\n\n${verdict}\n`,
  );
};

export const replyFile = (path: string, ...answers: readonly string[]): void => {
  write(path, `# Reply\n\n${answers.map((line) => `${line}\n`).join("")}`);
};

export const SIBLINGS = "siblings: `git grep -n clearCache`; saw: 2 lines, both clear the cache";

export const FIXED = `fixed: the cache is cleared on sign-out. ran: ${CMD}; saw: exit 0; ${SIBLINGS}`;

export const scoped = (scope: string) => {
  const d = flowJson("status", wt);
  assert.equal(d.scope, scope, `the run is in ${d.scope}, not ${scope}: next ${d.next}`);
  return d;
};

export const planText = (...names: readonly string[]): string =>
  `## Tasks\n\n${names
    .map(
      (name, i) =>
        `### ${i + 1}. ${name}\n\nReason: ${names.length === 1 ? "whole" : `${name} is judged alone`}\n`,
    )
    .join("\n")}`;

export const planned = (workdir: string, ...names: readonly string[]): void => {
  write(join(workdir, "plan.md"), planText(...names));
  write(join(workdir, "detail/task-1.md"), "# Task 1\n");
};

export const inWork = (workdir: string): void => {
  write(join(workdir, "design.md"), "# Design\n");
  planned(workdir, "Fix the cache");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  git(wt, "switch", "-q", "-c", "feat");
};

export const withOrigin = (): void => {
  const origin = join(tmp, "origin.git");
  rmSync(origin, { recursive: true, force: true });
  git(tmp, "init", "-q", "--bare", origin);
  git(main, "remote", "add", "origin", origin);
  git(main, "push", "-q", "origin", "main");
};

export const orNone = (entries: readonly string[]): readonly string[] =>
  entries.length > 0 ? entries : ["None."];

const judgementOf = (draft: string): string => {
  const text = lines(read(draft));
  const kept = text.flatMap((line) => {
    const id = /^### (R\d+\.\d+) /.exec(line)?.[1];
    return id === undefined
      ? []
      : [`- ${id}`, "  Required: the design holds", "  Breaks: the flow fails"];
  });
  const stands = text.flatMap((line) => {
    const id = /^- (R\d+\.\d+) stands/.exec(line)?.[1];
    return id === undefined ? [] : [`- ${id} stands: it still fails`];
  });
  return [
    "Seats: a on opus, b on fable",
    "",
    "## Keep",
    "",
    ...orNone(kept),
    "",
    "## Drop",
    "",
    "None.",
    "",
    "## Earlier",
    "",
    ...orNone(stands),
    "",
    "## Not run",
    "",
    "None.",
    "",
  ].join("\n");
};

export const judgementFile = (scope: string, text: string): string => {
  const { workdir, round } = scoped(scope);
  const path = join(workdir, "drafts", `${scope}-round-${round}-judgement.md`);
  write(path, text);
  return path;
};

export const roundFromJudgement = (scope: string) => {
  const { workdir, round } = scoped(scope);
  const judgement = judgementOf(join(workdir, "drafts", `${scope}-round-${round}.md`));
  const d = flowJson("round", wt, scope, judgementFile(scope, judgement));
  assert.equal(d.status, "ok", JSON.stringify(d));
  return d;
};
