import { after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export const script = join(
  import.meta.dirname,
  "../plugins/annetaan/skills/pj-auto/scripts/run.sh",
);

const tmp = mkdtempSync(join(tmpdir(), "run-merge-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
const graph = join(tmp, "graph.json");
mkdirSync(home);
mkdirSync(bin);

const sub = {
  number: 2,
  url: "https://github.com/o/r/issues/2",
  title: "Task",
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  body: "## Goal\n\nx\n\n## Design\n\nTo be drawn.\n",
  labels: { nodes: [{ name: "ready" }] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
};
const parent = {
  number: 1,
  url: "https://github.com/o/r/issues/1",
  title: "Project",
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  body: "From: `main`\n\n## Goal\n\nx\n",
  labels: { nodes: [{ name: "project" }] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
  subIssues: { totalCount: 1, nodes: [sub] },
  comments: { nodes: [] },
};
writeFileSync(graph, `${JSON.stringify({ data: { repository: { issue: parent } } })}\n`);

writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
printf '%s\\n' "$(printf '%s' "$*" | tr '\\n' ' ')" >> '${fake}/gh.log'
none() { echo "no checks reported on the 'feat/2' branch" >&2; exit 1; }
case "$1 $2" in
  "repo view")
    for arg in "$@"; do [ "$arg" = --jq ] && { echo o/r; exit 0; }; done
    echo '{"nameWithOwner":"o/r","squashMergeAllowed":true,"mergeCommitAllowed":false,"rebaseMergeAllowed":false}' ;;
  "api repos/o/r/rules/branches/pj/1") cat '${fake}/ruleset' ;;
  "api repos/o/r/branches/pj/1") echo '{"protected":false}' ;;
  "api graphql")
    for arg in "$@"; do
      case "$arg" in
        query=*"updatedAt body"*) cat '${graph}'; exit 0 ;;
        query=*"ro: ref("*) echo '{"data":{"repository":{"ro":{"compare":{"status":"IDENTICAL"}},"mo":{"totalCount":0},"po":{"nodes":[]}}}}'; exit 0 ;;
      esac
    done
    echo '{"data":{"repository":{"ref":{"branchProtectionRule":null}}}}' ;;
  "pr list") echo '[{"number":3,"state":"OPEN","isDraft":true,"url":"https://github.com/o/r/pull/3","body":"Implements #2"}]' ;;
  "pr view") echo '{"headRefName":"feat/2","isDraft":true,"state":"OPEN"}' ;;
  "pr checks")
    checks="$(cat '${fake}/checks')"
    row() { echo '[{"name":"test","bucket":"'"$1"'","link":"https://example.com/test"}]'; }
    if [ "$5" = name ]; then
      case "$checks" in
        none) none ;;
        later) [ -e '${fake}/polled' ] || { touch '${fake}/polled'; none; } ;;
      esac
      echo '[{"name":"test"}]'
    else
      case "$checks" in
        none) none ;;
        fail) row fail; exit 1 ;;
        cancel) row cancel; exit 1 ;;
        pending) row pending; exit 8 ;;
        slow) [ -e '${fake}/settled' ] || { touch '${fake}/settled'; row pending; exit 8; } ;;
      esac
      row pass
    fi ;;
  "pr ready"|"pr merge") ;;
  "issue view") echo '{"state":"OPEN","updatedAt":"2000-01-01T00:00:00Z","labels":[],"parent":{"number":1},"body":""}' ;;
  "issue close") ;;
  "api user") echo '{"login":"me"}' ;;
  "api repos/o/r/issues/1") cat '${fake}/parent' ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

writeFileSync(
  join(bin, "hc"),
  `#!/usr/bin/env bash
echo '{"address":"t3","created_ms":1,"labels":{"annetaan.ex-drive":"run","annetaan.ex-drive.issue":"1"}}'
`,
  { mode: 0o755 },
);

export const DRIVER_WAIT = "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS";

export const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name !== DRIVER_WAIT && name !== "HC_TERMINAL_ID",
    ),
  ),
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
  ANNETAAN_POLL_MS: "50",
};

