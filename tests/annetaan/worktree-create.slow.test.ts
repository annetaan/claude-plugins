import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { stampOf } from "../../plugins/annetaan/scripts/pure/reports.ts";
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
  assert.equal(d.status, "ok", result.stdout);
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
  assert.equal(d.status, "ok", result.stdout);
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
  assert.equal(d.status, "ok", result.stdout);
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

type Synced = {
  readonly status: string;
  readonly sha?: string;
  readonly start?: string;
  readonly settled?: readonly string[];
  readonly files?: readonly string[];
  readonly behind?: number;
  readonly base?: string;
};

const RESOLVER = ".claude/resolve.sh";
const SETTINGS = ".claude/annetaan-settings.md";
const RAN = "resolver-ran";

const settingsWith = (resolver: string): string =>
  `---\nlevel: standard\nauto: true\n${resolver}evaluated: 2026-12-07\nreview-by: 2099-01-01\n---\n`;

const SETTLES = `#!/usr/bin/env bash
for file in "$@"; do
  printf 'settled\\n' > "$file"
  git add -- "$file"
done
`;

const repository = (name: string, command: string) => {
  const bare = join(tmp, `${name}.git`);
  git(tmp, "init", "-q", "--bare", "-b", "main", bare);
  git(tmp, "init", "-q", "-b", "main", join(tmp, name));
  const root = realpathSync(join(tmp, name));
  writeFileSync(join(root, ".gitignore"), ".claude/worktrees/\n");
  for (const file of ["a.txt", "b.txt", "c.txt"]) {
    writeFileSync(join(root, file), `${file}\n`);
  }
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, RESOLVER), command);
  writeFileSync(join(root, SETTINGS), settingsWith(`merge-resolver: bash ${RESOLVER}\n`));
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  git(root, "remote", "add", "origin", bare);
  git(root, "push", "-q", "origin", "main");
  const theirs = join(tmp, `${name}-theirs`);
  git(tmp, "clone", "-q", bare, theirs);
  const created = createIn(root, "main", "--kind", "run");
  assert.equal(created.code, 0, created.stderr);
  const run = JSON.parse(created.stdout) as Created;
  writeFileSync(join(run.worktree, "a.txt"), "mine\n");
  git(run.worktree, "commit", "-q", "-am", "mine");
  writeFileSync(join(theirs, "a.txt"), "theirs\n");
  writeFileSync(join(theirs, "b.txt"), "b.txt from theirs\n");
  git(theirs, "commit", "-q", "-am", "theirs");
  git(theirs, "push", "-q", "origin", "main");
  return {
    root,
    bare,
    run,
    start: git(run.worktree, "rev-parse", "HEAD").trim(),
    pushed: git(theirs, "rev-parse", "HEAD").trim(),
  };
};

const syncOf = (root: string, name: string): Synced => {
  const synced = spawnSync("bash", [script, "sync", name, "main"], {
    cwd: root,
    env,
    encoding: "utf8",
  });
  assert.equal(synced.status, 0, synced.stderr);
  return JSON.parse(synced.stdout) as Synced;
};

const mergeState = (wt: string) => ({
  unmerged: git(wt, "diff", "--name-only", "--diff-filter=U"),
  status: git(wt, "status", "--porcelain"),
  merging: gitResult(wt, "rev-parse", "-q", "--verify", "MERGE_HEAD").status,
  files: Object.fromEntries(
    ["a.txt", "b.txt", "c.txt", RESOLVER, SETTINGS].map((file) => [
      file,
      readFileSync(join(wt, file), "utf8"),
    ]),
  ),
});

const plainMerge = (root: string, start: string) => {
  const plain = join(tmp, `${basename(root)}-plain`);
  git(root, "worktree", "add", "-q", "--detach", plain, start);
  assert.notEqual(gitResult(plain, "merge", "--no-ff", "origin/main").status, 0);
  return mergeState(plain);
};

test("sync prints merged when the merge-resolver of the settings file settles every conflict", () => {
  const { root, bare, run, start, pushed } = repository("settles", SETTLES);
  const s = syncOf(root, run.name);
  assert.deepEqual(
    [s.status, s.start, s.settled, s.behind, s.base],
    ["merged", start, ["a.txt"], 1, "main"],
    JSON.stringify(s),
  );
  assert.equal(s.sha, git(run.worktree, "rev-parse", "HEAD").trim());
  assert.deepEqual(lines(git(run.worktree, "rev-list", "--parents", "-n", "1", "HEAD")), [
    `${s.sha} ${start} ${pushed}`,
  ]);
  assert.equal(
    gitResult(run.worktree, "merge-base", "--is-ancestor", "origin/main", "HEAD").status,
    0,
  );
  assert.notEqual(gitResult(run.worktree, "rev-parse", "-q", "--verify", "MERGE_HEAD").status, 0);
  assert.equal(git(run.worktree, "status", "--porcelain"), "");
  assert.equal(
    git(run.worktree, "log", "-1", "--format=%B"),
    "Merge remote-tracking branch 'origin/main' into HEAD\n\n",
  );
  assert.equal(readFileSync(join(run.worktree, "a.txt"), "utf8"), "settled\n");
  assert.equal(readFileSync(join(run.worktree, "b.txt"), "utf8"), "b.txt from theirs\n");
  assert.equal(
    git(bare, "for-each-ref", "--format=%(refname) %(objectname)"),
    `refs/heads/main ${pushed}\n`,
  );
});

