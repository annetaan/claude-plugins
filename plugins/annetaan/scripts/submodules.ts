import { statSync } from "node:fs";
import { join } from "node:path";
import { git, run } from "./command.ts";
import { splitLines } from "./pure/text.ts";
import { Failure } from "./status.ts";

export type SubmoduleWork = {
  readonly path: string;
  readonly changes: readonly string[];
  readonly commits: number;
};

export const submoduleWork = (wt: string): readonly SubmoduleWork[] => {
  const result = run([
    "git",
    "-C",
    wt,
    "submodule",
    "--quiet",
    "foreach",
    "--recursive",
    "echo $displaypath",
  ]);
  if (result.code !== 0) {
    throw new Failure(`git submodule foreach failed: ${result.stderr.trim()}`);
  }
  return splitLines(result.stdout).flatMap((path): readonly SubmoduleWork[] => {
    const sub = join(wt, path);
    const changes = splitLines(git(sub, ["status", "--porcelain"]));
    const commits = Number.parseInt(
      git(sub, [
        "rev-list",
        "--count",
        "HEAD",
        "--branches",
        "--glob=refs/stash",
        "--not",
        "--remotes",
        "--tags",
      ]).trim(),
      10,
    );
    return changes.length > 0 || commits > 0
      ? [{ path, changes: changes.slice(0, 20), commits }]
      : [];
  });
};

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

export const hasSubmodules = (wt: string): boolean => {
  if (splitLines(git(wt, ["ls-files", "--stage"])).some((line) => line.startsWith("160000 "))) {
    return true;
  }
  const gitdir = git(wt, ["rev-parse", "--absolute-git-dir"]).trim();
  return isDirectory(join(gitdir, "modules"));
};
