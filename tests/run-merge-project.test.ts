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

const script = join(import.meta.dirname, "../plugins/annetaan/skills/pj-auto/scripts/run.sh");

const tmp = mkdtempSync(join(tmpdir(), "run-merge-project-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const graph = join(tmp, "graph.json");
const branches = join(tmp, "branches.json");
const checks = join(tmp, "checks");
const log = join(tmp, "gh.log");
mkdirSync(home);
mkdirSync(bin);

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
  body: "From: `main`\n\n## Goal\n\nx\n",
  labels: { nodes: [{ name: "project" }] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
  comments: { nodes: [] },
};

const projectPr = { url: "https://github.com/o/r/pull/5", number: 5, mergeable: "MERGEABLE" };

const setProject = (
  state: "OPEN" | "CLOSED",
  status: "BEHIND" | "IDENTICAL",
  prs: readonly object[],
  result: "pass" | "fail",
): void => {
  const node = { ...sub, state, stateReason: state === "CLOSED" ? "COMPLETED" : null };
  const issue = { ...parent, subIssues: { totalCount: 1, nodes: [node] } };
  writeFileSync(graph, `${JSON.stringify({ data: { repository: { issue } } })}\n`);
  const repository = { ro: { compare: { status } }, mo: { totalCount: 0 }, po: { nodes: prs } };
  writeFileSync(branches, `${JSON.stringify({ data: { repository } })}\n`);
  writeFileSync(checks, `${result}\n`);
  writeFileSync(log, "");
};

writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
printf '%s\\n' "$(printf '%s' "$*" | tr '\\n' ' ')" >> '${log}'
case "$1 $2" in
  "repo view")
    for arg in "$@"; do [ "$arg" = --jq ] && { echo o/r; exit 0; }; done
    echo '{"nameWithOwner":"o/r","squashMergeAllowed":true,"mergeCommitAllowed":false,"rebaseMergeAllowed":false}' ;;
  "api repos/o/r/rules/branches/main") echo '[]' ;;
  "api repos/o/r/branches/main") echo '{"protected":false}' ;;
  "api graphql")
    for arg in "$@"; do
      case "$arg" in
        query=*"updatedAt body"*) cat '${graph}'; exit 0 ;;
        query=*"ro: ref("*) cat '${branches}'; exit 0 ;;
      esac
    done
    echo '{"data":{"repository":{"ref":{"branchProtectionRule":null}}}}' ;;
  "pr list") echo '[]' ;;
  "pr view") echo '{"headRefName":"pj/1","baseRefName":"main","isDraft":false,"state":"OPEN","reviewDecision":"","mergeStateStatus":"CLEAN"}' ;;
  "pr checks")
    result="$(cat '${checks}')"
    echo '[{"name":"test","bucket":"'"$result"'","link":"https://example.com/test"}]'
    [ "$result" = pass ] || exit 1 ;;
  "pr merge") ;;
  "api user") echo '{"login":"me"}' ;;
  "api repos/o/r/issues/1") echo '{"assignees":[{"login":"rival"}],"labels":[{"name":"project"},{"name":"driving"}]}' ;;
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

const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name !== "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS" && name !== "HC_TERMINAL_ID",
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
git(seed, "push", "-q", "origin", "HEAD:refs/heads/main");
writeFileSync(join(seed, "a"), "two\n");
git(seed, "commit", "-q", "-am", "work");
git(seed, "push", "-q", "origin", "HEAD:refs/heads/pj/1");
git(tmp, "clone", "-q", "origin.git", "clone");
const clone = join(tmp, "clone");
appendFileSync(join(clone, ".git/info/exclude"), "work-reports/\n.claude/worktrees/\n");

type Merged = {
  readonly status: string;
  readonly reason?: string;
  readonly pr?: number;
  readonly url?: string;
  readonly method?: string;
  readonly base?: string;
  readonly from?: string;
};

const mergeProject = (more: Readonly<Record<string, string>> = {}): Merged => {
  const result = spawnSync("bash", [script, "merge-project", "1"], {
    cwd: realpathSync(clone),
    env: { ...env, ...more },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const merged = (): boolean =>
  existsSync(log) &&
  readFileSync(log, "utf8")
    .split("\n")
    .some((l) => l.startsWith("pr merge"));

test("merge-project merges the open project pull request into from once every check passes", () => {
  setProject("CLOSED", "BEHIND", [projectPr], "pass");
  assert.deepEqual(mergeProject(), {
    status: "merged",
    pr: 5,
    url: projectPr.url,
    method: "squash",
    base: "pj/1",
    from: "main",
  });
  assert.ok(readFileSync(log, "utf8").includes("pr merge 5 --squash"), readFileSync(log, "utf8"));
});

test("merge-project stops with not-due while a sub-issue is open", () => {
  setProject("OPEN", "BEHIND", [projectPr], "pass");
  const out = mergeProject();
  assert.deepEqual([out.status, out.reason], ["stop", "not-due"]);
  assert.equal(merged(), false);
});

test("merge-project stops with no-pr with every sub-issue closed and no project pull request", () => {
  setProject("CLOSED", "BEHIND", [], "pass");
  const out = mergeProject();
  assert.deepEqual([out.status, out.reason], ["stop", "no-pr"]);
  assert.equal(merged(), false);
});

test("merge-project stops with merged on a merged project", () => {
  setProject("CLOSED", "IDENTICAL", [], "pass");
  const out = mergeProject();
  assert.deepEqual([out.status, out.reason], ["stop", "merged"]);
  assert.equal(merged(), false);
});

test("merge-project stops with checks-failed on a failing check", () => {
  setProject("CLOSED", "BEHIND", [projectPr], "fail");
  const out = mergeProject();
  assert.deepEqual([out.status, out.reason], ["stop", "checks-failed"]);
  assert.equal(merged(), false);
});

test("merge-project with no project prints the usage and exits 1", () => {
  const result = spawnSync("bash", [script, "merge-project"], {
    cwd: realpathSync(clone),
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /run\.sh merge-project <P>/u);
});

test("merge-project: a drive's run whose parent moved stops not-driven before gh pr merge", () => {
  setProject("CLOSED", "BEHIND", [projectPr], "pass");
  const out = mergeProject({ HC_TERMINAL_ID: "t3" });
  assert.deepEqual([out.status, out.reason, out.pr], ["stop", "not-driven", 5]);
  assert.equal(merged(), false);
});
