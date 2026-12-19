import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkedOutIn, hasBranch, isAncestor, listed, revParse } from "../../../scripts/clone.ts";
import { git, run } from "../../../scripts/command.ts";
import { closeSeats } from "../../../scripts/flow.ts";
import { runOk } from "../../../scripts/open-issues.ts";
import { DRIVE_MARKER } from "../../../scripts/pure/comment-markers.ts";
import { Failure } from "../../../scripts/status.ts";
import { listedNames, markOf, removeWorktree, WORKTREES } from "../../../scripts/worktrees.ts";
import { ownBranch, sameRun, worktreePrefix, type LetGo, type Owned } from "./pure/let-go.ts";
import type { LetGoNews } from "./pure/report.ts";

const fileOf = (main: string): string =>
  join(
    git(main, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim(),
    "annetaan-let-go.json",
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

const ownedOf = (main: string, entry: LetGo, defaultBranch: string): readonly Owned[] =>
  listedNames(main, worktreePrefix(entry))
    .map((name) => join(main, WORKTREES, name))
    .filter((path) => listed(main, path) === false)
    .flatMap((path) => {
      const mark = markOf(path);
      if (mark === null || mark.terminal !== entry.terminal || mark.at < entry.createdMs) {
        return [];
      }
      const head = run(["git", "-C", path, "symbolic-ref", "--quiet", "--short", "HEAD"]);
      return [
        {
          path,
          branch: ownBranch(head.code === 0 ? head.stdout.trim() : mark.branch, defaultBranch),
          tip: revParse(path, "HEAD"),
        },
      ];
    });

type OpenPr = {
  readonly number: number;
  readonly url: string;
  readonly headRefOid: string;
  readonly isCrossRepository: boolean;
};

const prsClosed = (main: string, issue: number, branch: string, tip: string): readonly string[] =>
  (
    JSON.parse(
      runOk([
        "gh",
        "pr",
        "list",
        "--head",
        branch,
        "--state",
        "open",
        "--json",
        "number,url,headRefOid,isCrossRepository",
      ]),
    ) as readonly OpenPr[]
  )
    .filter((pr) => !pr.isCrossRepository && isAncestor(main, pr.headRefOid, tip))
    .map((pr) => {
      runOk([
        "gh",
        "pr",
        "close",
        String(pr.number),
        "--comment",
        `${DRIVE_MARKER} Closed: another machine runs #${issue} now.`,
      ]);
      return pr.url;
    });

const remoteDeleted = (main: string, branch: string, tip: string): boolean => {
  const ref = `refs/heads/${branch}`;
  const sha = git(main, ["ls-remote", "--heads", "origin", ref]).split("\t")[0] ?? "";
  if (sha === "" || !isAncestor(main, sha, tip)) {
    return false;
  }
  git(main, ["push", "--quiet", `--force-with-lease=${ref}:${sha}`, "origin", `:${ref}`]);
  return true;
};

const worktreeRemoved = (main: string, path: string): boolean => {
  if (listed(main, path) === null) {
    closeSeats(path);
    return false;
  }
  const { errors } = removeWorktree(main, path, true);
  if (errors.length > 0) {
    throw new Failure(errors.map((error) => error.message).join("; "));
  }
  return true;
};

const localDeleted = (main: string, branch: string, tip: string): boolean => {
  if (
    !hasBranch(main, branch) ||
    checkedOutIn(main, branch) !== null ||
    !isAncestor(main, `refs/heads/${branch}`, tip)
  ) {
    return false;
  }
  git(main, ["branch", "--quiet", "-D", branch]);
  return true;
};

export const cleanLetGo = (
  main: string,
  entry: LetGo,
  defaultBranch: string,
  url: string | null,
): LetGoNews | null => {
  const prs: string[] = [];
  const branches = new Set<string>();
  const worktrees: string[] = [];
  const news = (error: string | null): LetGoNews => ({
    url,
    error,
    prs,
    branches: [...branches],
    worktrees,
  });
  let current = entry;
  try {
    const owned = entry.owned ?? ownedOf(main, entry, defaultBranch);
    if (entry.owned === null) {
      current = { ...entry, owned };
      keepLetGo(main, current);
    }
    for (const { path, branch, tip } of owned) {
      if (branch !== null) {
        prs.push(...prsClosed(main, entry.issue, branch, tip));
        if (remoteDeleted(main, branch, tip)) {
          branches.add(branch);
        }
      }
      if (worktreeRemoved(main, path)) {
        worktrees.push(path);
      }
      if (branch !== null && localDeleted(main, branch, tip)) {
        branches.add(branch);
      }
    }
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    keepLetGo(main, { ...current, error: error.message });
    return error.message === entry.error ? null : news(error.message);
  }
  dropLetGo(main, current);
  return prs.length + branches.size + worktrees.length > 0 ? news(null) : null;
};
