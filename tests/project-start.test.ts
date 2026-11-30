import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";

const script = join(import.meta.dirname, "../plugins/annetaan/skills/pj1-plan/scripts/project.sh");

const tmp = mkdtempSync(join(tmpdir(), "project-start-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
mkdirSync(home);
mkdirSync(bin);

writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
case "$1 $2" in
  "--version ") echo "gh version 2.99.0 (2026-01-01)" ;;
  "auth status") ;;
  "repo view")
    if [ "$FAKE_VIEW" = fail ]; then echo "HTTP 502: bad gateway" >&2; exit 1; fi
    echo '{"nameWithOwner":"o/r","url":"https://github.com/o/r","hasIssuesEnabled":'"\${FAKE_ISSUES:-true}"',"defaultBranchRef":{"name":"main"}}' ;;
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
git(seed, "commit", "-q", "-m", "init");
git(seed, "push", "-q", "origin", "HEAD:refs/heads/main");

const cloneOf = (name: string): string => {
  git(tmp, "clone", "-q", "origin.git", name);
  return realpathSync(join(tmp, name));
};

const projectSh = (
  cwd: string,
  args: readonly string[],
  extra: Readonly<Record<string, string>> = {},
): SpawnSyncReturns<string> =>
  spawnSync("bash", [script, ...args], { cwd, env: { ...env, ...extra }, encoding: "utf8" });

const startLine = (cwd: string, extra: Readonly<Record<string, string>> = {}): unknown => {
  const result = projectSh(cwd, ["--start"], extra);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const clone = cloneOf("clone");

test("project.sh --start prints the facts on a branch", () => {
  assert.deepEqual(startLine(clone), {
    status: "ok",
    main: clone,
    repo: "o/r",
    url: "https://github.com/o/r",
    defaultBranch: "main",
    currentBranch: "main",
    gh: "2.99.0",
  });
});

test("project.sh --start gives a null currentBranch on a detached HEAD", () => {
  const detached = cloneOf("detached");
  git(detached, "checkout", "-q", "--detach");
  assert.deepEqual(startLine(detached), {
    status: "ok",
    main: detached,
    repo: "o/r",
    url: "https://github.com/o/r",
    defaultBranch: "main",
    currentBranch: null,
    gh: "2.99.0",
  });
});

test("project.sh --start stops with not-a-repo outside a repository", () => {
  const outside = join(tmp, "outside");
  mkdirSync(outside);
  assert.deepEqual(startLine(outside), {
    status: "stop",
    reason: "not-a-repo",
    message: "not inside a git repository",
  });
});

test("project.sh --start stops with no-origin in a clone without origin", () => {
  const bare = cloneOf("no-origin");
  git(bare, "remote", "remove", "origin");
  assert.deepEqual(startLine(bare), {
    status: "stop",
    reason: "no-origin",
    message: "the clone has no remote named origin",
  });
});

test("project.sh --start stops with issues-off when issues are turned off", () => {
  assert.deepEqual(startLine(clone, { FAKE_ISSUES: "false" }), {
    status: "stop",
    reason: "issues-off",
    message: "issues are turned off in o/r",
  });
});

test("project.sh --start exits 1 when gh repo view fails", () => {
  const result = projectSh(clone, ["--start"], { FAKE_VIEW: "fail" });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.ok(result.stderr.includes("cannot read the repository"), result.stderr);
});

test("project.sh --start takes no parent", () => {
  const result = projectSh(clone, ["1", "--start"]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("--start takes no parent"), result.stderr);
});
