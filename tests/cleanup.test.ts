import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

const scripts = join(import.meta.dirname, "../plugins/annetaan/scripts");
const worktreeSh = join(scripts, "worktree.sh");
const cleanupSh = join(scripts, "cleanup.sh");

const tmp = mkdtempSync(join(tmpdir(), "cleanup-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const prs = join(tmp, "prs");
const ghLog = join(tmp, "gh.log");
mkdirSync(home);
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
echo "$*" >> "${ghLog}"
if [ "$1 $2" = "pr list" ]; then
  head=""
  while [ $# -gt 0 ]; do
    if [ "$1" = "--head" ]; then head="$2"; fi
    shift
  done
  file="${prs}/\${head//\\//_}.json"
  if [ -f "$file" ]; then cat "$file"; else echo '[]'; fi
  exit 0
fi
echo "fake gh: unexpected call: $*" >&2
exit 1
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

const gitResult = (cwd: string, ...args: readonly string[]) =>
  spawnSync("git", args, { cwd, env, encoding: "utf8" });

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = gitResult(cwd, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

type Pr = { readonly number: number; readonly title: string; readonly url: string };

type Out = Readonly<Record<string, unknown>> & {
  readonly status: string;
  readonly reason?: string;
  readonly loses: readonly string[];
  readonly errors: readonly unknown[];
  readonly worktrees: readonly {
    readonly action?: string;
    readonly path?: string;
    readonly state?: string;
    readonly changes?: readonly string[];
    readonly changeCount?: number;
    readonly settled?: readonly string[];
    readonly commits?: readonly string[];
  }[];
  readonly branches: readonly Readonly<Record<string, unknown>>[];
  readonly update: { readonly action: string; readonly settles?: readonly string[] };
  readonly targets: readonly {
    readonly kind: string;
    readonly name: string;
    readonly worktrees: readonly string[];
    readonly branch: string | null;
    readonly pr: Pr | null;
    readonly state: string;
  }[];
};

const printed = (cwd: string, ...args: readonly string[]): Out => {
  const result = spawnSync("bash", [cleanupSh, ...args], { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Out;
};

type Clone = { readonly main: string; readonly other: string };

const setup = (dir: string): Clone => {
  rmSync(prs, { recursive: true, force: true });
  mkdirSync(prs);
  const root = join(tmp, dir);
  mkdirSync(root);
  git(root, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(root, "init", "-q", "-b", "main", "work");
  const main = realpathSync(join(root, "work"));
  writeFileSync(join(main, "README.md"), "readme\n");
  git(main, "add", "README.md");
  git(main, "commit", "-q", "-m", "init");
  git(main, "remote", "add", "origin", join(root, "origin.git"));
  git(main, "push", "-q", "origin", "main");
  git(root, "clone", "-q", join(root, "origin.git"), "other");
  return { main, other: join(root, "other") };
};

type Created = { readonly name: string; readonly worktree: string };

const create = (main: string, kind: "run" | "propose"): Created => {
  const result = spawnSync("bash", [worktreeSh, "create", "main", "--kind", kind], {
    cwd: main,
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const d = JSON.parse(result.stdout) as Created & { readonly status: string };
  assert.equal(d.status, "ready", result.stdout);
  return d;
};

const commitOn = (wt: string, branch: string | null, file: string): string => {
  if (branch !== null) {
    git(wt, "switch", "-q", "-c", branch);
  }
  writeFileSync(join(wt, file), `${file}\n`);
  git(wt, "add", file);
  git(wt, "commit", "-q", "-m", file);
  return git(wt, "rev-parse", "HEAD").trim();
};

const pullRequest = (branch: string, number: number, state: string, head: string): void => {
  writeFileSync(
    join(prs, `${branch.replaceAll("/", "_")}.json`),
    JSON.stringify([
      {
        number,
        state,
        url: `https://github.com/test/repo/pull/${number}`,
        title: `PR ${number}`,
        baseRefName: "main",
        headRefOid: head,
      },
    ]),
  );
};

test("run removes a fresh run worktree with nothing to lose", () => {
  const { main } = setup("fresh");
  const wt = create(main, "run");
  const out = printed(main, "run", wt.name);
  assert.equal(out.status, "done", JSON.stringify(out));
  assert.equal(out.worktrees[0]?.action, "removed");
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.branches, []);
  assert.equal(existsSync(wt.worktree), false);
});

test("run after a merged pull request deletes the branch and fast-forwards the base", () => {
  const { main, other } = setup("merged");
  const wt = create(main, "run");
  const tip = commitOn(wt.worktree, "feat/m", "m.txt");
  git(wt.worktree, "push", "-q", "origin", "feat/m");
  git(other, "fetch", "-q", "origin");
  git(other, "merge", "-q", "--no-ff", "-m", "Merge feat/m", "origin/feat/m");
  git(other, "push", "-q", "origin", "main");
  pullRequest("feat/m", 1, "MERGED", tip);
  const out = printed(main, "run", wt.name);
  assert.equal(out.status, "done", JSON.stringify(out));
  assert.deepEqual(out.branches, [
    { name: "feat/m", local: "deleted", why: null, remote: "deleted" },
  ]);
  assert.equal(out.update.action, "updated");
  assert.deepEqual(out.errors, []);
  assert.equal(
    git(main, "rev-parse", "refs/heads/main").trim(),
    git(main, "rev-parse", "refs/remotes/origin/main").trim(),
  );
  assert.equal(git(main, "ls-remote", "origin", "refs/heads/feat/m"), "");
  assert.notEqual(gitResult(main, "rev-parse", "--verify", "-q", "refs/heads/feat/m").status, 0);
});

test("run after a merged pull request keeps a branch on origin whose local tip the pull request lacks", () => {
  const { main, other } = setup("merged-late");
  const wt = create(main, "run");
  const tip = commitOn(wt.worktree, "feat/m", "m.txt");
  git(wt.worktree, "push", "-q", "origin", "feat/m");
  git(other, "fetch", "-q", "origin");
  git(other, "merge", "-q", "--no-ff", "-m", "Merge feat/m", "origin/feat/m");
  git(other, "push", "-q", "origin", "main");
  pullRequest("feat/m", 1, "MERGED", tip);
  const late = commitOn(wt.worktree, null, "late.txt");
  git(wt.worktree, "push", "-q", "origin", "feat/m");
  const checked = printed(main, "check", wt.name);
  assert.deepEqual(checked.branches, [
    { name: "feat/m", local: "keep", why: "unpushed", remote: "present" },
  ]);
  const out = printed(main, "run", wt.name);
  assert.equal(out.status, "done", JSON.stringify(out));
  assert.deepEqual(out.branches, [
    { name: "feat/m", local: "kept", why: "unpushed", remote: "kept" },
  ]);
  assert.deepEqual(out.errors, []);
  assert.equal(
    git(main, "ls-remote", "origin", "refs/heads/feat/m"),
    `${late}\trefs/heads/feat/m\n`,
  );
  assert.equal(
    gitResult(main, "rev-parse", "--verify", "-q", "refs/remotes/origin/feat/m").status,
    0,
  );
  assert.equal(out.update.action, "updated");
  assert.equal(git(main, "log", "--format=%s", "origin/main..feat/m"), "late.txt\n");
  assert.deepEqual(printed(main, "list").targets, []);
});

const mergedProposal = (
  dir: string,
  file: string,
  ...more: readonly string[]
): { readonly main: string; readonly name: string } => {
  const { main, other } = setup(dir);
  const wt = create(main, "propose");
  const first = commitOn(wt.worktree, "p/1", file);
  const tip = more.reduce((_, next) => {
    mkdirSync(dirname(join(wt.worktree, next)), { recursive: true });
    return commitOn(wt.worktree, null, next);
  }, first);
  git(wt.worktree, "push", "-q", "origin", "p/1");
  git(other, "fetch", "-q", "origin");
  git(other, "merge", "-q", "--no-ff", "-m", "Merge p/1", "origin/p/1");
  git(other, "push", "-q", "origin", "main");
  pullRequest("p/1", 1, "MERGED", tip);
  return { main, name: wt.name };
};

const settlesAndCleans = (dir: string, file: string): void => {
  const { main, name } = mergedProposal(dir, file);
  writeFileSync(join(main, file), `${file}\n`);
  assert.deepEqual(printed(main, "check", name).update.settles, [file]);
  const out = printed(main, "run", name);
  assert.equal(out.update.action, "updated", JSON.stringify(out));
  assert.deepEqual(out.errors, []);
  assert.equal(git(main, "status", "--porcelain"), "");
  assert.equal(readFileSync(join(main, file), "utf8"), `${file}\n`);
  assert.equal(
    git(main, "rev-parse", "refs/heads/main").trim(),
    git(main, "rev-parse", "refs/remotes/origin/main").trim(),
  );
};

test("run fast-forwards a checked-out base whose uncommitted file already holds the merged content, and leaves it clean", () => {
  settlesAndCleans("settles-tracked", "README.md");
});

test("an untracked file with the merged content does not stop the fast-forward", () => {
  settlesAndCleans("settles-untracked", "x.txt");
});

test("run stages nothing and reports not-updated when a changed file holds other content", () => {
  const { main, name } = mergedProposal("settles-other", "x.txt");
  const before = git(main, "rev-parse", "refs/heads/main").trim();
  writeFileSync(join(main, "x.txt"), "other\n");
  assert.deepEqual(printed(main, "check", name).update.settles, []);
  const out = printed(main, "run", name);
  assert.equal(out.update.action, "not-updated", JSON.stringify(out));
  assert.deepEqual(
    out.errors.map((e) => (e as { readonly step: string }).step),
    ["update"],
  );
  assert.equal(git(main, "rev-parse", "refs/heads/main").trim(), before);
  assert.equal(git(main, "diff", "--cached", "--name-only"), "");
  assert.equal(readFileSync(join(main, "x.txt"), "utf8"), "other\n");
});

test("a fast-forward git refuses for a path outside the changed files leaves the settled files unstaged", () => {
  const { main, name } = mergedProposal("settles-refused", "README.md", "x.txt", "d/f");
  writeFileSync(join(main, "README.md"), "README.md\n");
  writeFileSync(join(main, "x.txt"), "x.txt\n");
  writeFileSync(join(main, "d"), "notes\n");
  const before = git(main, "rev-parse", "refs/heads/main").trim();
  assert.deepEqual(printed(main, "check", name).update.settles, ["README.md", "x.txt"]);
  const out = printed(main, "run", name);
  assert.equal(out.update.action, "not-updated", JSON.stringify(out));
  assert.equal(git(main, "rev-parse", "refs/heads/main").trim(), before);
  assert.equal(git(main, "diff", "--cached", "--name-only"), "");
  assert.equal(git(main, "status", "--porcelain"), " M README.md\n?? d\n?? x.txt\n");
});

test("a file staged with other content is not settled even when its working copy holds the merged content", () => {
  const { main, name } = mergedProposal("settles-staged", "README.md");
  writeFileSync(join(main, "README.md"), "staged\n");
  git(main, "add", "README.md");
  writeFileSync(join(main, "README.md"), "README.md\n");
  assert.deepEqual(printed(main, "check", name).update.settles, []);
  const out = printed(main, "run", name);
  assert.equal(out.update.action, "not-updated", JSON.stringify(out));
  assert.equal(git(main, "show", ":README.md"), "staged\n");
});

test("a closed pull request's branch is a loss", () => {
  const { main } = setup("closed");
  const wt = create(main, "run");
  const tip = commitOn(wt.worktree, "feat/c", "c.txt");
  git(wt.worktree, "push", "-q", "origin", "feat/c");
  pullRequest("feat/c", 2, "CLOSED", tip);
  const checked = printed(main, "check", wt.name);
  assert.equal(checked.status, "ok", JSON.stringify(checked));
  assert.deepEqual(checked.loses, ["commits"]);
  const out = printed(main, "run", wt.name);
  assert.equal(out.status, "stop");
  assert.equal(out.reason, "discard");
  assert.ok(existsSync(wt.worktree));
  assert.equal(git(main, "rev-parse", "refs/heads/feat/c").trim(), tip);
});

test("a detached HEAD on no origin ref is a loss until it is pushed", () => {
  const { main } = setup("detached");
  const wt = create(main, "run");
  commitOn(wt.worktree, null, "d.txt");
  const checked = printed(main, "check", wt.name);
  assert.deepEqual(checked.loses, ["commits"]);
  const short = git(wt.worktree, "rev-parse", "--short", "HEAD").trim();
  assert.deepEqual(checked.worktrees[0]?.commits, [`${short} d.txt`]);
  git(wt.worktree, "push", "-q", "origin", "HEAD:refs/heads/feat/deep/x");
  const pushed = printed(main, "check", wt.name);
  assert.deepEqual(pushed.loses, []);
  assert.deepEqual(pushed.worktrees[0]?.commits, []);
});

const LINES = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);

const text = (edits: Readonly<Record<number, string>> = {}): string =>
  LINES.map((line, i) => `${edits[i + 1] ?? line}\n`).join("");

const pushToMain = (other: string, files: Readonly<Record<string, string>>): void => {
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(join(other, file), content);
  }
  git(other, "add", "--", ...Object.keys(files));
  git(other, "commit", "-q", "-m", "on main");
  git(other, "push", "-q", "origin", "main");
};

const runWithPull = (
  dir: string,
  state: "MERGED" | "CLOSED" | null,
  seed: (other: string) => void = () => undefined,
): Clone & { readonly wt: Created } => {
  const { main, other } = setup(dir);
  seed(other);
  pushToMain(other, { "list.txt": text(), "notes.txt": text() });
  const wt = create(main, "run");
  const tip = commitOn(wt.worktree, "feat/u", "u.txt");
  git(wt.worktree, "push", "-q", "origin", "feat/u");
  if (state === "MERGED") {
    git(other, "fetch", "-q", "origin");
    git(other, "merge", "-q", "--no-ff", "-m", "Merge feat/u", "origin/feat/u");
    git(other, "push", "-q", "origin", "main");
  }
  if (state !== null) {
    pullRequest("feat/u", 6, state, tip);
  }
  return { main, other, wt };
};

test("a merged run settles a change the base holds beside another changed line, and run removes its worktree", () => {
  const { main, other, wt } = runWithPull("settled-other-line", "MERGED");
  pushToMain(other, { "list.txt": text({ 3: "x", 10: "y" }) });
  writeFileSync(join(wt.worktree, "list.txt"), text({ 3: "x" }));
  const checked = printed(main, "check", wt.name);
  assert.deepEqual(checked.loses, []);
  assert.equal(checked.worktrees[0]?.state, "settled");
  assert.deepEqual(checked.worktrees[0].settled, ["list.txt"]);
  const out = printed(main, "run", wt.name);
  assert.equal(out.status, "done", JSON.stringify(out));
  assert.deepEqual(out.errors, []);
  assert.equal(existsSync(wt.worktree), false);
});

test("a worktree with a held and a lost file names each on its own list, and run removes neither", () => {
  const { main, other, wt } = runWithPull("settled-mixed", "MERGED");
  pushToMain(other, { "list.txt": text({ 3: "x" }) });
  writeFileSync(join(wt.worktree, "list.txt"), text({ 3: "x" }));
  writeFileSync(join(wt.worktree, "notes.txt"), text({ 5: "mine" }));
  const checked = printed(main, "check", wt.name);
  assert.deepEqual(checked.loses, ["uncommitted"]);
  assert.equal(checked.worktrees[0]?.state, "dirty");
  assert.deepEqual(checked.worktrees[0].settled, ["list.txt"]);
  assert.deepEqual(checked.worktrees[0].changes, [" M notes.txt"]);
  assert.equal(checked.worktrees[0].changeCount, 1);
  const out = printed(main, "run", wt.name);
  assert.equal(out.status, "stop");
  assert.equal(out.reason, "discard");
  assert.equal(readFileSync(join(wt.worktree, "list.txt"), "utf8"), text({ 3: "x" }));
  assert.equal(readFileSync(join(wt.worktree, "notes.txt"), "utf8"), text({ 5: "mine" }));
});

const addSubmodule = (other: string): void => {
  const source = join(dirname(other), "subsrc");
  git(dirname(other), "init", "-q", "subsrc");
  git(source, "commit", "-q", "--allow-empty", "-m", "one");
  git(other, "-c", "protocol.file.allow=always", "submodule", "-q", "add", source, "sub");
};

const writesAfterCheck = (main: string, late: string): void => {
  const fetched = join(dirname(main), "fetched");
  const uploadPack = join(dirname(main), "upload-pack");
  writeFileSync(
    uploadPack,
    `#!/usr/bin/env bash
if [ -e '${fetched}' ]; then echo late > '${late}'; fi
touch '${fetched}'
exec git-upload-pack "$@"
`,
    { mode: 0o755 },
  );
  git(main, "config", "remote.origin.uploadpack", uploadPack);
};

for (const { state, submodule } of [
  { state: "settled", submodule: false },
  { state: "settled", submodule: true },
  { state: "clean", submodule: true },
]) {
  const what = `${state} worktree${submodule ? " with a submodule" : ""}`;
  test(`a change that appears after a ${what} was judged keeps the worktree`, () => {
    const { main, other, wt } = runWithPull(
      `late-${state}-${submodule ? "sub" : "plain"}`,
      "MERGED",
      submodule ? addSubmodule : undefined,
    );
    if (state === "settled") {
      pushToMain(other, { "list.txt": text({ 3: "x" }) });
      writeFileSync(join(wt.worktree, "list.txt"), text({ 3: "x" }));
    }
    assert.equal(printed(main, "check", wt.name).worktrees[0]?.state, state);
    const late = join(wt.worktree, "late.txt");
    writesAfterCheck(main, late);
    const out = printed(main, "run", wt.name);
    assert.equal(out.status, "done", JSON.stringify(out));
    assert.deepEqual(out.worktrees, []);
    assert.ok(out.errors.some((e) => (e as { readonly step: string }).step === "worktree"));
    assert.equal(readFileSync(late, "utf8"), "late\n");
  });
}

test("commits holds one line per commit whatever the git configuration prints beside it", () => {
  const { main } = setup("signed");
  const wt = create(main, "run");
  const key = join(dirname(main), "key");
  const made = spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key], {
    encoding: "utf8",
  });
  assert.equal(made.status, 0, made.stderr);
  const signers = join(dirname(main), "signers");
  writeFileSync(signers, `t@example.com ${readFileSync(`${key}.pub`, "utf8")}`);
  for (const [name, value] of [
    ["gpg.format", "ssh"],
    ["user.signingKey", `${key}.pub`],
    ["gpg.ssh.allowedSignersFile", signers],
    ["log.showSignature", "true"],
    ["i18n.logOutputEncoding", "ISO-8859-1"],
  ] as const) {
    git(main, "config", name, value);
  }
  const subject = "caf\u00e9 a\u2028b";
  git(wt.worktree, "commit", "-q", "-S", "--allow-empty", "-m", subject);
  const short = git(wt.worktree, "rev-parse", "--short", "HEAD").trim();
  assert.deepEqual(printed(main, "check", wt.name).worktrees[0]?.commits, [`${short} ${subject}`]);
});

test("a change the base took and dropped again is a loss", () => {
  const { main, other, wt } = runWithPull("dropped", "MERGED");
  pushToMain(other, { "list.txt": text({ 3: "x" }) });
  pushToMain(other, { "list.txt": text() });
  writeFileSync(join(wt.worktree, "list.txt"), text({ 3: "x" }));
  assert.deepEqual(printed(main, "check", wt.name).loses, ["uncommitted"]);
});

for (const state of ["CLOSED", null] as const) {
  test(`a change the base holds is a loss for a run with ${state === null ? "no" : "a closed"} pull request`, () => {
    const { main, other, wt } = runWithPull(`unmerged-${state ?? "none"}`, state);
    pushToMain(other, { "list.txt": text({ 3: "x" }) });
    git(main, "fetch", "-q", "origin");
    writeFileSync(join(wt.worktree, "list.txt"), text({ 3: "x" }));
    const checked = printed(main, "check", wt.name);
    assert.ok(checked.loses.includes("uncommitted"), JSON.stringify(checked));
    assert.equal(checked["target"], null);
    assert.equal(checked.worktrees[0]?.state, "dirty");
    assert.deepEqual(checked.worktrees[0].settled, []);
  });
}

test("an open pull request stops check and run", () => {
  const { main } = setup("open");
  const wt = create(main, "run");
  const tip = commitOn(wt.worktree, "feat/o", "o.txt");
  pullRequest("feat/o", 3, "OPEN", tip);
  for (const sub of ["check", "run"]) {
    const out = printed(main, sub, wt.name);
    assert.equal(out.status, "stop", JSON.stringify(out));
    assert.equal(out.reason, "open");
  }
  assert.ok(existsSync(wt.worktree));
});

test("list gives run and propose targets with their pull requests", () => {
  const { main } = setup("list");
  const run = create(main, "run");
  pullRequest("feat/l", 4, "MERGED", commitOn(run.worktree, "feat/l", "l.txt"));
  const proposal = create(main, "propose");
  const settings = `settings/${proposal.name.slice("propose-".length)}`;
  pullRequest(settings, 5, "OPEN", commitOn(proposal.worktree, settings, "level.md"));
  const fresh = create(main, "run");
  const out = printed(main, "list");
  assert.equal(out.status, "ok", JSON.stringify(out));
  const byName = new Map(out.targets.map((t) => [t.name, t]));
  assert.equal(out.targets.length, 3);
  assert.deepEqual(byName.get(run.name), {
    kind: "run",
    name: run.name,
    worktrees: [run.name],
    branch: "feat/l",
    pr: { number: 4, title: "PR 4", url: "https://github.com/test/repo/pull/4" },
    state: "merged",
  });
  const listedProposal = byName.get(proposal.name);
  assert.equal(listedProposal?.kind, "propose");
  assert.equal(listedProposal.branch, settings);
  assert.equal(listedProposal.state, "open");
  assert.equal(listedProposal.pr?.number, 5);
  assert.deepEqual(byName.get(fresh.name), {
    kind: "run",
    name: fresh.name,
    worktrees: [fresh.name],
    branch: null,
    pr: null,
    state: "no-pr",
  });
});

test("check stops with unknown on a name that is no run or propose worktree", () => {
  const { main } = setup("unknown");
  for (const name of ["task-1", "review-run-x-a"]) {
    git(main, "worktree", "add", "-q", "--detach", `.claude/worktrees/${name}`, "HEAD");
  }
  for (const name of ["task-1", "review-run-x-a", "run-nope"]) {
    const out = printed(main, "check", name);
    assert.equal(out.status, "stop", `${name}: ${JSON.stringify(out)}`);
    assert.equal(out.reason, "unknown", name);
  }
});

test("an issue number is no target of check, and close is no subcommand", () => {
  const { main } = setup("usage");
  writeFileSync(ghLog, "");
  for (const args of [
    ["check", "#1"],
    ["run", "#1"],
    ["close", "1"],
    ["close", "1", "--comment", "c.md"],
  ]) {
    const result = spawnSync("bash", [cleanupSh, ...args], { cwd: main, env, encoding: "utf8" });
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
    assert.match(result.stderr, /^usage: cleanup\.sh list /u, args.join(" "));
  }
  assert.doesNotMatch(readFileSync(ghLog, "utf8"), /^issue /mu);
});
