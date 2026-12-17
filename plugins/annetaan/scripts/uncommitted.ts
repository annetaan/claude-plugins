import { lstatSync, type Stats } from "node:fs";
import { join } from "node:path";
import { git, run } from "./command.ts";
import {
  heldBy,
  sameFile,
  statusEntries,
  treeFiles,
  type FileAt,
  type StatusEntry,
} from "./pure/uncommitted.ts";

export type Uncommitted = {
  readonly settled: readonly string[];
  readonly lost: readonly string[];
};

const statOf = (path: string): Stats | null => {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
};

const workingFile = (wt: string, path: string, trackedMode: string | null): FileAt => {
  const stat = statOf(join(wt, path));
  if (stat === null || !stat.isFile()) {
    return null;
  }
  const hashed = run(["git", "-C", wt, "hash-object", "-w", "--", path]);
  const mode = trackedMode ?? ((stat.mode & 0o100) === 0 ? "100644" : "100755");
  return hashed.code === 0 ? { mode, blob: hashed.stdout.trim() } : null;
};

const mergesInto = (wt: string, ours: string, base: string, version: string): boolean => {
  const merged = run(["git", "-C", wt, "merge-file", "--object-id", "-q", ours, base, version]);
  return merged.code === 0 && merged.stdout.trim() === ours;
};

const holds = (wt: string, base: FileAt, ours: FileAt, version: FileAt): boolean => {
  const verdict = heldBy(base, ours, version);
  return verdict === "merge" && base !== null && ours !== null && version !== null
    ? mergesInto(wt, ours.blob, base.blob, version.blob)
    : verdict === "held";
};

const isSettled = (wt: string, entry: StatusEntry, ours: FileAt): boolean => {
  switch (entry.kind) {
    case "other":
      return false;
    case "untracked":
      return ours !== null && sameFile(workingFile(wt, entry.path, null), ours);
    case "tracked": {
      if (!holds(wt, entry.base, ours, entry.index)) {
        return false;
      }
      if (entry.workingIsIndex) {
        return true;
      }
      if (entry.workingMode === null) {
        return holds(wt, entry.base, ours, null);
      }
      const working = workingFile(wt, entry.path, entry.workingMode);
      return working !== null && holds(wt, entry.base, ours, working);
    }
  }
};

export const uncommittedIn = (wt: string, target: string | null): Uncommitted => {
  const entries = statusEntries(
    git(wt, [
      "status",
      "--porcelain=v2",
      "-z",
      "--untracked-files=all",
      "--no-renames",
      "--no-show-stash",
    ]),
  );
  if (target === null || entries.length === 0) {
    return { settled: [], lost: entries.map((entry) => entry.line) };
  }
  const files = treeFiles(git(wt, ["ls-tree", "-r", "-z", target]));
  const lost = entries.filter((entry) => !isSettled(wt, entry, files.get(entry.path) ?? null));
  const lostPaths = new Set(lost.map((entry) => entry.path));
  const paths = new Set(entries.map((entry) => entry.path));
  return {
    settled: [...paths].filter((path) => !lostPaths.has(path)),
    lost: lost.map((entry) => entry.line),
  };
};