test("sync prints conflict and leaves the plain merge when the merge-resolver fails", () => {
  const { root, run, start } = repository(
    "fails",
    `#!/usr/bin/env bash
for file in "$@"; do
  printf 'half\\n' > "$file"
  git add -- "$file"
done
printf 'staged\\n' > c.txt
git add c.txt
exit 1
`,
  );
  const s = syncOf(root, run.name);
  assert.deepEqual([s.status, s.start, s.files], ["conflict", start, ["a.txt"]], JSON.stringify(s));
  const state = mergeState(run.worktree);
  assert.equal(state.merging, 0);
  assert.deepEqual(state, plainMerge(root, start));
});

test("sync prints conflict when the commit hook refuses the settled merge", () => {
  const { root, run, start } = repository("hook", SETTLES);
  writeFileSync(join(root, ".git/hooks/pre-commit"), "#!/usr/bin/env bash\nexit 1\n", {
    mode: 0o755,
  });
  const s = syncOf(root, run.name);
  assert.deepEqual([s.status, s.start, s.files], ["conflict", start, ["a.txt"]], JSON.stringify(s));
  assert.equal(git(run.worktree, "rev-parse", "HEAD").trim(), start);
  const state = mergeState(run.worktree);
  assert.equal(state.merging, 0);
  assert.deepEqual(state, plainMerge(root, start));
});

test("sync prints conflict and leaves the plain merge when the merge-resolver leaves unstaged edits", () => {
  const { root, run, start } = repository(
    "unstaged",
    `#!/usr/bin/env bash
printf 'unstaged\\n' > b.txt
printf 'unstaged\\n' > c.txt
printf 'new\\n' > d.txt
exit 1
`,
  );
  const s = syncOf(root, run.name);
  assert.deepEqual([s.status, s.start, s.files], ["conflict", start, ["a.txt"]], JSON.stringify(s));
  const state = mergeState(run.worktree);
  assert.equal(state.merging, 0);
  assert.deepEqual(state, plainMerge(root, start));
  assert.deepEqual(lines(state.status), ["UU a.txt", "M  b.txt"]);
});

test("sync with no merge-resolver leaves an untracked file the status check did not list", () => {
  const { root, run } = repository("plain", `${SETTLES}touch ${RAN}\n`);
  writeFileSync(join(run.worktree, SETTINGS), settingsWith(""));
  git(run.worktree, "commit", "-q", "-am", "no merge-resolver");
  git(root, "config", "status.showUntrackedFiles", "no");
  writeFileSync(join(run.worktree, "notes.txt"), "my notes\n");
  const s = syncOf(root, run.name);
  assert.deepEqual([s.status, s.files], ["conflict", ["a.txt"]], JSON.stringify(s));
  assert.equal(readFileSync(join(run.worktree, "notes.txt"), "utf8"), "my notes\n");
  assert.equal(existsSync(join(run.worktree, RAN)), false);
});

test("sync prints conflict and never runs the merge-resolver when the settings file itself conflicts", () => {
  const { run, root } = repository("settings", `${SETTLES}touch ${RAN}\n`);
  writeFileSync(
    join(run.worktree, SETTINGS),
    settingsWith(`merge-resolver: bash ${RESOLVER} mine\n`),
  );
  git(run.worktree, "commit", "-q", "-am", "mine");
  const start = git(run.worktree, "rev-parse", "HEAD").trim();
  const theirs = join(tmp, "settings-theirs");
  git(theirs, "pull", "-q", "--ff-only");
  writeFileSync(join(theirs, SETTINGS), settingsWith(`merge-resolver: bash ${RESOLVER} theirs\n`));
  git(theirs, "commit", "-q", "-am", "theirs");
  git(theirs, "push", "-q", "origin", "main");
  const s = syncOf(root, run.name);
  assert.deepEqual(
    [s.status, s.start, s.files],
    ["conflict", start, [SETTINGS, "a.txt"]],
    JSON.stringify(s),
  );
  assert.equal(existsSync(join(run.worktree, RAN)), false);
});

const flowSh = join(import.meta.dirname, "../../plugins/annetaan/skills/workflow/scripts/flow.sh");

