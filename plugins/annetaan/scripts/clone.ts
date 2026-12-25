import { git, run } from "./command.ts";
import { parseWorktreeList, type WorktreeEntry } from "./pure/worktree-list.ts";

export const worktreeList = (where: string): readonly WorktreeEntry[] =>
  parseWorktreeList(git(where, ["worktree", "list", "--porcelain"]));

export const mainWorktree = (): string | null => {
  const result = run(["git", "worktree", "list", "--porcelain"]);
  if (result.code !== 0) {
    return null;
  }
  return parseWorktreeList(result.stdout)[0]?.path ?? null;
};

export const hasBranch = (where: string, branch: string): boolean =>
  run(["git", "-C", where, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).code === 0;

export const revParse = (where: string, ref: string): string =>
  git(where, ["rev-parse", ref]).trim();
