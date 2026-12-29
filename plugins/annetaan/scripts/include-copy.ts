import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { run } from "./command.ts";
import { worktreeList } from "./clone.ts";
import { exists } from "./fs.ts";
import { Failure } from "./status.ts";
import { LIST, nulSplit, sortOut, type IncludeResult } from "./pure/include-rules.ts";

export type { IncludeResult };

const gitOut = (where: string, args: readonly string[], input = "", ok = [0]): string => {
  const result = run(["git", "-C", where, ...args], { input });
  if (!ok.includes(result.code)) {
    throw new Failure(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
};

const matchedBy = (main: string, rules: string): readonly string[] =>
  nulSplit(gitOut(main, ["ls-files", "-z", "--others", "--ignored", `--exclude-from=${rules}`]));

const ignoredIn = (wt: string, paths: readonly string[]): ReadonlySet<string> =>
  paths.length === 0
    ? new Set()
    : new Set(
        nulSplit(
          gitOut(
            wt,
            ["check-ignore", "-z", "--stdin"],
            paths.map((p) => `${p}\0`).join(""),
            [0, 1],
          ),
        ),
      );

const survey = (main: string, wt: string): IncludeResult => {
  const rules = join(main, LIST);
  const matched = existsSync(rules) ? matchedBy(main, rules) : [];
  return sortOut({
    matched: new Set(matched),
    ignored: ignoredIn(wt, matched),
    present: new Set(matched.filter((p) => exists(join(wt, p)))),
  });
};

export const includeIgnored = (wt: string): IncludeResult => {
  const main = worktreeList(wt)[0]?.path;
  if (main === undefined) {
    throw new Failure(`git worktree list names no worktree for ${wt}`);
  }
  const found = survey(main, wt);
  for (const path of found.copied) {
    const dst = join(wt, path);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(join(main, path), dst, { verbatimSymlinks: true, preserveTimestamps: true });
  }
  return found;
};
