import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { git, run } from "./command.ts";
import { withCloneLock } from "./fetch.ts";
import { exclusions } from "./pure/exclude.ts";

const IGNORE_PATHS = [".claude/worktrees/", "work-reports/"] as const;

export type IgnoreResult =
  | { readonly status: "ok"; readonly ignored: readonly string[] }
  | {
      readonly status: "stop";
      readonly reason: "still-not-ignored";
      readonly message: string;
      readonly notIgnored: readonly string[];
      readonly ignored: readonly string[];
    };

const notIgnoredIn = (where: string, path: string): boolean =>
  run(["git", "-C", where, "check-ignore", "-q", path]).code !== 0;

export const excludePaths = (main: string, paths: readonly string[]): readonly string[] => {
  const exclude = git(main, [
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "info/exclude",
  ]).trim();
  mkdirSync(dirname(exclude), { recursive: true });
  const text = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  const { append, added } = exclusions(text, paths);
  if (append !== "") {
    appendFileSync(exclude, append);
  }
  return added;
};

export const ensureIgnored = (main: string, wt: string | null): IgnoreResult =>
  withCloneLock(main, (): IgnoreResult => {
    const added = excludePaths(main, IGNORE_PATHS);
    const notIgnored = IGNORE_PATHS.filter(
      (path) =>
        notIgnoredIn(main, path) ||
        (path === "work-reports/" && wt !== null && notIgnoredIn(wt, path)),
    );
    if (notIgnored.length === 0) {
      return { status: "ok", ignored: added };
    }
    return {
      status: "stop",
      reason: "still-not-ignored",
      message: `a .gitignore rule overrides info/exclude for ${notIgnored.join(", ")}`,
      notIgnored,
      ignored: added,
    };
  });
