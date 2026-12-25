import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { spawn, spawnSync } from "node:child_process";
import { modeOf, select, sourcesOf, touchedBy, type Mode, type Touched } from "./tiers.ts";

const TESTS = import.meta.dirname;
const ROOT = join(TESTS, "..");

type Check = { readonly name: string; readonly command: string; readonly args: readonly string[] };

const git = (args: readonly string[]): string | null => {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: "pipe" });
  return result.status === 0 ? result.stdout : null;
};

const EVERYTHING: Touched = { verify: true, model: true, replay: true };

const read = (path: string): string | null => {
  try {
    return readFileSync(join(ROOT, path), "utf8");
  } catch {
    return null;
  }
};

const touchedOnBranch = (tests: readonly string[]): Touched => {
  const defaultBranch =
    git(["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"])?.trim() || "origin/main";
  const base = git(["merge-base", "HEAD", defaultBranch])?.trim();
  if (base === undefined) {
    return EVERYTHING;
  }
  const changed = git(["diff", "--name-only", base]);
  if (changed === null) {
    return EVERYTHING;
  }
  return touchedBy(
    changed.split("\n").filter((line) => line !== ""),
    sourcesOf(tests, read),
  );
};

const runCheck = (check: Check): Promise<boolean> =>
  new Promise((resolve) => {
    const start = performance.now();
    const child = spawn(check.command, check.args, {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const output: Buffer[] = [];
    const hold = (chunk: Buffer): void => {
      output.push(chunk);
    };
    child.stdout.on("data", hold);
    child.stderr.on("data", hold);
    child.on("error", (error) => {
      output.push(Buffer.from(`${error.message}\n`));
    });
    child.on("close", (code) => {
      if (code === 0) {
        process.stdout.write(
          `ok ${check.name} ${Math.round((performance.now() - start) / 1000)}s\n`,
        );
        resolve(true);
      } else {
        process.stdout.write(Buffer.concat([Buffer.from(`FAIL ${check.name}\n`), ...output]));
        resolve(false);
      }
    });
  });

const pool = async (queue: readonly Check[], width: number): Promise<boolean> => {
  let next = 0;
  let passed = true;
  const worker = async (): Promise<void> => {
    while (next < queue.length) {
      const check = queue[next];
      next += 1;
      if (check !== undefined && !(await runCheck(check))) {
        passed = false;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, queue.length) }, worker));
  return passed;
};

const run = async (mode: Mode): Promise<number> => {
  const found = readdirSync(TESTS).filter((name) => name.endsWith(".test.ts"));
  const selection = select(found, mode, touchedOnBranch(found.map((name) => `tests/${name}`)));
  if (selection.kind === "stray") {
    process.stdout.write(
      [
        ...selection.unlisted.map((name) => `unlisted ${name}\n`),
        ...selection.missing.map((name) => `missing ${name}\n`),
      ].join(""),
    );
    return 1;
  }
  const checks: readonly Check[] = [
    ...selection.commands.map(({ name, script, args }) =>
      script.endsWith(".sh")
        ? { name, command: "bash", args: [script, ...args] }
        : { name, command: script, args },
    ),
    ...selection.tests.map((file) => ({
      name: file,
      command: "plugins/annetaan/scripts/ts.sh",
      args: ["--test", join(TESTS, file)],
    })),
  ];
  return (await pool(checks, cpus().length)) ? 0 : 1;
};

const mode = modeOf(process.argv.slice(2));
if (mode === null) {
  process.stderr.write("usage: bash tests/run.sh [ci|pr|full|all]\n");
  process.exitCode = 1;
} else {
  process.exitCode = await run(mode);
}
