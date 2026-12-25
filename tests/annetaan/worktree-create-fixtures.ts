import { appendFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { gitEnvironment, gitWith, temporaryDirectory } from "../helpers/git-repository.ts";

process.env["TZ"] = "Asia/Tokyo";

export const script = join(import.meta.dirname, "../../plugins/annetaan/scripts/worktree.sh");

export const tmp = temporaryDirectory("worktree-create");

const home = join(tmp, "home");
export const env = gitEnvironment(home);

export const { git, gitResult } = gitWith(env);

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
