import { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SpawnSyncReturns } from "node:child_process";

const { spawnSync } = process.getBuiltinModule("node:child_process");

export type Env = Readonly<Record<string, string | undefined>>;

export type Git = {
  readonly gitResult: (cwd: string, ...args: readonly string[]) => SpawnSyncReturns<string>;
  readonly git: (cwd: string, ...args: readonly string[]) => string;
};

export const temporaryDirectory = (name: string): string => {
  const directory = mkdtempSync(join(tmpdir(), `${name}-`));
  after(() => {
    spawnSync("chmod", ["-R", "u+rwx", directory], { stdio: "ignore" });
    rmSync(directory, { recursive: true, force: true });
  });
  return directory;
};

export const gitEnvironment = (home: string): Env => {
  mkdirSync(home, { recursive: true });
  return {
    ...process.env,
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.com",
  };
};

export const gitWith = (env: Env): Git => {
  const gitResult: Git["gitResult"] = (cwd, ...args) =>
    spawnSync("git", args, { cwd, env, encoding: "utf8" });
  return {
    gitResult,
    git: (cwd, ...args) => {
      const result = gitResult(cwd, ...args);
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    },
  };
};