const flowIn = (root: string, ...args: readonly string[]) => {
  const result = spawnSync("bash", [flowSh, ...args], { cwd: root, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const filesUnder = (dir: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((path) => statSync(join(dir, path)).isFile())
      .toSorted()
      .map((path) => [path, readFileSync(join(dir, path), "utf8")]),
  );

const mergeFiles = (mark: string): Readonly<Record<string, string>> => ({
  "drafts/merge-round-1-judgement.md": `# Judgement ${mark}\n`,
  "drafts/merge-round-1.md": `# Draft ${mark}\n`,
  "merge.md": `# Merge ${mark}\n`,
  "review/merge-evidence.md": `# Evidence ${mark}\n`,
  "review/merge-round-1-a.md": `# Seat ${mark}\n`,
  "review/merge-round-1.md": `# Round ${mark}\n\n## Earlier findings\n\nNone.\n\n## New findings\n\nNone.\n\n## Verdict\n\napprove\n`,
});

const putIn = (dir: string, files: Readonly<Record<string, string>>): void => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};

const TASK_FILES = {
  "design.md": "# Design\n\n## Approaches\n\nNo fork: easy to take back.\n",
  "plan.md": "## Tasks\n\n### 1. Mine\n\nReason: whole\n",
  "detail/task-1.md": "# Task 1\n",
  "review/task-1-round-1.md": mergeFiles("of task 1")["review/merge-round-1.md"] ?? "",
  "drafts/task-1-round-1.md": "# Draft of task 1\n",
};

const conflictingRun = (name: string) => {
  const made = repository(name, "#!/usr/bin/env bash\nexit 1\n");
  const { root, run } = made;
  const wt = run.worktree;
  git(wt, "switch", "-q", "-c", `feat-${name}`);
  const issue = "--entry issue --issue 5 --mode normal --decisions issue";
  const flags = `${issue} --base main --level high --source default`.split(" ");
  const workdir: string = flowIn(root, "begin", wt, ...flags).workdir;
  flowIn(root, "design-session", wt, "claude");
  putIn(workdir, TASK_FILES);
  const theirs = join(tmp, `${name}-theirs`);
  return {
    root,
    wt,
    workdir,
    sync: () => syncOf(root, run.name),
    commitMine: (text: string): void => {
      writeFileSync(join(wt, "a.txt"), `${text}\n`);
      git(wt, "commit", "-q", "-am", text);
    },
    pushTheirs: (file: string, text: string): void => {
      writeFileSync(join(theirs, file), `${text}\n`);
      git(theirs, "commit", "-q", "-am", text);
      git(theirs, "push", "-q", "origin", "main");
    },
  };
};

const mergeStep = (root: string, wt: string): readonly unknown[] => {
  const { next, scope, round, verdict } = flowIn(root, "status", wt);
  return [next, scope, round, verdict];
};

test("sync sets the files of a finished merge aside before it starts the next one", () => {
  const { root, wt, workdir, sync, commitMine, pushTheirs } = conflictingRun("aside");
  assert.equal(sync().status, "conflict");
  assert.deepEqual(mergeStep(root, wt), ["merge-task", "merge", 1, null]);
  assert.ok(!existsSync(join(workdir, "merges")), "the first merge set something aside");
  putIn(workdir, mergeFiles("one"));
  assert.deepEqual(mergeStep(root, wt), ["commit", "merge", 2, "approve"]);
  commitMine("the first merge");

  pushTheirs("a.txt", "theirs again");
  assert.equal(sync().status, "conflict");
  assert.deepEqual(mergeStep(root, wt), ["merge-task", "merge", 1, null]);
  assert.deepEqual(filesUnder(join(workdir, "merges/1")), mergeFiles("one"));
  for (const [path, text] of Object.entries(TASK_FILES)) {
    assert.equal(readFileSync(join(workdir, path), "utf8"), text, path);
  }
  putIn(workdir, { "merge.md": "# Merge two\n" });
  assert.deepEqual(mergeStep(root, wt), ["implement", "merge", 1, null]);
  putIn(workdir, mergeFiles("two"));
  commitMine("the second merge");

  pushTheirs("a.txt", "theirs a third time");
  assert.equal(sync().status, "conflict");
  assert.deepEqual(mergeStep(root, wt), ["merge-task", "merge", 1, null]);
  assert.deepEqual(filesUnder(join(workdir, "merges/1")), mergeFiles("one"));
  assert.deepEqual(filesUnder(join(workdir, "merges/2")), mergeFiles("two"));
});

test("sync moves no file of the work directory unless it starts a merge in a worktree that holds a run", () => {
  const { wt, workdir, sync, commitMine, pushTheirs } = conflictingRun("kept");
  putIn(workdir, mergeFiles("one"));
  const before = filesUnder(workdir);
  const keeps = (status: string, reason?: string): void => {
    const s: Synced & { readonly reason?: string } = sync();
    assert.deepEqual([s.status, s.reason], [status, reason], JSON.stringify(s));
    assert.deepEqual(filesUnder(workdir), before, reason ?? status);
  };
  writeFileSync(join(wt, "c.txt"), "not committed\n");
  keeps("stop", "dirty");
  git(wt, "checkout", "-q", "c.txt");
  git(wt, "fetch", "-q", "origin", "main");
  assert.notEqual(gitResult(wt, "merge", "-q", "origin/main").status, 0);
  keeps("stop", "unfinished");
  commitMine("the merge");
  keeps("current");
  pushTheirs("c.txt", "theirs elsewhere");
  keeps("clean");

  const runJson = join(workdir, "run.json");
  rmSync(runJson);
  pushTheirs("a.txt", "theirs again");
  assert.equal(sync().status, "conflict");
  const { "run.json": _gone, ...rest } = before;
  assert.deepEqual(filesUnder(workdir), rest);
});
