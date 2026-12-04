import { splitLines } from "./text.ts";

export type LineRange = readonly [number, number];

export type FileRanges = { readonly old: readonly LineRange[]; readonly new: readonly LineRange[] };

export type FileDiffRanges = Readonly<Record<string, FileRanges>>;

export type PrSignalInput = {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly mergedAt: string;
  readonly mergeCommitOid: string | null;
  readonly mergeCommitMessage: string | null;
  readonly headRefName: string;
  readonly labels: readonly string[];
  readonly diff: FileDiffRanges | null;
};

export type PrSignal = {
  readonly reverted: boolean;
  readonly revertedBy: number | null;
  readonly fixWithin14d: boolean;
  readonly fixedBy: number | null;
  readonly laterFixes: readonly LaterFix[];
};

export type LaterFix = { readonly pr: number; readonly files: readonly string[] };

export const FIX_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;

const unquoted = (path: string): string =>
  path.length >= 2 && path.startsWith('"') && path.endsWith('"') ? path.slice(1, -1) : path;

const sidePath = (line: string, prefix: string): string | null => {
  const rest = unquoted(line.slice(4));
  return rest.startsWith(prefix) ? rest.slice(prefix.length) : null;
};

const range = (start: string, count: string | undefined): LineRange | null => {
  const from = Number.parseInt(start, 10);
  const size = count === undefined ? 1 : Number.parseInt(count, 10);
  return size > 0 ? [from, from + size - 1] : null;
};

const VERSION_LINE = /^[-+]\s*"version"\s*:\s*"[^"]*",?\s*$/u;

type Hunk = {
  readonly path: string;
  readonly before: LineRange | null;
  readonly after: LineRange | null;
  versionOnly: boolean;
  changed: number;
};

export const parseUnifiedZeroDiff = (diff: string): FileDiffRanges => {
  const hunks: Hunk[] = [];
  let inHeader = false;
  let oldPath: string | null = null;
  let path: string | null = null;
  let current: Hunk | null = null;
  for (const line of splitLines(diff)) {
    const hunk = HUNK.exec(line);
    if (line.startsWith("diff --git ")) {
      inHeader = true;
      oldPath = null;
      path = null;
      current = null;
    } else if (inHeader && line.startsWith("--- ")) {
      oldPath = sidePath(line, "a/");
    } else if (inHeader && line.startsWith("+++ ")) {
      path = sidePath(line, "b/") ?? oldPath;
    } else if (hunk !== null && path !== null) {
      inHeader = false;
      current = {
        path,
        before: range(hunk[1] ?? "0", hunk[2]),
        after: range(hunk[3] ?? "0", hunk[4]),
        versionOnly: true,
        changed: 0,
      };
      hunks.push(current);
    } else if (current !== null && (line.startsWith("-") || line.startsWith("+"))) {
      current.versionOnly &&= VERSION_LINE.test(line);
      current.changed += 1;
    }
  }
  const files: Record<string, { old: LineRange[]; new: LineRange[] }> = {};
  for (const one of hunks) {
    if (one.versionOnly && one.changed > 0) {
      continue;
    }
    const file = files[one.path] ?? { old: [], new: [] };
    files[one.path] = file;
    if (one.before !== null) {
      file.old.push(one.before);
    }
    if (one.after !== null) {
      file.new.push(one.after);
    }
  }
  return files;
};

export const rangesOverlap = (a: readonly LineRange[], b: readonly LineRange[]): boolean =>
  a.some(([a0, a1]) => b.some(([b0, b1]) => a0 <= b1 && b0 <= a1));

export const diffTouchesSameLines = (earlier: FileDiffRanges, later: FileDiffRanges): boolean =>
  Object.keys(earlier).some((path) => {
    const before = earlier[path];
    const after = later[path];
    return before !== undefined && after !== undefined && rangesOverlap(before.new, after.old);
  });

const REVERTS_COMMIT = /This reverts commit ([0-9a-f]{7,40})/giu;

const revertsCommit = (message: string, oid: string): boolean => {
  const full = oid.toLowerCase();
  for (const found of message.matchAll(REVERTS_COMMIT)) {
    if (full.startsWith((found[1] ?? "").toLowerCase())) {
      return true;
    }
  }
  return false;
};

export const isRevertOf = (later: PrSignalInput, earlier: PrSignalInput): boolean => {
  if (Date.parse(later.mergedAt) <= Date.parse(earlier.mergedAt)) {
    return false;
  }
  const reverts = new RegExp(
    String.raw`Reverts\s+(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#${earlier.number}(?!\d)`,
    "iu",
  );
  if (reverts.test(later.body)) {
    return true;
  }
  const title = earlier.title.trim();
  if (title !== "") {
    const said = later.title.trim().toLowerCase();
    if (said === `revert "${title}"`.toLowerCase() || said === `revert ${title}`.toLowerCase()) {
      return true;
    }
  }
  return (
    earlier.mergeCommitOid !== null &&
    /^[0-9a-f]{7,}$/iu.test(earlier.mergeCommitOid) &&
    later.mergeCommitMessage !== null &&
    revertsCommit(later.mergeCommitMessage, earlier.mergeCommitOid)
  );
};

const FIX_LABELS: ReadonlySet<string> = new Set(["bug", "fix"]);

const FIX_BRANCH = /^(?:fix|bugfix|hotfix)\//iu;

const FIX_TITLE = /^\s*(?:fix(?:es|ed|ing)?|bug(?:fix)?|hotfix)\b/iu;

export const isFixPr = (pr: PrSignalInput): boolean =>
  pr.labels.some((label) => FIX_LABELS.has(label.toLowerCase())) ||
  FIX_BRANCH.test(pr.headRefName) ||
  FIX_TITLE.test(pr.title);

const mergedOrder = (a: PrSignalInput, b: PrSignalInput): number =>
  Date.parse(a.mergedAt) - Date.parse(b.mergedAt) || a.number - b.number;

const fixWithinWindow = (later: PrSignalInput, earlier: PrSignalInput): boolean =>
  Date.parse(later.mergedAt) - Date.parse(earlier.mergedAt) <= FIX_WINDOW_MS &&
  !isRevertOf(later, earlier) &&
  isFixPr(later);

const fixes = (later: PrSignalInput, earlier: PrSignalInput): boolean =>
  fixWithinWindow(later, earlier) &&
  earlier.diff !== null &&
  later.diff !== null &&
  diffTouchesSameLines(earlier.diff, later.diff);

export const detectPrSignals = (prs: readonly PrSignalInput[]): ReadonlyMap<number, PrSignal> => {
  const sorted = prs.toSorted(mergedOrder);
  const signals = new Map<number, PrSignal>();
  for (const earlier of sorted) {
    const later = sorted.filter((pr) => Date.parse(pr.mergedAt) > Date.parse(earlier.mergedAt));
    const revertedBy = later.find((pr) => isRevertOf(pr, earlier))?.number ?? null;
    const fixedBy = later.find((pr) => fixes(pr, earlier))?.number ?? null;
    const laterFixes = later.flatMap((pr) =>
      pr.diff !== null && fixWithinWindow(pr, earlier)
        ? [{ pr: pr.number, files: Object.keys(pr.diff) }]
        : [],
    );
    signals.set(earlier.number, {
      reverted: revertedBy !== null,
      revertedBy,
      fixWithin14d: fixedBy !== null,
      fixedBy,
      laterFixes,
    });
  }
  return signals;
};
