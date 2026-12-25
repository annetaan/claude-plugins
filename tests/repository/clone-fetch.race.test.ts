import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const plugins = join(import.meta.dirname, "../../plugins");
const scripts = join(plugins, "annetaan/scripts");
const driveSettings = join(plugins, "drive-issues/skills/settings/scripts");

const tmp = mkdtempSync(join(tmpdir(), "clone-fetch-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
mkdirSync(home);
const env = {
  ...process.env,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

type Ran = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

const runAsync = (cwd: string, args: readonly string[]) =>
  new Promise<Ran>((resolve, reject) => {
    const child = spawn("bash", args, { cwd, env });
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

const RUNS = 6;

test(`${RUNS} creates of annetaan, ${RUNS} of drive-issues and ${RUNS} settings shows from linked worktrees, all at once, fetch without a ref lock failure`, async () => {
  const origin = join(tmp, "origin.git");
  git(tmp, "init", "-q", "--bare", "-b", "main", origin);
  git(tmp, "init", "-q", "-b", "main", join(tmp, "work"));
  const main = realpathSync(join(tmp, "work"));
  writeFileSync(join(main, ".gitignore"), ".claude/worktrees/\n");
  git(main, "add", ".gitignore");
  git(main, "commit", "-q", "-m", "init");
  git(main, "remote", "add", "origin", origin);
  git(main, "push", "-q", "origin", "main");
  for (let i = 1; i <= RUNS; i += 1) {
    git(main, "worktree", "add", "-q", "--detach", join(tmp, `linked-${i}`));
  }
  git(tmp, "clone", "-q", origin, join(tmp, "other"));
  git(join(tmp, "other"), "commit", "-q", "--allow-empty", "-m", "more");
  git(join(tmp, "other"), "push", "-q", "origin", "main");
  const tip = git(join(tmp, "other"), "rev-parse", "HEAD").trim();

  type Printed = Readonly<Record<string, unknown>>;
  const kinds: readonly {
    readonly what: string;
    readonly args: (n: number) => readonly string[];
    readonly good: (printed: Printed) => boolean;
  }[] = [
    {
      what: "create of annetaan",
      args: () => [join(scripts, "worktree.sh"), "create", "main", "--kind", "run"],
      good: (d) => d["status"] === "ok" && d["head"] === tip,
    },
    {
      what: "create of drive-issues",
      args: () => [join(driveSettings, "worktree.sh"), "create", "main"],
      good: (d) =>
        d["status"] === "ready" && git(String(d["worktree"]), "rev-parse", "HEAD").trim() === tip,
    },
    {
      what: "show",
      args: (n) => [join(scripts, "settings.sh"), "show", join(tmp, `linked-${n}`)],
      good: (d) => d["warning"] === null && d["ref"] === "origin/main",
    },
  ];
  const runs = await Promise.all(
    Array.from({ length: RUNS }, (_, i) =>
      kinds.map(async ({ what, args, good }) => ({
        what: `${what} ${i + 1}`,
        good,
        ran: await runAsync(main, args(i + 1)),
      })),
    ).flat(),
  );
  const bad = runs.flatMap(({ what, good, ran }) => {
    const said = `${what}: ${ran.stdout}${ran.stderr}`;
    try {
      return good(JSON.parse(ran.stdout) as Printed) ? [] : [said];
    } catch {
      return [said];
    }
  });
  assert.deepEqual(bad, [], `parallel creates and shows in one clone:\n${bad.join("\n")}`);
});
