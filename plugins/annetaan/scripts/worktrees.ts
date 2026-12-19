import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  checkedOutIn,
  hasSubmodules,
  isAncestor,
  listed,
  mainWorktree,
  realPath,
  revParse,
  worktreeList,
} from "./clone.ts";
import { git, run } from "./command.ts";
import { withCloneLock } from "./fetch.ts";
import { freeName, stampOf } from "./pure/reports.ts";
import { mergeResolver, SETTINGS_PATH } from "./pure/settings-file.ts";
import { splitLines } from "./pure/text.ts";
import { Failure, stop } from "./status.ts";
import { moveReports } from "./work-reports.ts";
import { closeSeats } from "./flow.ts";

export const WORKTREES = ".claude/worktrees";

export type StepError = { readonly step: string; readonly message: string };

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const located = (): string => {
  const main = mainWorktree();
  if (main === null) {
    return stop("not-a-repo", "not inside a git repository");
  }
  return main;
};

export const listedNames = (main: string, prefix: string): readonly string[] => {
  const root = realPath(join(main, WORKTREES));
  return worktreeList(main)
    .slice(1)
    .map((e) => realPath(e.path))
    .filter((real) => dirname(real) === root && basename(real).startsWith(prefix))
    .map((real) => basename(real))
    .toSorted(byName);
};

const entriesOf = (root: string): readonly string[] => {
  try {
    return readdirSync(root);
  } catch {
    return [];
  }
};

export type WorktreeMark = {
  readonly terminal: string;
  readonly at: number;
  readonly branch: string | null;
  readonly tip?: string | null;
};

const markFile = (path: string): string =>
  join(git(path, ["rev-parse", "--absolute-git-dir"]).trim(), "annetaan-run.json");

const marked = (path: string, mark: WorktreeMark): void => {
  writeFileSync(markFile(path), `${JSON.stringify(mark)}\n`);
};

export const markOf = (path: string): WorktreeMark | null => {
  const file = markFile(path);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as WorktreeMark) : null;
};

export const branchMarked = (path: string, branch: string): void => {
  const mark = markOf(path);
  if (mark !== null) {
    marked(path, { ...mark, branch });
  }
};

export const runTip = (path: string): string => {
  const head = revParse(path, "HEAD");
  const pushed = markOf(path)?.tip;
  return typeof pushed === "string" && isAncestor(path, head, pushed) ? pushed : head;
};

const holderOf = (
  path: string,
  terminal: string,
  branch: string,
): { readonly path: string; readonly mark: WorktreeMark } | null => {
  const holder = checkedOutIn(path, branch);
  if (holder === null || realPath(holder) === realPath(path) || listed(path, holder) !== false) {
    return null;
  }
  const mark = markOf(holder);
  return mark?.terminal === terminal ? { path: holder, mark } : null;
};

export const ownHeadMarked = (path: string, branch: string): void => {
  const mark = markOf(path);
  if (mark === null) {
    return;
  }
  const holder = holderOf(path, mark.terminal, branch);
  if (holder !== null && isAncestor(path, "HEAD", runTip(holder.path))) {
    branchMarked(path, branch);
  }
};

export const addWorktree = (
  main: string,
  prefix: string,
  ref: string,
): { readonly name: string; readonly path: string } =>
  withCloneLock(main, () => {
    const taken = [...entriesOf(join(main, WORKTREES)), ...listedNames(main, "")];
    const now = new Date();
    const name = freeName(prefix, stampOf(now), taken);
    const path = join(main, WORKTREES, name);
    git(main, ["worktree", "add", "--quiet", "--detach", path, ref]);
    const terminal = process.env["HC_TERMINAL_ID"];
    if (terminal !== undefined && terminal !== "") {
      marked(path, { terminal, at: now.getTime(), branch: null });
    }
    return { name, path };
  });

type MergeResult =
  | { readonly kind: "merged"; readonly sha: string; readonly settled: readonly string[] }
  | { readonly kind: "conflict"; readonly files: readonly string[] };

const unmergedIn = (wt: string): readonly string[] =>
  splitLines(git(wt, ["diff", "--name-only", "--diff-filter=U"]));

const resolverIn = (wt: string): string | null => {
  const path = join(wt, SETTINGS_PATH);
  return mergeResolver(existsSync(path) ? readFileSync(path, "utf8") : null);
};

const settledByResolver = (wt: string, resolver: string, files: readonly string[]): boolean =>
  run(["bash", "-c", `${resolver} "$@"`, "merge-resolver", ...files], { cwd: wt }).code === 0 &&
  unmergedIn(wt).length === 0 &&
  run(["git", "-C", wt, "commit", "--no-edit", "--cleanup=strip"]).code === 0;

export const mergeIn = (wt: string, ref: string, message: string | null): MergeResult => {
  const start = revParse(wt, "HEAD");
  const merge = () =>
    run(["git", "-C", wt, "merge", "--no-ff", ...(message === null ? [] : ["-m", message]), ref]);
  const merged = merge();
  if (merged.code === 0) {
    return { kind: "merged", sha: revParse(wt, "HEAD"), settled: [] };
  }
  const files = unmergedIn(wt);
  if (files.length === 0) {
    run(["git", "-C", wt, "merge", "--abort"]);
    throw new Failure(`git merge ${ref} failed: ${(merged.stderr || merged.stdout).trim()}`);
  }
  const resolver = files.includes(SETTINGS_PATH) ? null : resolverIn(wt);
  if (resolver === null) {
    return { kind: "conflict", files };
  }
  if (settledByResolver(wt, resolver, files)) {
    return { kind: "merged", sha: revParse(wt, "HEAD"), settled: files };
  }
  git(wt, ["reset", "--quiet", "--hard", start]);
  git(wt, ["clean", "--quiet", "-fd"]);
  merge();
  return { kind: "conflict", files: unmergedIn(wt) };
};

const seatsOf = (
  path: string,
): { readonly seats: readonly string[]; readonly errors: readonly StepError[] } => {
  try {
    return { seats: closeSeats(path), errors: [] };
  } catch (error) {
    if (error instanceof Failure) {
      return { seats: [], errors: [{ step: "seats", message: `flow: ${error.message}` }] };
    }
    throw error;
  }
};

const tipHandedOver = (path: string): void => {
  const mark = markOf(path);
  if (mark === null || mark.branch === null) {
    return;
  }
  const holder = holderOf(path, mark.terminal, mark.branch);
  const tip = revParse(path, "HEAD");
  if (
    holder !== null &&
    (typeof holder.mark.tip !== "string" || isAncestor(path, holder.mark.tip, tip))
  ) {
    marked(holder.path, { ...holder.mark, tip });
  }
};

export const removeWorktree = (
  main: string,
  path: string,
  force: boolean,
): {
  readonly action: "removed" | "pruned";
  readonly moved: readonly string[];
  readonly seats: readonly string[];
  readonly errors: readonly StepError[];
} => {
  const prunable = listed(main, path);
  if (prunable === null) {
    throw new Failure(`${path} is no worktree of this clone`);
  }
  const { seats, errors } = seatsOf(path);
  if (prunable) {
    git(main, ["worktree", "prune"]);
    return { action: "pruned", moved: [], seats, errors };
  }
  const flags = force || hasSubmodules(path) ? ["--force"] : [];
  const reportsIgnored = run(["git", "-C", path, "check-ignore", "-q", "work-reports/"]).code === 0;
  const moved = reportsIgnored ? moveReports(main, path) : [];
  tipHandedOver(path);
  git(main, ["worktree", "remove", ...flags, path]);
  return { action: "removed", moved, seats, errors };
};
