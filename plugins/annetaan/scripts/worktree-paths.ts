import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { worktreeList } from "./clone.ts";

export const realPath = (path: string): string => {
  const rest: string[] = [];
  let head = resolve(path);
  for (;;) {
    try {
      return join(realpathSync(head), ...rest.toReversed());
    } catch {
      const up = dirname(head);
      if (up === head) {
        return resolve(path);
      }
      rest.push(basename(head));
      head = up;
    }
  }
};

export const listed = (main: string, path: string): boolean | null => {
  const real = realPath(path);
  return worktreeList(main).find((entry) => realPath(entry.path) === real)?.prunable ?? null;
};

export const checkedOutIn = (main: string, branch: string): string | null =>
  worktreeList(main).find((entry) => entry.branch === branch)?.path ?? null;
