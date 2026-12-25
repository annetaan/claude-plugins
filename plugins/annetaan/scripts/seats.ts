import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { worktreeList } from "./clone.ts";
import { environment, git, run, type RunOptions } from "./command.ts";
import { exists, isDirectory, isFile } from "./fs.ts";
import { includeIgnored } from "./include-copy.ts";
import { tryLock, unlock } from "./lock.ts";
import { SEATS, type Seat } from "./pure/agent-table.ts";
import { splitLines } from "./pure/text.ts";
import { Failure, stop, Stopped, type StatusObject } from "./status.ts";
import { realPath } from "./worktree-paths.ts";

const TAIL = 40;

const seatPath = (wt: string, seat: Seat): string =>
  join(dirname(wt), `seat-${basename(wt)}-${seat}`);

const seatLockPath = (wt: string, where: string, seat: Seat): string => {
  const common = git(where, ["rev-parse", "--git-common-dir"]).trim();
  return join(
    isAbsolute(common) ? common : join(where, common),
    `seat-${basename(wt)}-${seat}.lockdir`,
  );
};

const nearestCloneDir = (wt: string): string | null => {
  let where = wt;
  while (!isDirectory(where)) {
    const parent = dirname(where);
    if (parent === where) {
      return null;
    }
    where = parent;
  }
  return run(["git", "-C", where, "rev-parse", "--git-dir"]).code === 0 ? where : null;
};

const worktreesByPath = (where: string): ReadonlyMap<string, boolean> =>
  new Map(worktreeList(where).map((entry) => [realPath(entry.path), entry.prunable]));

export const requireLiveWorktree = (wt: string): void => {
  const where = nearestCloneDir(wt);
  if (where === null || where !== wt || worktreesByPath(wt).get(realPath(wt)) !== false) {
    stop("unknown", `${wt} is no worktree of a clone`);
  }
};

const snapshot = (wt: string): string => {
  const head = git(wt, ["rev-parse", "HEAD"]).trim();
  const holder = mkdtempSync(
    join(git(wt, ["rev-parse", "--absolute-git-dir"]).trim(), "seat-index-"),
  );
  const indexEnv: RunOptions = { env: environment({ GIT_INDEX_FILE: join(holder, "index") }) };
  let tree: string;
  try {
    git(wt, ["read-tree", "HEAD"], indexEnv);
    const added = run(["git", "-C", wt, "add", "-A"], indexEnv);
    if (added.code !== 0) {
      stop("snapshot", `cannot snapshot ${wt}: ${added.stderr.trim()}`);
    }
    tree = git(wt, ["write-tree"], indexEnv).trim();
  } finally {
    rmSync(holder, { recursive: true, force: true });
  }
  const ident = environment({
    GIT_AUTHOR_NAME: "seat",
    GIT_AUTHOR_EMAIL: "seat@localhost",
    GIT_COMMITTER_NAME: "seat",
    GIT_COMMITTER_EMAIL: "seat@localhost",
    GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z",
    GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
  });
  return git(wt, ["commit-tree", tree, "-p", head, "-m", "seat snapshot"], { env: ident }).trim();
};

const prepare = (wt: string, seat: Seat, snap: string): string => {
  const path = seatPath(wt, seat);
  let known = worktreesByPath(wt).get(realPath(path));
  if (known === true) {
    git(wt, ["worktree", "prune"]);
    known = undefined;
  }
  if (known === false) {
    git(path, ["checkout", "--quiet", "--force", "--detach", snap]);
    git(path, ["clean", "-fd", "--quiet"]);
  } else if (exists(path)) {
    throw new Failure(`${path} exists and is no worktree of this clone`);
  } else {
    git(wt, ["worktree", "add", "--quiet", "--detach", path, snap]);
    includeIgnored(path);
  }
  return path;
};

export const runSeat = (wt: string, seat: Seat, given: string): StatusObject => {
  const probe = realPath(given);
  try {
    requireLiveWorktree(wt);
    const reports = `${realPath(join(wt, "work-reports"))}/`;
    if (!probe.startsWith(reports)) {
      stop("outside", `${probe} is not under ${reports}`);
    }
    const script = join(probe, "run.sh");
    if (!isFile(script)) {
      stop("no-script", `${probe} has no run.sh`);
    }
    const lock = seatLockPath(wt, wt, seat);
    if (!tryLock(lock)) {
      stop("busy", `seat ${seat} is held by another run`);
    }
    try {
      const snap = snapshot(wt);
      const path = prepare(wt, seat, snap);
      const overlay = join(probe, "tree");
      if (isDirectory(overlay)) {
        cpSync(overlay, path, { recursive: true, force: true, verbatimSymlinks: true });
      }
      const result = run(["bash", "-c", 'exec bash "$1" 2>&1', "probe", script], { cwd: path });
      const lines = splitLines(result.stdout);
      return {
        status: "ok",
        seat,
        snapshot: snap,
        exit: result.code,
        lines: lines.length,
        output: lines.slice(-TAIL).join("\n"),
      };
    } finally {
      unlock(lock);
    }
  } catch (error) {
    if (error instanceof Stopped) {
      return error.fields;
    }
    throw error;
  }
};

export const closeSeats = (wt: string): readonly string[] => {
  const where = nearestCloneDir(wt);
  if (where === null) {
    return [];
  }
  const removed: string[] = [];
  for (const seat of SEATS) {
    const path = seatPath(wt, seat);
    const known = worktreesByPath(where).get(realPath(path));
    if (known === undefined) {
      continue;
    }
    if (known) {
      git(where, ["worktree", "prune"]);
    } else {
      git(where, ["worktree", "remove", "--force", path]);
    }
    removed.push(path);
    rmSync(seatLockPath(wt, where, seat), { recursive: true, force: true });
  }
  return removed;
};
