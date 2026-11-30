import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { spawnSync } from "node:child_process";
import { stampOf } from "../plugins/annetaan/scripts/pure/reports.ts";
import {
  captured,
  type Created,
  env,
  git,
  gitResult,
  lines,
  main,
  other,
  script,
  tip,
  tmp,
} from "./worktree-create-fixtures.ts";

const createIn = (cwd: string, ...args: readonly string[]) => {
  const result = spawnSync("bash", [script, "create", ...args], { cwd, env, encoding: "utf8" });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

test("a create against a moved origin prints ready on origin's tip, adds both lines to the exclude file, and leaves its worktree and MAIN clean", () => {
  const result = createIn(main, "main", "--kind", "run");
  assert.equal(result.code, 0, result.stderr);
  const d = JSON.parse(result.stdout) as Created;
  assert.equal(d.status, "ready", result.stdout);
  assert.equal(d.head, tip, `head is not origin's tip: ${result.stdout}`);
  assert.deepEqual(d.ignored, [".claude/worktrees/", "work-reports/"]);
  const exclude = lines(readFileSync(join(main, ".git/info/exclude"), "utf8"));
  assert.equal(exclude.filter((line) => line === "work-reports/").length, 1);
  assert.equal(exclude.filter((line) => line === ".claude/worktrees/").length, 1);
  const listed = lines(git(main, "worktree", "list", "--porcelain"));
  assert.ok(listed.includes(`worktree ${d.worktree}`), `git worktree list misses ${d.worktree}`);
  const gitdir = captured(readFileSync(join(d.worktree, ".git"), "utf8")).slice("gitdir: ".length);
  assert.equal(basename(gitdir), d.name, `${d.name} has the git dir ${gitdir}`);
  assert.equal(
    git(d.worktree, "status", "--porcelain"),
    "",
    `status of ${d.worktree} is not empty`,
  );
  assert.equal(git(main, "status", "--porcelain"), "", "status of MAIN is not empty");
});

test("create stops with still-not-ignored and removes the worktree it made", () => {
  const negatedOrigin = join(tmp, "negated.git");
  const negated = join(tmp, "negated");
  git(tmp, "init", "-q", "--bare", "-b", "main", negatedOrigin);
  git(tmp, "init", "-q", "-b", "main", negated);
  const negatedMain = realpathSync(negated);
  writeFileSync(join(negatedMain, ".gitignore"), "!work-reports/\n");
  git(negatedMain, "add", ".gitignore");
  git(negatedMain, "commit", "-q", "-m", "init");
  git(negatedMain, "remote", "add", "origin", negatedOrigin);
  git(negatedMain, "push", "-q", "origin", "main");
  const result = spawnSync("bash", [script, "create", "main", "--kind", "run"], {
    cwd: negatedMain,
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const d = JSON.parse(result.stdout) as {
    readonly status: string;
    readonly reason: string;
    readonly notIgnored: readonly string[];
    readonly ignored: readonly string[];
    readonly base: string;
  };
  assert.equal(d.status, "stop", result.stdout);
  assert.equal(d.reason, "still-not-ignored");
  assert.deepEqual(d.notIgnored, ["work-reports/"]);
  assert.deepEqual(d.ignored, [".claude/worktrees/", "work-reports/"]);
  assert.equal(d.base, "main");
  assert.deepEqual(
    lines(git(negatedMain, "worktree", "list", "--porcelain")).filter((line) =>
      line.startsWith("worktree "),
    ),
    [`worktree ${negatedMain}`],
  );
  assert.deepEqual(readdirSync(join(negatedMain, ".claude/worktrees")), []);
});

test("create on still-not-ignored leaves no worktree and moves nothing when the repository tracks a work report", () => {
  const trackedOrigin = join(tmp, "tracked.git");
  const tracked = join(tmp, "tracked");
  git(tmp, "init", "-q", "--bare", "-b", "main", trackedOrigin);
  git(tmp, "init", "-q", "-b", "main", tracked);
  const trackedMain = realpathSync(tracked);
  writeFileSync(join(trackedMain, ".gitignore"), "!work-reports/\n");
  mkdirSync(join(trackedMain, "work-reports/2026-01-01-0000-abc"), { recursive: true });
  writeFileSync(join(trackedMain, "work-reports/2026-01-01-0000-abc/log.md"), "# log\n");
  git(trackedMain, "add", ".gitignore", "work-reports");
  git(trackedMain, "commit", "-q", "-m", "init");
  git(trackedMain, "remote", "add", "origin", trackedOrigin);
  git(trackedMain, "push", "-q", "origin", "main");
  const result = createIn(trackedMain, "main", "--kind", "run");
  assert.equal(result.code, 0, result.stderr);
  const d = JSON.parse(result.stdout) as { readonly status: string; readonly reason: string };
  assert.equal(d.reason, "still-not-ignored", result.stdout);
  assert.deepEqual(
    lines(git(trackedMain, "worktree", "list", "--porcelain")).filter((line) =>
      line.startsWith("worktree "),
    ),
    [`worktree ${trackedMain}`],
  );
  assert.deepEqual(readdirSync(join(trackedMain, "work-reports")), ["2026-01-01-0000-abc"]);
});

test("create --kind propose names the worktree propose-<stamp>", () => {
  const result = createIn(main, "main", "--kind", "propose");
  assert.equal(result.code, 0, result.stderr);
  const d = JSON.parse(result.stdout) as Created;
  assert.equal(d.status, "ready", result.stdout);
  assert.match(d.name, /^propose-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?$/);
  assert.equal(d.worktree, join(main, ".claude/worktrees", d.name));
});

test("create without --kind or with another kind exits 1", () => {
  for (const args of [["main"], ["main", "--kind", "wf"], ["main", "--kind"]]) {
    const result = createIn(main, ...args);
    assert.equal(result.code, 1, `${args.join(" ")}: ${result.stdout}`);
    assert.match(result.stderr, /usage: worktree\.sh/);
  }
});

test("create takes the next free suffix when .claude/worktrees/<name> exists", () => {
  const freeOrigin = join(tmp, "free.git");
  const free = join(tmp, "free");
  git(tmp, "init", "-q", "--bare", "-b", "main", freeOrigin);
  git(tmp, "init", "-q", "-b", "main", free);
  const freeMain = realpathSync(free);
  writeFileSync(join(freeMain, "README.md"), "readme\n");
  git(freeMain, "add", "README.md");
  git(freeMain, "commit", "-q", "-m", "init");
  git(freeMain, "remote", "add", "origin", freeOrigin);
  git(freeMain, "push", "-q", "origin", "main");
  const now = Date.now();
  const taken = [stampOf(new Date(now)), stampOf(new Date(now + 60_000))].map(
    (stamp) => `run-${stamp}`,
  );
  for (const name of taken) {
    mkdirSync(join(freeMain, ".claude/worktrees", name), { recursive: true });
  }
  const result = createIn(freeMain, "main", "--kind", "run");
  assert.equal(result.code, 0, result.stderr);
  const d = JSON.parse(result.stdout) as Created;
  assert.equal(d.status, "ready", result.stdout);
  assert.ok(
    taken.map((name) => `${name}-2`).includes(d.name),
    `${d.name} is none of ${taken.join(", ")} with -2`,
  );
});

test("sync on a run worktree that conflicts with origin/main prints conflict and leaves the merge in progress", () => {
  const result = createIn(main, "main", "--kind", "run");
  assert.equal(result.code, 0, result.stderr);
  const d = JSON.parse(result.stdout) as Created;
  writeFileSync(join(d.worktree, "README.md"), "mine\n");
  git(d.worktree, "commit", "-q", "-am", "mine");
  writeFileSync(join(other, "README.md"), "theirs\n");
  git(other, "commit", "-q", "-am", "theirs");
  git(other, "push", "-q", "origin", "main");
  const synced = spawnSync("bash", [script, "sync", d.name, "main"], {
    cwd: main,
    env,
    encoding: "utf8",
  });
  assert.equal(synced.status, 0, synced.stderr);
  const s = JSON.parse(synced.stdout) as {
    readonly status: string;
    readonly files: readonly string[];
    readonly base: string;
  };
  assert.equal(s.status, "conflict", synced.stdout);
  assert.deepEqual(s.files, ["README.md"]);
  assert.equal(s.base, "main");
  assert.equal(gitResult(d.worktree, "rev-parse", "-q", "--verify", "MERGE_HEAD").status, 0);
});
