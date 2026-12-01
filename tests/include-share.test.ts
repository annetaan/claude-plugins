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

const skills = join(import.meta.dirname, "../plugins/annetaan/skills");
const includeSh = join(skills, "workflow/scripts/include.sh");
const worktreeSh = join(skills, "workflow/scripts/worktree.sh");
const cleanupSh = join(skills, "cleanup/scripts/cleanup.sh");

const tmp = mkdtempSync(join(tmpdir(), "include-share-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const answers = join(tmp, "gh");
const ghLog = join(answers, "log");
mkdirSync(home);
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
echo "$*" >> "${ghLog}"
sub="$1 $2"
head=""
state=""
body=""
while [ $# -gt 0 ]; do
  case "$1" in
    --head) head="$2" ;;
    --state) state="$2" ;;
    --body-file) body="$2" ;;
  esac
  shift
done
case "$sub" in
  "pr list")
    if [ -n "$head" ]; then file="${answers}/head-\${head//\\//_}.json"; else file="${answers}/$state.json"; fi
    if [ -f "$file" ]; then cat "$file"; else echo '[]'; fi
    exit 0 ;;
  "pr create")
    cp "$body" "${answers}/create-body"
    echo "Creating pull request"
    cat "${answers}/create-url"
    exit 0 ;;
  "pr edit")
    cp "$body" "${answers}/edit-body"
    exit 0 ;;
esac
echo "fake gh: unexpected call: $sub" >&2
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

const gitCode = (cwd: string, ...args: readonly string[]): number | null =>
  spawnSync("git", args, { cwd, env, encoding: "utf8" }).status;

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

type Out = Readonly<Record<string, unknown>> & {
  readonly status: string;
  readonly state?: string;
  readonly reason?: string;
  readonly branch?: string;
  readonly number?: number;
  readonly url?: string;
  readonly name?: string;
  readonly worktree?: string;
  readonly added?: readonly string[];
  readonly removed?: readonly string[];
  readonly pr?: { readonly number: number; readonly url: string } | null;
  readonly update?: { readonly action: string };
  readonly errors?: readonly unknown[];
};

