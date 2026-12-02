import { DECISION_WAITS } from "./comment-markers.ts";
import { isoSeconds, MIN_SAMPLE_RUNS } from "./phases.ts";
import { splitLines } from "./text.ts";

export type DecisionWaitEntry = {
  readonly issue: number;
  readonly start: string;
  readonly end: string | null;
};

export type ClosedDecisionWait = {
  readonly parent: number;
  readonly issue: number;
  readonly start: string;
  readonly end: string;
  readonly seconds: number;
};

export type DecisionWaitsSummary = {
  readonly waits: readonly ClosedDecisionWait[];
  readonly open: number;
  readonly count: number;
  readonly projects: number;
  readonly totalSeconds: number;
  readonly medianSeconds: number | null;
  readonly meanSeconds: number | null;
  readonly sampleNote: string | null;
};

export type ContentEdit = { readonly editedAt: string; readonly diff: string | null };

export type ProjectComments = {
  readonly number: number;
  readonly comments: readonly { readonly body: string }[];
};

const STAMP = String.raw`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z`;

const ENTRY_RE = new RegExp(`^- #([1-9][0-9]*) (${STAMP})\\.\\.(${STAMP})?$`, "u");

const TICKED_RE = /^\s*[-*]\s+\[[xX]\]\s/u;

const validStamp = (stamp: string): boolean => !Number.isNaN(Date.parse(stamp));

export const waitSeconds = (start: string, end: string): number =>
  Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 1000));

export const parseDecisionWaitsComment = (body: string): readonly DecisionWaitEntry[] => {
  if (!body.startsWith(DECISION_WAITS)) {
    return [];
  }
  const entries: DecisionWaitEntry[] = [];
  for (const line of splitLines(body)) {
    const match = ENTRY_RE.exec(line);
    if (match === null) {
      continue;
    }
    const start = match[2] ?? "";
    const end = match[3] ?? null;
    if (
      !validStamp(start) ||
      (end !== null && (!validStamp(end) || Date.parse(end) < Date.parse(start)))
    ) {
      continue;
    }
    entries.push({ issue: Number.parseInt(match[1] ?? "", 10), start, end });
  }
  return entries;
};

export const renderDecisionWaitsComment = (entries: readonly DecisionWaitEntry[]): string =>
  `${DECISION_WAITS}\n\n${entries
    .map((entry) => `- #${entry.issue} ${entry.start}..${entry.end ?? ""}\n`)
    .join("")}`;

export const startDecisionWait = (
  entries: readonly DecisionWaitEntry[],
  issue: number,
  now: string,
): readonly DecisionWaitEntry[] =>
  entries.some((entry) => entry.issue === issue && entry.end === null)
    ? entries
    : [...entries, { issue, start: now, end: null }];

export const endDecisionWait = (
  entries: readonly DecisionWaitEntry[],
  issue: number,
  tickedAt: string,
): readonly DecisionWaitEntry[] => {
  const k = entries.findLastIndex((entry) => entry.issue === issue && entry.end === null);
  const open = entries[k];
  if (open === undefined) {
    return entries;
  }
  const end = Date.parse(tickedAt) < Date.parse(open.start) ? open.start : tickedAt;
  return entries.with(k, { ...open, end });
};

const HEADING_RE = /^#{1,6}\s/u;

const tickedBoxes = (body: string): ReadonlyMap<string, number> => {
  const boxes = new Map<string, number>();
  let heading = "";
  for (const line of splitLines(body)) {
    if (HEADING_RE.test(line)) {
      heading = line.trim();
    } else if (TICKED_RE.test(line)) {
      const key = `${heading}\n${line.trim()}`;
      boxes.set(key, (boxes.get(key) ?? 0) + 1);
    }
  }
  return boxes;
};

const addsTick = (
  before: ReadonlyMap<string, number>,
  now: ReadonlyMap<string, number>,
): boolean => {
  for (const [key, count] of now) {
    if (count > (before.get(key) ?? 0)) {
      return true;
    }
  }
  return false;
};

export const tickTimeFromEdits = (
  edits: readonly ContentEdit[],
  after: string,
  fallback: string,
): string => {
  const revisions = edits
    .filter((edit): edit is ContentEdit & { readonly diff: string } => edit.diff !== null)
    .toSorted((a, b) => Date.parse(a.editedAt) - Date.parse(b.editedAt));
  let before: ReadonlyMap<string, number> = new Map();
  let found: string | null = null;
  for (const revision of revisions) {
    const now = tickedBoxes(revision.diff);
    if (Date.parse(revision.editedAt) >= Date.parse(after) && addsTick(before, now)) {
      found = revision.editedAt;
    }
    before = now;
  }
  return found === null ? fallback : isoSeconds(new Date(found));
};

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
};

const waitsNote = (count: number): string | null =>
  count <= MIN_SAMPLE_RUNS
    ? `only ${count} wait${count === 1 ? "" : "s"}; ten waits is not enough to compare two designs`
    : null;

const order = (a: ClosedDecisionWait, b: ClosedDecisionWait): number =>
  a.end.localeCompare(b.end) || a.parent - b.parent || a.issue - b.issue;

export const summarizeDecisionWaits = (
  projects: readonly ProjectComments[],
  since: string | null,
): DecisionWaitsSummary => {
  const waits: ClosedDecisionWait[] = [];
  let open = 0;
  for (const project of projects) {
    for (const comment of project.comments) {
      for (const entry of parseDecisionWaitsComment(comment.body)) {
        if (entry.end === null) {
          open += 1;
        } else if (since === null || entry.end.slice(0, 10) > since) {
          waits.push({
            parent: project.number,
            issue: entry.issue,
            start: entry.start,
            end: entry.end,
            seconds: waitSeconds(entry.start, entry.end),
          });
        }
      }
    }
  }
  const sorted = waits.toSorted(order);
  const count = sorted.length;
  const totalSeconds = sorted.reduce((sum, wait) => sum + wait.seconds, 0);
  return {
    waits: sorted,
    open,
    count,
    projects: new Set(sorted.map((wait) => wait.parent)).size,
    totalSeconds,
    medianSeconds: count === 0 ? null : median(sorted.map((wait) => wait.seconds)),
    meanSeconds: count === 0 ? null : Math.round(totalSeconds / count),
    sampleNote: waitsNote(count),
  };
};
