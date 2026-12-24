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
  readonly missingSkills: readonly string[];
};

export type RunStart = Exclude<Start, { readonly kind: "deps" }>;

export type LeftIssue = { readonly issue: number; readonly url: string; readonly to: string };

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

const seatsOf = (members: readonly Read[]): readonly Read[] =>
  members
    .toSorted(byMostSpare)
    .flatMap((member) => Array.from({ length: member.free }, () => member));

const seated = (
  shared: readonly RunStart[],
  members: readonly Read[],
): ReadonlyMap<number, string> => {
  const memberOf = new Map<number, string>();
  let seats = seatsOf(members);
  for (const { issue, skill } of shared) {
    const at = seats.findIndex(({ missingSkills }) => !missingSkills.includes(skill));
    const seat = seats[at];
    if (seat !== undefined) {
      memberOf.set(issue, seat.login);
      seats = seats.toSpliced(at, 1);
    }
  }
  return memberOf;
};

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
  const memberOf = seated(shared, [self, ...read]);
  const own = rest.filter((start) => memberOf.get(start.issue) === self.login);
  const starts = [...overdue, ...own].slice(0, self.free);
  const left = rest.flatMap(({ issue, url }): readonly LeftIssue[] => {
    const to = memberOf.get(issue);
    return to === undefined || to === self.login ? [] : [{ issue, url, to }];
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