const printed = (script: string, cwd: string, ...args: readonly string[]): Out => {
  const result = spawnSync("bash", [script, ...args], { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Out;
};

const SUBJECT = "Share .worktreeinclude";

const share = (main: string): Out =>
  printed(includeSh, main, "share", "main", "--subject", SUBJECT);

const pullUrl = (n: number): string => `https://github.com/test/repo/pull/${n}`;

const ghCalls = (): readonly string[] =>
  readFileSync(ghLog, "utf8")
    .split("\n")
    .filter((l) => l !== "");

type Clone = { readonly main: string; readonly origin: string; readonly other: string };

const setup = (dir: string, include: string | null = "/a.env\n", ignore = ".claude/\n"): Clone => {
  rmSync(answers, { recursive: true, force: true });
  mkdirSync(answers);
  writeFileSync(ghLog, "");
  const root = join(tmp, dir);
  mkdirSync(root);
  const origin = join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  git(root, "init", "-q", "-b", "main", "work");
  const main = realpathSync(join(root, "work"));
  writeFileSync(join(main, ".gitignore"), ignore);
  git(main, "add", ".gitignore");
  if (include !== null) {
    writeFileSync(join(main, ".worktreeinclude"), include);
    git(main, "add", ".worktreeinclude");
  }
  git(main, "commit", "-q", "-m", "init");
  git(main, "remote", "add", "origin", origin);
  git(main, "push", "-q", "origin", "main");
  git(root, "clone", "-q", origin, "other");
  return { main, origin, other: join(root, "other") };
};

const listed = (out: Out, state: string): string =>
  JSON.stringify([
    {
      number: out.number,
      url: out.url,
      state,
      headRefName: out.branch,
      headRefOid: git(out.worktree ?? "", "rev-parse", "HEAD").trim(),
    },
  ]);

const openOne = (clone: Clone, number: number, text: string): Out => {
  writeFileSync(join(clone.main, ".worktreeinclude"), text);
  writeFileSync(join(answers, "create-url"), `${pullUrl(number)}\n`);
  const out = share(clone.main);
  assert.equal(out.status, "opened", JSON.stringify(out));
  writeFileSync(join(answers, "open.json"), listed(out, "OPEN"));
  writeFileSync(ghLog, "");
  return out;
};

const mergeOnOrigin = (other: string, branch: string): void => {
  git(other, "fetch", "-q", "origin");
  git(other, "merge", "-q", "--no-ff", "-m", `Merge ${branch}`, `origin/${branch}`);
  git(other, "push", "-q", "origin", "main");
};

test("share opens a pull request from worktreeinclude/<stamp> holding only .worktreeinclude, and leaves <MAIN> as it was", () => {
  const { main, origin } = setup("opened");
  writeFileSync(join(main, ".worktreeinclude"), "/a.env\n/b.env\n");
  writeFileSync(join(main, "untracked.txt"), "u\n");
  const status = git(main, "status", "--porcelain");
  const bytes = readFileSync(join(main, ".worktreeinclude"));
  const head = git(main, "rev-parse", "HEAD");
  writeFileSync(join(answers, "create-url"), `${pullUrl(42)}\n`);
  const out = share(main);
  const stamp = (out.name ?? "").slice("propose-".length);
  assert.deepEqual(out, {
    status: "opened",
    branch: `worktreeinclude/${stamp}`,
    number: 42,
    url: pullUrl(42),
    name: `propose-${stamp}`,
    worktree: join(main, ".claude/worktrees", `propose-${stamp}`),
    added: ["/b.env"],
    removed: [],
  });
  assert.equal(
    git(origin, "diff", "--name-only", "main", `worktreeinclude/${stamp}`),
    ".worktreeinclude\n",
  );
  assert.equal(git(origin, "log", "--format=%s", `main..worktreeinclude/${stamp}`), `${SUBJECT}\n`);
  assert.equal(git(main, "status", "--porcelain"), status);
  assert.deepEqual(readFileSync(join(main, ".worktreeinclude")), bytes);
  assert.equal(git(main, "rev-parse", "HEAD"), head);
  assert.equal(readFileSync(join(answers, "create-body"), "utf8"), "```diff\n+/b.env\n```\n");
  assert.ok(
    ghCalls().some((c) =>
      c.startsWith(
        `pr create --base main --head worktreeinclude/${stamp} --title ${SUBJECT} --body-file `,
      ),
    ),
    ghCalls().join("\n"),
  );
});

test("share is same, and calls no gh, when the file equals the default branch's", () => {
  const { main } = setup("same");
  assert.deepEqual(share(main), { status: "ok", state: "same", pr: null });
  assert.deepEqual(ghCalls(), []);
});

test("share is absent without the file", () => {
  const { main } = setup("absent", null);
  assert.deepEqual(share(main), { status: "ok", state: "absent", pr: null });
  assert.deepEqual(ghCalls(), []);
});

test("share is ignored when git ignores the untracked file", () => {
  const { main } = setup("ignored", null, ".claude/\n.worktreeinclude\n");
  writeFileSync(join(main, ".worktreeinclude"), "/a.env\n");
  assert.deepEqual(share(main), { status: "ok", state: "ignored", pr: null });
  assert.deepEqual(ghCalls(), []);
});

test("share is proposed when the open pull request holds the same content", () => {
  const clone = setup("proposed");
  openOne(clone, 5, "/a.env\n/b.env\n");
  assert.deepEqual(share(clone.main), {
    status: "ok",
    state: "proposed",
    pr: { number: 5, url: pullUrl(5) },
  });
  assert.ok(!ghCalls().some((c) => c.startsWith("pr create") || c.startsWith("pr edit")));
});

test("share pushes a commit onto the open pull request and rewrites its body when the content moved on", () => {
  const clone = setup("updated");
  const first = openOne(clone, 6, "/a.env\n/b.env\n");
  appendFileSync(join(clone.main, ".worktreeinclude"), "!/c.env\n");
  const out = share(clone.main);
  assert.deepEqual(out, {
    status: "updated",
    branch: first.branch,
    number: 6,
    url: pullUrl(6),
    name: first.name,
    worktree: first.worktree,
    added: ["/b.env", "!/c.env"],
    removed: [],
  });
  assert.equal(git(clone.origin, "rev-list", "--count", `main..${first.branch ?? ""}`).trim(), "2");
  assert.equal(
    git(clone.origin, "show", `${first.branch ?? ""}:.worktreeinclude`),
    "/a.env\n/b.env\n!/c.env\n",
  );
  assert.ok(ghCalls().some((c) => c.startsWith("pr edit 6 --body-file ")));
  assert.equal(
    readFileSync(join(answers, "edit-body"), "utf8"),
    "```diff\n+/b.env\n+!/c.env\n```\n",
  );
  assert.ok(!ghCalls().some((c) => c.startsWith("pr create")));
});

const updatedAfterRemote = (dir: string, number: number, how: readonly string[]): void => {
  const clone = setup(dir);
  const first = openOne(clone, number, "/a.env\n/b.env\n");
  const branch = first.branch ?? "";
  writeFileSync(join(clone.other, "README"), "moved on\n");
  git(clone.other, "add", "README");
  git(clone.other, "commit", "-q", "-m", "unrelated");
  git(clone.other, "push", "-q", "origin", "main");
  git(clone.other, "fetch", "-q", "origin");
  git(clone.other, "checkout", "-q", "-b", "pr", `origin/${branch}`);
  git(clone.other, ...how, "origin/main");
  git(
    clone.other,
    "push",
    "-q",
    "--force",
    "origin",
    `HEAD:${branch}`,
    `HEAD:refs/pull/${number}/head`,
  );
  const remoteHead = git(clone.other, "rev-parse", "HEAD").trim();
  writeFileSync(
    join(answers, "open.json"),
    JSON.stringify([
      { number, url: pullUrl(number), state: "OPEN", headRefName: branch, headRefOid: remoteHead },
    ]),
  );
  appendFileSync(join(clone.main, ".worktreeinclude"), "/c.env\n");
  const out = share(clone.main);
  assert.equal(out.status, "updated", JSON.stringify(out));
  assert.equal(git(clone.origin, "rev-parse", `${branch}^`).trim(), remoteHead);
  assert.equal(git(clone.origin, "show", `${branch}:.worktreeinclude`), "/a.env\n/b.env\n/c.env\n");
};

test("share pushes onto the open pull request after a commit from elsewhere landed on its branch", () => {
  updatedAfterRemote("remote-commit", 31, ["merge", "-q", "--no-ff", "-m", "Merge main"]);
});

test("share pushes onto the open pull request after its branch was rebased elsewhere", () => {
  updatedAfterRemote("remote-rebase", 32, ["rebase", "-q"]);
});

test("share is declined when the newest closed pull request was closed unmerged with the same content", () => {
  const clone = setup("declined");
  const first = openOne(clone, 7, "/a.env\n/b.env\n");
  rmSync(join(answers, "open.json"));
  writeFileSync(join(answers, "closed.json"), listed(first, "CLOSED"));
  assert.deepEqual(share(clone.main), {
    status: "ok",
    state: "declined",
    pr: { number: 7, url: pullUrl(7) },
  });
  assert.deepEqual(
    ghCalls().filter((c) => c.startsWith("pr list")),
    ["open", "closed"].map(
      (state) =>
        `pr list --base main --state ${state} --search head:worktreeinclude/ --limit 100 --json number,url,state,headRefName,headRefOid`,
    ),
  );
  appendFileSync(join(clone.main, ".worktreeinclude"), "/d.env\n");
  writeFileSync(join(answers, "create-url"), `${pullUrl(8)}\n`);
  const again = share(clone.main);
  assert.equal(again.status, "opened", JSON.stringify(again));
  assert.notEqual(again.name, first.name);
});

test("share opens a new pull request when the newest one merged", () => {
  const clone = setup("merged");
  const first = openOne(clone, 9, "/a.env\n/b.env\n");
  mergeOnOrigin(clone.other, first.branch ?? "");
  git(clone.other, "revert", "--no-edit", "-m", "1", "HEAD");
  git(clone.other, "push", "-q", "origin", "main");
  rmSync(join(answers, "open.json"));
  writeFileSync(join(answers, "closed.json"), listed(first, "MERGED"));
  writeFileSync(join(answers, "create-url"), `${pullUrl(10)}\n`);
  const out = share(clone.main);
  assert.equal(out.status, "opened", JSON.stringify(out));
  assert.equal(out.number, 10);
  assert.notEqual(out.name, first.name);
  assert.deepEqual(out.added, ["/b.env"]);
});

test("share stops no-worktree when the open pull request's worktree is gone", () => {
  const clone = setup("no-worktree");
  const first = openOne(clone, 11, "/a.env\n/b.env\n");
  git(clone.main, "worktree", "remove", "--force", first.worktree ?? "");
  appendFileSync(join(clone.main, ".worktreeinclude"), "/e.env\n");
  const out = share(clone.main);
  assert.equal(out.status, "stop", JSON.stringify(out));
  assert.equal(out.reason, "no-worktree");
  assert.deepEqual(out.pr, { number: 11, url: pullUrl(11) });
  assert.ok(!ghCalls().some((c) => c.startsWith("pr create") || c.startsWith("pr edit")));
});

test("a run's worktree made by create does not carry <MAIN>'s change", () => {
  const clone = setup("run-worktree");
  openOne(clone, 12, "/a.env\n/b.env\n");
  const run = printed(worktreeSh, clone.main, "create", "main", "--kind", "run");
  assert.equal(run.status, "ready", JSON.stringify(run));
  assert.equal(gitCode(run.worktree as string, "diff", "--quiet", "origin/main"), 0);
  assert.equal(git(run.worktree as string, "status", "--porcelain"), "");
});

test("cleanup run on the share's propose worktree after a merge with the same content fast-forwards and leaves <MAIN> clean", () => {
  const clone = setup("cleanup");
  const first = openOne(clone, 13, "/a.env\n/b.env\n");
  const tip = git(first.worktree ?? "", "rev-parse", "HEAD").trim();
  mergeOnOrigin(clone.other, first.branch ?? "");
  writeFileSync(
    join(answers, `head-${(first.branch ?? "").replaceAll("/", "_")}.json`),
    JSON.stringify([
      {
        number: 13,
        state: "MERGED",
        url: pullUrl(13),
        title: SUBJECT,
        baseRefName: "main",
        headRefOid: tip,
      },
    ]),
  );
  const out = printed(cleanupSh, clone.main, "run", first.name ?? "");
  assert.equal(out.status, "done", JSON.stringify(out));
  assert.equal(out.update?.action, "updated", JSON.stringify(out));
  assert.deepEqual(out.errors, []);
  assert.equal(git(clone.main, "status", "--porcelain"), "");
  assert.equal(readFileSync(join(clone.main, ".worktreeinclude"), "utf8"), "/a.env\n/b.env\n");
  assert.equal(existsSync(first.worktree ?? ""), false);
  writeFileSync(ghLog, "");
  assert.deepEqual(share(clone.main), { status: "ok", state: "same", pr: null });
  assert.deepEqual(ghCalls(), []);
});