export const git = (cwd: string, ...args: readonly string[]): string => {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

git(tmp, "config", "--global", "init.defaultBranch", "main");

export const closedComment = join(tmp, "closed.md");
export const unmarked = join(tmp, "unmarked.md");
writeFileSync(closedComment, "**[pj-auto]** closed\n");
writeFileSync(unmarked, "closed\n");

export const clone = join(tmp, "clone");

export const setup = (workflow: string, ruleset: string, checks: string): void => {
  for (const dir of ["origin.git", "seed", "clone", "fake"]) {
    rmSync(join(tmp, dir), { recursive: true, force: true });
  }
  mkdirSync(fake);
  writeFileSync(join(fake, "ruleset"), `${ruleset}\n`);
  writeFileSync(join(fake, "checks"), `${checks}\n`);
  git(tmp, "init", "-q", "--bare", "origin.git");
  git(tmp, "clone", "-q", "origin.git", "seed");
  const seed = join(tmp, "seed");
  writeFileSync(join(seed, "a"), "one\n");
  git(seed, "add", "a");
  git(seed, "commit", "-q", "-m", "init");
  git(seed, "push", "-q", "origin", "HEAD:refs/heads/main", "HEAD:refs/heads/pj/1");
  if (workflow !== "") {
    mkdirSync(join(seed, ".github/workflows"), { recursive: true });
    writeFileSync(join(seed, ".github/workflows/test.yml"), `${workflow}\n`);
    git(seed, "add", ".github/workflows/test.yml");
  }
  writeFileSync(join(seed, "a"), "two\n");
  git(seed, "commit", "-q", "-am", "work");
  git(seed, "push", "-q", "origin", "HEAD:refs/heads/feat/2");
  git(tmp, "clone", "-q", "origin.git", "clone");
  appendFileSync(join(clone, ".git/info/exclude"), "work-reports/\n.claude/worktrees/\n");
  git(clone, "worktree", "add", "-q", "-b", "feat/2", runWorktree, "origin/feat/2");
};

export const runName = "pj-1-2-2026-01-01-0000";
export const runWorktree = join(clone, ".claude/worktrees", runName);

export type Merged = {
  readonly status: string;
  readonly reason?: string;
  readonly message?: string;
  readonly issue?: string;
  readonly branch?: { readonly name: string; readonly local: string; readonly remote: string };
  readonly worktree?: { readonly name: string; readonly moved: readonly string[] } | null;
  readonly errors?: readonly { readonly step: string; readonly message: string }[];
};

const mergeWith = (more: Readonly<Record<string, string>>, ...extra: readonly string[]): Merged => {
  const result = spawnSync(
    "bash",
    [script, "merge", "1", "2", "3", "--comment", closedComment, ...extra],
    { cwd: clone, env: { ...env, ...more }, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

export const merge = (...extra: readonly string[]): Merged => mergeWith({}, ...extra);

export const driveMerge = (login: string, labels: readonly string[]): Merged => {
  writeFileSync(
    join(fake, "parent"),
    `${JSON.stringify({ assignees: [{ login }], labels: labels.map((name) => ({ name })) })}\n`,
  );
  return mergeWith({ HC_TERMINAL_ID: "t3" });
};

export const calls = (): readonly string[] => {
  const log = join(fake, "gh.log");
  if (!existsSync(log)) {
    return [];
  }
  const lines = readFileSync(log, "utf8").split("\n");
  return lines.slice(0, -1);
};

export const logged = (line: string): boolean => calls().includes(line);

export const polls = (): number =>
  calls().filter((line) => line === "pr checks 3 --json name").length;

export const settles = (): number =>
  calls().filter((line) => line === "pr checks 3 --json name,bucket,link").length;

export const ON_PR = "on:\n  pull_request:\n  push:\n    branches: [main]";
export const ON_MAIN = "on:\n  pull_request:\n    branches: [main]";
export const REQUIRED = '[{"type":"required_status_checks"}]';

export const branchListed = (branch: string): boolean =>
  git(clone, "branch", "--list", branch).trim() !== "";
