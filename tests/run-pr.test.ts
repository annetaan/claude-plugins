import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const script = join(import.meta.dirname, "../plugins/annetaan/skills/pj4-running/scripts/run.sh");

const tmp = mkdtempSync(join(tmpdir(), "run-pr-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const graph = join(tmp, "graph.json");
const branches = join(tmp, "branches.json");
const log = join(tmp, "gh.log");
const body = join(tmp, "body.md");
mkdirSync(home);
mkdirSync(bin);
writeFileSync(body, "Part of #1\n");

const sub = {
  number: 2,
  url: "https://github.com/o/r/issues/2",
  title: "Task",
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
  body: "From: `main`\nRoadmap: `roadmap.md` Committed\n\n## Goal\n\nx\n",
  labels: { nodes: [{ name: "project" }] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
  comments: { nodes: [] },
};
const setGraph = (state: "OPEN" | "CLOSED"): void => {
  const node = { ...sub, state, stateReason: state === "CLOSED" ? "COMPLETED" : null };
  const issue = { ...parent, subIssues: { totalCount: 1, nodes: [node] } };
  writeFileSync(graph, `${JSON.stringify({ data: { repository: { issue } } })}\n`);
};

const setRoadmap = (text: string): void => {
  const repository = {
    ro: { compare: { status: "BEHIND" } },
    mo: { totalCount: 0 },
    po: { nodes: [] },
    roadmapBlob: { text },
  };
  writeFileSync(branches, `${JSON.stringify({ data: { repository } })}\n`);
};

writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
echo "$*" | tr '\\n' ' ' >> '${log}'
echo >> '${log}'
case "$1 $2" in
  "repo view")
    for arg in "$@"; do [ "$arg" = --jq ] && { echo o/r; exit 0; }; done
    echo '{"nameWithOwner":"o/r"}' ;;
  "pr list")
    for arg in "$@"; do [ "$arg" = --head ] && { echo '[]'; exit 0; }; done
    echo '[{"number":3,"state":"MERGED","isDraft":false,"url":"https://github.com/o/r/pull/3","body":"Implements #2"}]' ;;
  "pr create") echo 'https://github.com/o/r/pull/5' ;;
  "api graphql")
    for arg in "$@"; do
      case "$arg" in
        query=*"updatedAt body"*) cat '${graph}'; exit 0 ;;
        query=*"ro: ref("*) cat '${branches}'; exit 0 ;;
      esac
    done
    echo "unexpected gh $*" >&2; exit 1 ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

const env = {
  ...process.env,
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const git = (cwd: string, ...args: readonly string[]): void => {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
};

git(tmp, "config", "--global", "init.defaultBranch", "main");
git(tmp, "init", "-q", "--bare", "origin.git");
git(tmp, "clone", "-q", "origin.git", "seed");
const seed = join(tmp, "seed");
writeFileSync(join(seed, "a"), "one\n");
git(seed, "add", "a");
git(seed, "commit", "-q", "-m", "a");
git(seed, "push", "-q", "origin", "HEAD:refs/heads/main", "HEAD:refs/heads/pj/1");
git(tmp, "clone", "-q", "origin.git", "clone");
const clone = join(tmp, "clone");
appendFileSync(join(clone, ".git/info/exclude"), "work-reports/\n.claude/worktrees/\n");

type Opened = {
  readonly status: string;
  readonly reason?: string;
  readonly message?: string;
  readonly pr?: number;
  readonly base?: string;
  readonly from?: string;
};

const pr = (): Opened => {
  writeFileSync(log, "");
  const result = spawnSync("bash", [script, "pr", "1", "--body", body], {
    cwd: realpathSync(clone),
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const created = (): boolean =>
  existsSync(log) &&
  readFileSync(log, "utf8")
    .split("\n")
    .some((l) => l.startsWith("pr create"));

test("pr stops with roadmap-task while the roadmap task is due", () => {
  setGraph("CLOSED");
  setRoadmap("# Roadmap\n\n## Committed\n\nbody\n");
  const out = pr();
  assert.deepEqual(
    [out.status, out.reason, out.base, out.from],
    ["stop", "roadmap-task", "pj/1", "main"],
  );
  assert.match(out.message ?? "", /\/annetaan:pj3-doctor 1/u);
  assert.equal(created(), false);
});

test("pr opens the pull request once the entry is gone from the base branch", () => {
  setGraph("CLOSED");
  setRoadmap("## Other\n");
  const out = pr();
  assert.deepEqual([out.status, out.pr], ["opened", 5], JSON.stringify(out));
  assert.equal(created(), true);
});

test("pr stops with not-due while a sub-issue is open", () => {
  setGraph("OPEN");
  setRoadmap("## Other\n");
  const out = pr();
  assert.deepEqual(
    [out.status, out.reason, out.base, out.from],
    ["stop", "not-due", "pj/1", "main"],
  );
  assert.equal(created(), false);
});
