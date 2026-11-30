import { after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";

process.env["TZ"] = "Asia/Tokyo";

export const script = join(
  import.meta.dirname,
  "../plugins/annetaan/skills/workflow/scripts/worktree.sh",
);

export const tmp = mkdtempSync(join(tmpdir(), "worktree-create-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
mkdirSync(home);
export const env = {
  ...process.env,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

export const gitResult = (cwd: string, ...args: readonly string[]) =>
  spawnSync("git", args, { cwd, env, encoding: "utf8" });

export const git = (cwd: string, ...args: readonly string[]): string => {
  const result = gitResult(cwd, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

export const captured = (text: string): string => text.replace(/\n+$/, "");

export const lines = (text: string): string[] => {
  const all = text.split("\n");
  return all.at(-1) === "" ? all.slice(0, -1) : all;
};

type Ran = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

export type Created = {
  readonly status: string;
  readonly head: string;
  readonly name: string;
  readonly worktree: string;
  readonly ignored: readonly string[];
};

const origin = join(tmp, "origin.git");
const work = join(tmp, "work");
export const other = join(tmp, "other");

git(tmp, "init", "-q", "--bare", "-b", "main", origin);
git(tmp, "init", "-q", "-b", "main", work);
export const main = realpathSync(work);
writeFileSync(join(main, ".gitignore"), ".claude/worktrees/\n");
writeFileSync(join(main, "README.md"), "readme\n");
git(main, "add", ".gitignore", "README.md");
git(main, "commit", "-q", "-m", "init");
git(main, "remote", "add", "origin", origin);
git(main, "push", "-q", "origin", "main");
git(tmp, "clone", "-q", origin, other);
appendFileSync(join(other, "README.md"), "more\n");
git(other, "commit", "-q", "-am", "more");
git(other, "push", "-q", "origin", "main");
export const tip = git(other, "rev-parse", "HEAD").trim();

export const runAsync = () =>
  new Promise<Ran>((resolve, reject) => {
    const child = spawn("bash", [script, "create", "main", "--kind", "run"], { cwd: main, env });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
