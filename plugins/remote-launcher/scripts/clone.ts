import { run } from "./command.ts";
import { splitLines } from "./pure/text.ts";

const WORKTREE = "worktree ";

export const mainWorktree = (): string | null => {
  const result = run(["git", "worktree", "list", "--porcelain"]);
  if (result.code !== 0) {
    return null;
  }
  return (
    splitLines(result.stdout)
      .find((line) => line.startsWith(WORKTREE))
      ?.slice(WORKTREE.length) ?? null
  );
};
