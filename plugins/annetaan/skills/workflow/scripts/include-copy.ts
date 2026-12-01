import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { run } from "../../../scripts/command.ts";
import { worktreeList } from "../../../scripts/clone.ts";
import { Failure } from "../../../scripts/status.ts";
import { decidedRules, LIST, nulSplit, sortOut, type IncludeResult } from "./pure/include-rules.ts";

export type { IncludeResult };

const gitOut = (where: string, args: readonly string[], input = "", ok = [0]): string => {
  const result = run(["git", "-C", where, ...args], { input });
  if (!ok.includes(result.code)) {
    throw new Failure(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
};

const others = (main: string, excludes: readonly string[]): ReadonlySet<string> =>
  new Set(nulSplit(gitOut(main, ["ls-files", "-z", "--others", "--ignored", ...excludes])));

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

const exists = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

const decidedBy = (main: string, text: string): ReadonlySet<string> => {
  const dir = mkdtempSync(join(tmpdir(), "include-"));
  try {
    const rules = join(dir, LIST);
    writeFileSync(rules, decidedRules(text));
    return others(main, [`--exclude-from=${rules}`]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

export const survey = (wt: string): { readonly main: string; readonly found: IncludeResult } => {
  const main = worktreeList(wt)[0]?.path;
  if (main === undefined) {
    throw new Failure(`git worktree list names no worktree for ${wt}`);
  }
  const rules = join(main, LIST);
  const candidates = new Set(
    [...others(main, ["--exclude-standard", "--directory", "--no-empty-directory"])].filter(
      (p) => !p.endsWith("/"),
    ),
  );
  const listed = existsSync(rules);
  const matched = listed ? others(main, [`--exclude-from=${rules}`]) : new Set<string>();
  const decided = listed ? decidedBy(main, readFileSync(rules, "utf8")) : new Set<string>();
  const all = [...new Set([...matched, ...candidates])].toSorted((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const ignored = ignoredIn(wt, all);
  const present = new Set(all.filter((p) => exists(join(wt, p))));
  return { main, found: sortOut({ matched, candidates, decided, ignored, present }) };
};

export const includeIgnored = (wt: string): IncludeResult => {
  const { main, found } = survey(wt);
  for (const path of found.copied) {
    const dst = join(wt, path);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(join(main, path), dst, { verbatimSymlinks: true, preserveTimestamps: true });
  }
  return found;
};
