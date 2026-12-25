import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";

const plugin = join(import.meta.dirname, "../../plugins/annetaan");
const script = join(plugin, "scripts/worktree.sh");

const tmp = mkdtempSync(join(tmpdir(), "worktree-start-"));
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
  "--version ")
    case "$FAKE_GH" in
      missing) exit 127 ;;
      none) echo something ;;
      *) echo "gh version $FAKE_GH (2026-01-01)" ;;
    esac ;;
  "auth status")
    if [ "$FAKE_AUTH" = fail ]; then echo "not logged in" >&2; exit 1; fi ;;
  "repo view")
    if [ "$FAKE_VIEW" = fail ]; then echo "HTTP 502: bad gateway" >&2; exit 1; fi
    if [ "$3" != --json ] || [ $# -ne 4 ]; then echo "unexpected gh $*" >&2; exit 1; fi
    out=
    for field in \${4//,/ }; do
      case "$field" in
        nameWithOwner) value='"o/r"' ;;
        hasIssuesEnabled) value="$FAKE_ISSUES" ;;
        defaultBranchRef) value="$FAKE_DEFAULT" ;;
        *) echo "unexpected field $field" >&2; exit 1 ;;
      esac
      out="$out,\\"$field\\":$value"
    done
    echo "{\${out#,}}" ;;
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
  FAKE_GH: "2.99.0",
  FAKE_AUTH: "ok",
  FAKE_VIEW: "ok",
  FAKE_ISSUES: "true",
  FAKE_DEFAULT: '{"name":"main"}',
};

type Fake = Readonly<Partial<Record<keyof typeof env, string>>>;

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

const ran = (cwd: string, args: readonly string[], fake: Fake = {}): SpawnSyncReturns<string> =>
  spawnSync("bash", [script, ...args], { cwd, env: { ...env, ...fake }, encoding: "utf8" });

const printed = (cwd: string, args: readonly string[], fake: Fake = {}): unknown => {
  const result = ran(cwd, args, fake);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const clone = cloneOf("clone");

const OK = { status: "ok", main: clone, mainBranch: "main", defaultBranch: "main", gh: "2.99.0" };

const ISSUES_OFF = {
  status: "stop",
  reason: "issues-off",
  message: "issues are turned off in o/r",
  main: clone,
  gh: "2.99.0",
};

const startIn = (file: string): readonly string[] => {
  const text = readFileSync(join(plugin, "skills", file), "utf8");
  const commands = new Set(
    [...text.matchAll(/worktree\.sh (start(?: --[a-z-]+)*)/gu)].map((found) => found[1] ?? ""),
  );
  assert.equal(commands.size, 1, `${file}: ${[...commands].join(" | ")}`);
  return [...commands].flatMap((command) => command.split(" "));
};

for (const { file, issuesOff } of [
  { file: "workflow/from-issue.md", issuesOff: ISSUES_OFF },
  { file: "plan-issues/SKILL.md", issuesOff: ISSUES_OFF },
  { file: "settings/SKILL.md", issuesOff: OK },
  { file: "workflow/from-pr.md", issuesOff: OK },
  { file: "workflow/from-run.md", issuesOff: OK },
]) {
  test(`the start command of ${file} prints ${issuesOff.status} with Issues turned off, and ok with them on`, () => {
    const command = startIn(file);
    assert.deepEqual(printed(clone, command, { FAKE_ISSUES: "false" }), issuesOff);
    assert.deepEqual(printed(clone, command), OK);
  });
}

for (const args of [["start"], ["start", "--issues"]]) {
  const name = `worktree.sh ${args.join(" ")}`;

  test(`${name} prints ok on a branch, on a detached HEAD and from a linked worktree`, () => {
    assert.deepEqual(printed(clone, args), OK);
    const detached = cloneOf(`detached-${args.length}`);
    git(detached, "checkout", "-q", "--detach");
    assert.deepEqual(printed(detached, args), { ...OK, main: detached, mainBranch: null });
    const linked = join(tmp, `linked-${args.length}`);
    git(clone, "worktree", "add", "-q", "--detach", linked);
    assert.deepEqual(printed(linked, args), OK);
  });

  test(`${name} prints a null defaultBranch when origin names none`, () => {
    assert.deepEqual(printed(clone, args, { FAKE_DEFAULT: "null" }), {
      ...OK,
      defaultBranch: null,
    });
  });

  test(`${name} stops with not-a-repo outside a repository`, () => {
    const outside = join(tmp, `outside-${args.length}`);
    mkdirSync(outside);
    assert.deepEqual(printed(outside, args), {
      status: "stop",
      reason: "not-a-repo",
      message: "not inside a git repository",
    });
  });

  test(`${name} stops with no-origin in a clone without origin`, () => {
    const alone = cloneOf(`alone-${args.length}`);
    git(alone, "remote", "remove", "origin");
    assert.deepEqual(printed(alone, args), {
      status: "stop",
      reason: "no-origin",
      message: "the clone has no remote named origin",
      main: alone,
    });
  });

  for (const [fake, message] of [
    ["missing", "gh is not installed"],
    ["2.98.0", "gh 2.99.0 or later is required, found 2.98.0"],
    ["none", "gh 2.99.0 or later is required, found an unknown version"],
  ] as const) {
    test(`${name} stops with gh: ${message}`, () => {
      assert.deepEqual(printed(clone, args, { FAKE_GH: fake }), {
        status: "stop",
        reason: "gh",
        message,
        main: clone,
      });
    });
  }

  test(`${name} stops with gh-auth when gh is not logged in`, () => {
    assert.deepEqual(printed(clone, args, { FAKE_AUTH: "fail" }), {
      status: "stop",
      reason: "gh-auth",
      message: "gh is not logged in: not logged in",
      main: clone,
      gh: "2.99.0",
    });
  });

  test(`${name} stops with repo when gh cannot read the repository`, () => {
    assert.deepEqual(printed(clone, args, { FAKE_VIEW: "fail" }), {
      status: "stop",
      reason: "repo",
      message: "cannot read the repository on GitHub: HTTP 502: bad gateway",
      main: clone,
      gh: "2.99.0",
    });
  });
}

test("worktree.sh start with any other argument exits 1 with the usage on stderr", () => {
  for (const args of [
    ["start", "--no-such-flag"],
    ["start", "--issues", "--issues"],
  ]) {
    const result = ran(clone, args);
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: worktree\.sh start \[--issues\]/u);
  }
});
