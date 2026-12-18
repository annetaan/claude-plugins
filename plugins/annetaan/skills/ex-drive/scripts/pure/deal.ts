import type { Start } from "./herdr.ts";
import type { DepsPhase } from "./pick.ts";

export type Weekly = {
  readonly usedPercent: number;
  readonly resetsAtMs: number;
  readonly keep: number;
  readonly readAtMs: number;
};

const HOUR_MS = 3_600_000;

export const spareOf = (weekly: Weekly): number =>
  (100 - weekly.keep - weekly.usedPercent) /
  Math.max(1, (weekly.resetsAtMs - weekly.readAtMs) / HOUR_MS);

export type Member = {
  readonly login: string;
  readonly free: number;
  readonly weekly: Weekly | null;
};

export type RunStart = Exclude<Start, { readonly kind: "deps" }>;

export type LeftIssue = { readonly issue: number; readonly url: string } & (
  | { readonly why: "order"; readonly to: string }
  | { readonly why: "reading"; readonly of: readonly string[] }
);

export type Deal = {
  readonly starts: readonly RunStart[];
  readonly left: readonly LeftIssue[];
  readonly passed: ReadonlyMap<number, number>;
};

export const READING_FRESH_MS = 10 * 60_000;

export const PASSED_LIMIT_MS = 15 * 60_000;

const isFresh = (weekly: Weekly | null, nowMs: number): weekly is Weekly =>
  weekly !== null && nowMs - weekly.readAtMs <= READING_FRESH_MS;

export const needsReading = (
  free: number,
  deps: DepsPhase,
  weekly: Weekly | null,
  heldUntil: string | null,
  nowMs: number,
): boolean => free > 0 && deps === "going" && heldUntil === null && !isFresh(weekly, nowMs);

type Read = Member & { readonly weekly: Weekly };

const byMostSpare = (a: Read, b: Read): number => {
  const [loginA, loginB] = [a.login.toLowerCase(), b.login.toLowerCase()];
  return spareOf(b.weekly) - spareOf(a.weekly) || (loginA < loginB ? -1 : loginA > loginB ? 1 : 0);
};

const seatsOf = (members: readonly Read[]): readonly string[] =>
  members
    .toSorted(byMostSpare)
    .flatMap((member) => Array.from({ length: member.free }, () => member.login));

export const dealt = (
  shared: readonly RunStart[],
  self: Read,
  others: readonly Member[],
  passed: ReadonlyMap<number, number>,
  nowMs: number,
): Deal => {
  const isOverdue = (start: RunStart): boolean => {
    const since = passed.get(start.issue);
    return since !== undefined && nowMs - since >= PASSED_LIMIT_MS;
  };
  const overdue = shared.filter(isOverdue).slice(0, self.free);
  const rest = shared.filter((start) => !overdue.includes(start));
  const read = others.flatMap((member) =>
    isFresh(member.weekly, nowMs) ? [{ ...member, weekly: member.weekly }] : [],
  );
  const unread = others.filter((member) => !isFresh(member.weekly, nowMs));
  const seats = seatsOf([self, ...read]);
  const memberOf = new Map(shared.map((start, i) => [start.issue, seats[i]]));
  const own =
    unread.length > 0 ? [] : rest.filter((start) => memberOf.get(start.issue) === self.login);
  const starts = [...overdue, ...own].slice(0, self.free);
  const left = rest.flatMap(({ issue, url }): readonly LeftIssue[] => {
    if (unread.length > 0) {
      return [{ issue, url, why: "reading", of: unread.map((member) => member.login) }];
    }
    const to = memberOf.get(issue);
    return to === undefined || to === self.login ? [] : [{ issue, url, why: "order", to }];
  });
  const started = new Set(starts.map((start) => start.issue));
  return {
    starts,
    left,
    passed: new Map([
      ...left.map(({ issue }) => [issue, nowMs] as const),
      ...[...passed].filter(([issue]: readonly [number, number]) => !started.has(issue)),
    ]),
  };
};
