import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hasBranch, revParse, worktreeList } from "../../../scripts/clone.ts";
import { environment, git, run } from "../../../scripts/command.ts";
import { runOk } from "../../../scripts/open-issues.ts";
import { DRIVE_MARKER } from "../../../scripts/pure/comment-markers.ts";
import type { WorktreeEntry } from "../../../scripts/pure/worktree-list.ts";
import { Failure } from "../../../scripts/status.ts";
import { lostPrs, newerWorktrees, sameRun, type LetGo, type ListedPr } from "./pure/let-go.ts";
import type { LetGoNews } from "./pure/report.ts";

const fileOf = (main: string): string =>
  join(
    git(main, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim(),
    "drive-issues-let-go.json",
  );

export const readLetGo = (main: string): readonly LetGo[] => {
  const file = fileOf(main);
  if (!existsSync(file)) {
    return [];
  }
  try {
    return JSON.parse(readFileSync(file, "utf8")) as readonly LetGo[];
  } catch (error) {
    throw new Failure(`cannot read ${file}: ${error instanceof Error ? error.message : "unknown"}`);
  }
};

const writeLetGo = (main: string, entries: readonly LetGo[]): void => {
  const file = fileOf(main);
  writeFileSync(`${file}.new`, `${JSON.stringify(entries)}\n`);
  renameSync(`${file}.new`, file);
};

export const addLetGo = (main: string, entry: LetGo): void => {
  const entries = readLetGo(main);
  if (!entries.some((kept) => sameRun(kept, entry))) {
    writeLetGo(main, [...entries, entry]);
  }
};

const keepLetGo = (main: string, entry: LetGo): void => {
  writeLetGo(
    main,
    readLetGo(main).map((kept) => (sameRun(kept, entry) ? entry : kept)),
  );
};

export const dropLetGo = (main: string, entry: LetGo): void => {
  writeLetGo(
    main,
    readLetGo(main).filter((kept) => !sameRun(kept, entry)),
  );
};

const PR_FIELDS =
  "number,url,state,author,createdAt,headRefName,headRefOid,isCrossRepository,closingIssuesReferences";

const FIRST_LIMIT = 100;

const prsBackTo = (createdMs: number, limit: number): readonly ListedPr[] => {
  const found = JSON.parse(
    runOk(["gh", "pr", "list", "--state", "all", "--limit", String(limit), "--json", PR_FIELDS]),
  ) as readonly ListedPr[];
  return found.length < limit || found.some((pr) => Date.parse(pr.createdAt) < createdMs)
    ? found
    : prsBackTo(createdMs, limit * 2);
};

const prClosed = (pr: ListedPr, issue: number): boolean => {
  if (pr.state !== "OPEN") {
    return false;
  }
  const comment = `${DRIVE_MARKER} Closed: another machine runs #${issue} now.`;
  runOk(["gh", "pr", "close", String(pr.number), "--comment", comment]);
  return true;
};

const remoteDeleted = (main: string, { headRefName, headRefOid }: ListedPr): boolean => {
  const ref = `refs/heads/${headRefName}`;
  const sha = git(main, ["ls-remote", "--heads", "origin", ref]).split("\t")[0] ?? "";
  if (sha !== headRefOid) {
    return false;
  }
  git(main, ["push", "--quiet", `--force-with-lease=${ref}:${sha}`, "origin", `:${ref}`]);
  return true;
};

const otherWorktrees = (main: string): readonly WorktreeEntry[] => worktreeList(main).slice(1);

const HELD_BY_WORKTREE = /(?:used by worktree|checked out) at '/u;

const localDeleted = (main: string, { headRefName, headRefOid }: ListedPr): boolean => {
  if (!hasBranch(main, headRefName) || revParse(main, `refs/heads/${headRefName}`) !== headRefOid) {
    return false;
  }
  const deleted = run(["git", "-C", main, "branch", "--quiet", "-D", headRefName], {
    env: environment({ LC_ALL: "C" }),
  });
  if (deleted.code !== 0 && !HELD_BY_WORKTREE.test(deleted.stderr)) {
    throw new Failure(`git branch -D ${headRefName} failed: ${deleted.stderr.trim()}`);
  }
  return deleted.code === 0;
};

const mtimeOf = (path: string): number | null =>
  statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? null;

export const cleanLetGo = (
  main: string,
  entry: LetGo,
  login: string,
  defaultBranch: string,
  url: string | null,
): LetGoNews | null => {
  const prs: string[] = [];
  const branches = new Set<string>();
  const worktrees: string[] = [];
  const news = (error: string | null, found: readonly string[]): LetGoNews => ({
    url,
    error,
    prs,
    branches: [...branches],
    worktrees,
    found,
  });
  let found: readonly string[] = [];
  try {
    for (const pr of lostPrs(entry, login, prsBackTo(entry.createdMs, FIRST_LIMIT))) {
      if (prClosed(pr, entry.issue)) {
        prs.push(pr.url);
      }
      if (pr.headRefName === defaultBranch) {
        continue;
      }
      if (remoteDeleted(main, pr)) {
        branches.add(pr.headRefName);
      }
      for (const { path } of otherWorktrees(main).filter((w) => w.branch === pr.headRefName)) {
        git(main, ["worktree", "remove", "--force", path]);
        worktrees.push(path);
      }
      if (localDeleted(main, pr)) {
        branches.add(pr.headRefName);
      }
    }
    found = newerWorktrees(
      entry,
      otherWorktrees(main).map(({ path }) => ({ path, mtimeMs: mtimeOf(path) })),
    );
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    keepLetGo(main, { ...entry, error: error.message });
    return error.message === entry.error ? null : news(error.message, []);
  }
  dropLetGo(main, entry);
  return prs.length + branches.size + worktrees.length + found.length > 0
    ? news(null, found)
    : null;
};
