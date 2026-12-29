import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { gitEnvironment, gitWith, temporaryDirectory } from "../helpers/git-repository.ts";
import { includeIgnored } from "../../plugins/annetaan/scripts/include-copy.ts";

const scripts = join(import.meta.dirname, "../../plugins/annetaan/scripts");
const worktreeSh = join(scripts, "worktree.sh");
const cleanupSh = join(scripts, "cleanup.sh");

const tmp = temporaryDirectory("include");

const home = join(tmp, "home");
const env = gitEnvironment(home);

const { git } = gitWith(env);

const captured = (text: string): string => text.replace(/\n+$/, "");

type Ran = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

const bash = (cwd: string, script: string, ...args: readonly string[]): Ran => {
  const result = spawnSync("bash", [script, ...args], { cwd, env, encoding: "utf8" });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

type Out = Readonly<Record<string, unknown>> & {
  readonly status: string;
  readonly worktree: string;
  readonly name: string;
  readonly copied: readonly string[];
  readonly notIgnored: readonly string[];
};

const printed = (result: Ran): Out => {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout) as Out;
};

const mode = (path: string): number => statSync(path).mode & 0o777;

const text = (path: string): string => captured(readFileSync(path, "utf8"));

let main = "";

const setup = (): void => {
  rmSync(join(tmp, "origin.git"), { recursive: true, force: true });
  rmSync(join(tmp, "work"), { recursive: true, force: true });
  git(tmp, "init", "-q", "--bare", "-b", "main", join(tmp, "origin.git"));
  git(tmp, "init", "-q", "-b", "main", join(tmp, "work"));
  main = realpathSync(join(tmp, "work"));
  writeFileSync(
    join(main, ".gitignore"),
    [
      ".claude/worktrees/",
      "work-reports/",
      ".env*",
      "*.local.toml",
      "node_modules/",
      ".worktreeinclude",
      "",
    ].join("\n"),
  );
  mkdirSync(join(main, "apps/web"), { recursive: true });
  writeFileSync(join(main, "README.md"), "readme\n");
  writeFileSync(join(main, "apps/web/index.js"), "web\n");
  git(main, "add", ".gitignore", "README.md", "apps/web/index.js");
  git(main, "commit", "-q", "-m", "init");
  git(main, "remote", "add", "origin", join(tmp, "origin.git"));
  git(main, "push", "-q", "origin", "main");
};

const create = (): Out => {
  const out = printed(bash(main, worktreeSh, "create", "main", "--kind", "run"));
  assert.equal(out.status, "ok", JSON.stringify(out));
  return out;
};

let out: Out;
let wt = "";

test("create copies the listed ignored files, at the root and nested, keeping their mode", () => {
  setup();
  writeFileSync(join(main, ".env.local"), "root\n");
  chmodSync(join(main, ".env.local"), 0o600);
  writeFileSync(join(main, "apps/web/.env.local"), "nested\n");
  chmodSync(join(main, "apps/web/.env.local"), 0o640);
  writeFileSync(join(main, "editor.local.toml"), "editor\n");
  writeFileSync(join(main, "mise.local.toml"), "mise\n");
  writeFileSync(join(main, ".env.test"), "test\n");
  mkdirSync(join(main, "node_modules/p"), { recursive: true });
  writeFileSync(join(main, "node_modules/p/index.js"), "dep\n");
  writeFileSync(join(main, "extra.secret"), "s\n");
  appendFileSync(join(main, ".gitignore"), "extra.secret\n");
  writeFileSync(
    join(main, ".worktreeinclude"),
    ".env.local\n*.local.toml\n!/editor.local.toml\n/extra.secret\n",
  );
  out = create();
  wt = out.worktree;
  assert.deepEqual(out.copied, [".env.local", "apps/web/.env.local", "mise.local.toml"]);
  assert.equal(text(join(wt, ".env.local")), "root");
  assert.equal(text(join(wt, "apps/web/.env.local")), "nested");
  assert.equal(mode(join(wt, ".env.local")), 0o600);
  assert.equal(mode(join(wt, "apps/web/.env.local")), 0o640);
});

test("a !/ line takes a file out of what a wider line names", () => {
  assert.ok(!existsSync(join(wt, "editor.local.toml")), "editor.local.toml copied");
  assert.ok(!out.copied.includes("editor.local.toml"));
});

test("create prints its nine keys, and an ignored file no line names is neither in the output nor in the worktree", () => {
  assert.deepEqual(Object.keys(out), [
    "status",
    "main",
    "worktree",
    "name",
    "base",
    "head",
    "ignored",
    "copied",
    "notIgnored",
  ]);
  for (const path of [".env.test", "node_modules"]) {
    assert.ok(existsSync(join(main, path)), `${path} is not in MAIN`);
    assert.ok(!existsSync(join(wt, path)), `${path} copied`);
    assert.ok(!JSON.stringify(out).includes(path), JSON.stringify(out));
  }
});

test("a listed file the worktree does not ignore is in notIgnored, not copied, and the worktree's status stays empty", () => {
  assert.deepEqual(out.notIgnored, ["extra.secret"]);
  assert.ok(!existsSync(join(wt, "extra.secret")), "extra.secret copied");
  assert.equal(git(wt, "status", "--porcelain"), "");
});

test("a file already present in the worktree is not overwritten", () => {
  writeFileSync(join(wt, ".env.local"), "mine\n");
  writeFileSync(join(main, "other.local.toml"), "other\n");
  const again = includeIgnored(wt);
  assert.equal(text(join(wt, ".env.local")), "mine");
  assert.deepEqual(again.copied, ["other.local.toml"]);
});

test("cleanup removes a worktree holding copied files without --discard", () => {
  const c = printed(bash(main, cleanupSh, "run", out.name));
  assert.equal(c.status, "ok", JSON.stringify(c));
  assert.ok(!existsSync(wt), `${wt} still there`);
});

test("create without the list copies nothing", () => {
  setup();
  writeFileSync(join(main, ".env.test"), "test\n");
  const bare = create();
  assert.deepEqual([bare.copied, bare.notIgnored], [[], []]);
  assert.ok(!existsSync(join(bare.worktree, ".env.test")), ".env.test copied");
});

test("a listed file whose name holds a carriage return is copied under its real name", () => {
  setup();
  appendFileSync(join(main, ".git/info/exclude"), "Icon?\n");
  writeFileSync(join(main, "Icon\r"), "icon");
  writeFileSync(join(main, ".worktreeinclude"), "/Icon[\r]\n");
  const made = create();
  assert.deepEqual(made.copied, ["Icon\r"]);
  assert.equal(readFileSync(join(made.worktree, "Icon\r"), "utf8"), "icon");
});

test("a worktree made by create does not carry an uncommitted change of MAIN", () => {
  setup();
  writeFileSync(join(main, "README.md"), "changed\n");
  const made = create();
  assert.equal(text(join(made.worktree, "README.md")), "readme");
  assert.equal(git(made.worktree, "status", "--porcelain"), "");
  assert.equal(git(main, "status", "--porcelain"), " M README.md\n");
});
