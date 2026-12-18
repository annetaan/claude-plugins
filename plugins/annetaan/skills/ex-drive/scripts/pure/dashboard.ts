import {
  DRIVE_HEARTBEAT_PREFIX,
  DRIVE_LOCK_PREFIX,
} from "../../../../scripts/pure/comment-markers.ts";
import { spareOf, type Member, type Weekly } from "./deal.ts";
import type { Kind } from "./herdr.ts";
import type { OpenIssue, Wait } from "./pick.ts";

export const LOCK_TTL_MS = 30 * 60_000;

export const HEARTBEAT_STALE_MS = 15 * 60_000;

export const MERGED_WINDOW_MS = 24 * 60 * 60_000;

export type DashboardComment = {
  readonly id: number;
  readonly login: string;
  readonly body: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
};

export type KeptDashboard = { readonly keep: number; readonly close: readonly number[] };

export type DashboardResolution =
  | KeptDashboard
  | { readonly action: "reopen"; readonly number: number }
  | { readonly action: "create" };

export const lowestKept = (one: number, others: readonly number[]): KeptDashboard => {
  const keep = Math.min(one, ...others);
  const rest = new Set([one, ...others].filter((n) => n !== keep));
  return { keep, close: [...rest].toSorted((a, b) => a - b) };
};

export const resolveDashboard = (
  openNumbers: readonly number[],
  closedNumbers: readonly number[],
): DashboardResolution => {
  const [first, ...others] = openNumbers;
  if (first !== undefined) {
    return lowestKept(first, others);
  }
  return closedNumbers.length > 0
    ? { action: "reopen", number: Math.min(...closedNumbers) }
    : { action: "create" };
};

export type LockComment = {
  readonly id: number;
  readonly login: string;
  readonly updatedAtMs: number;
  readonly expired: boolean;
};

export type LockState = {
  readonly holder: string | null;
  readonly holderCommentId: number | null;
  readonly expiredIds: readonly number[];
  readonly ownExtraIds: readonly number[];
};

export const parseLockComments = (
  comments: readonly DashboardComment[],
  nowMs: number,
  ttlMs: number,
): readonly LockComment[] =>
  comments
    .filter((comment) => comment.body.startsWith(DRIVE_LOCK_PREFIX))
    .map((comment) => ({
      id: comment.id,
      login: comment.login,
      updatedAtMs: comment.updatedAtMs,
      expired: nowMs - comment.updatedAtMs >= ttlMs,
    }));

export const renderLockBody = (login: string, updatedAtIso: string): string =>
  `${DRIVE_LOCK_PREFIX}${login} (updated ${updatedAtIso})`;

export const lockStateOf = (locks: readonly LockComment[], selfLogin: string): LockState => {
  const live = locks.filter((lock) => !lock.expired).toSorted((a, b) => a.id - b.id);
  const holder = live[0] ?? null;
  const self = selfLogin.toLowerCase();
  return {
    holder: holder?.login ?? null,
    holderCommentId: holder?.id ?? null,
    expiredIds: locks.filter((lock) => lock.expired).map((lock) => lock.id),
    ownExtraIds: live
      .filter((lock) => lock !== holder && lock.login.toLowerCase() === self)
      .map((lock) => lock.id),
  };
};

export type Takeover = { readonly issue: number; readonly from: readonly string[] };

export type Announcement =
  | { readonly kind: "taking-over"; readonly issue: number; readonly from: readonly string[] }
  | { readonly kind: "giving-back"; readonly issue: number };

export type MachineHeartbeat = {
  readonly commentId: number;
  readonly login: string;
  readonly updatedAtMs: number;
  readonly stale: boolean;
  readonly free: number;
  readonly heldUntil: string | null;
  readonly weekly: Weekly | null;
  readonly issues: readonly number[];
  readonly passed: ReadonlyMap<number, number>;
  readonly takingOver: Takeover | null;
  readonly givingBack: number | null;
};

export type HeartbeatInput = {
  readonly login: string;
  readonly runs: number;
  readonly free: number;
  readonly heldUntil: string | null;
  readonly weekly: Weekly | null;
  readonly going: readonly {
    readonly kind: Kind;
    readonly issue: number | null;
    readonly url: string | null;
  }[];
  readonly issues: readonly number[];
  readonly passed: ReadonlyMap<number, number>;
  readonly updatedAtIso: string;
};

const ISSUES_LINE = "Issues: ";

const TAKING_OVER_LINE = "Taking over: ";

const TAKING_OVER = /^Taking over: #([1-9]\d*) from (.+)$/mu;

const GIVING_BACK_LINE = "Giving back: ";

const GIVING_BACK = /^Giving back: #([1-9]\d*)$/mu;

const UPDATED_LINE = "Updated: ";

const issuesOf = (body: string): readonly number[] => {
  const line = body.split("\n").find((l) => l.startsWith(ISSUES_LINE)) ?? "";
  return [...new Set([...line.matchAll(/#([1-9][0-9]*)/gu)].map((m) => Number(m[1])))].toSorted(
    (a, b) => a - b,
  );
};

const FREE_LINE = /^Runs: \d+ going, (\d+) of \d+ free$/mu;

const HELD_LINE = /^Runs: \d+ going, held until (\S+)$/mu;

const WEEKLY_LINE =
  /^Weekly: used (\d+)%, resets (\d{4}-\d{2}-\d{2}T[\d:.]+Z), keep (\d+), spare -?\d+\.\d{2}%\/h \(read (\d{4}-\d{2}-\d{2}T[\d:.]+Z)\)$/mu;

const PASSED_LINE = /^Left to others: .*$/mu;

const PASSED_ISSUE = /#([1-9]\d*) \(since (\d{4}-\d{2}-\d{2}T[\d:.]+Z)\)/gu;

const weeklyOf = (body: string): Weekly | null => {
  const [, used, resetsAt, keep, readAt] = WEEKLY_LINE.exec(body) ?? [];
  return used === undefined || resetsAt === undefined || keep === undefined || readAt === undefined
    ? null
    : {
        usedPercent: Number(used),
        resetsAtMs: Date.parse(resetsAt),
        keep: Number(keep),
        readAtMs: Date.parse(readAt),
      };
};

const passedOf = (body: string): ReadonlyMap<number, number> =>
  new Map(
    [...(PASSED_LINE.exec(body)?.[0] ?? "").matchAll(PASSED_ISSUE)].map(([, issue, since]) => [
      Number(issue),
      Date.parse(since ?? ""),
    ]),
  );

const takingOverOf = (body: string): Takeover | null => {
  const [, issue, from] = TAKING_OVER.exec(body) ?? [];
  return issue === undefined || from === undefined
    ? null
    : { issue: Number(issue), from: from.split(", ") };
};

const givingBackOf = (body: string): number | null => {
  const [, issue] = GIVING_BACK.exec(body) ?? [];
  return issue === undefined ? null : Number(issue);
};

export const parseHeartbeats = (
  comments: readonly DashboardComment[],
  nowMs: number,
  staleMs: number,
): readonly MachineHeartbeat[] =>
  comments
    .filter((comment) => comment.body.startsWith(DRIVE_HEARTBEAT_PREFIX))
    .map((comment) => ({
      commentId: comment.id,
      login: comment.login,
      updatedAtMs: comment.updatedAtMs,
      stale: nowMs - comment.updatedAtMs >= staleMs,
      free: Number(FREE_LINE.exec(comment.body)?.[1] ?? 0),
      heldUntil: HELD_LINE.exec(comment.body)?.[1] ?? null,
      weekly: weeklyOf(comment.body),
      issues: issuesOf(comment.body),
      passed: passedOf(comment.body),
      takingOver: takingOverOf(comment.body),
      givingBack: givingBackOf(comment.body),
    }));

const announcementLine = (announcement: Announcement): string =>
  announcement.kind === "taking-over"
    ? `${TAKING_OVER_LINE}#${announcement.issue} from ${announcement.from.join(", ")}`
    : `${GIVING_BACK_LINE}#${announcement.issue}`;

export const heartbeatAt = (
  body: string,
  updatedAtIso: string,
  announcement: Announcement | null,
): string =>
  body
    .split("\n")
    .filter((line) => !line.startsWith(TAKING_OVER_LINE) && !line.startsWith(GIVING_BACK_LINE))
    .flatMap((line) => {
      if (line.startsWith(UPDATED_LINE)) {
        return [`${UPDATED_LINE}${updatedAtIso}`];
      }
      return line.startsWith(ISSUES_LINE) && announcement !== null
        ? [line, announcementLine(announcement)]
        : [line];
    })
    .join("\n");

export const othersOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): readonly Member[] =>
  heartbeats
    .filter((hb) => hb.login.toLowerCase() !== selfLogin.toLowerCase() && !hb.stale && hb.free > 0)
    .map(({ login, free, weekly }) => ({ login, free, weekly }));

const takeableIssuesOf = (heartbeat: MachineHeartbeat): readonly number[] =>
  heartbeat.issues.filter((n) => n !== heartbeat.givingBack);

export const deadTakeoverIssuesOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): ReadonlyMap<number, ReadonlySet<string>> => {
  const self = selfLogin.toLowerCase();
  const dead = heartbeats.filter((hb) => hb.stale && hb.login.toLowerCase() !== self);
  const numbers = [...new Set(dead.flatMap(takeableIssuesOf))];
  return new Map(
    numbers.map((n) => [
      n,
      new Set(
        dead.filter((hb) => takeableIssuesOf(hb).includes(n)).map((hb) => hb.login.toLowerCase()),
      ),
    ]),
  );
};

export const contestedIssuesOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): ReadonlyMap<number, ReadonlySet<string>> => {
  const self = selfLogin.toLowerCase();
  const takeovers = heartbeats.flatMap((hb) =>
    hb.takingOver === null || hb.login.toLowerCase() === self ? [] : [hb.takingOver],
  );
  return new Map(
    takeovers.map(({ issue }) => [
      issue,
      new Set(
        takeovers
          .filter((takeover) => takeover.issue === issue)
          .flatMap((takeover) => takeover.from.map((login) => login.toLowerCase())),
      ),
    ]),
  );
};

export const ownHeartbeatIssuesOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): ReadonlySet<number> =>
  new Set(
    heartbeats
      .filter((hb) => hb.login.toLowerCase() === selfLogin.toLowerCase())
      .toSorted((a, b) => a.commentId - b.commentId)
      .at(0)?.issues ?? [],
  );

const isoOf = (ms: number): string => new Date(ms).toISOString();

export const renderHeartbeat = (input: HeartbeatInput): string =>
  [
    `${DRIVE_HEARTBEAT_PREFIX}${input.login}`,
    input.heldUntil === null
      ? `Runs: ${input.going.length} going, ${input.free} of ${input.runs} free`
      : `Runs: ${input.going.length} going, held until ${input.heldUntil}`,
    input.weekly === null
      ? "Weekly: not read"
      : `Weekly: used ${input.weekly.usedPercent}%, resets ${isoOf(input.weekly.resetsAtMs)}, keep ${input.weekly.keep}, spare ${spareOf(input.weekly).toFixed(2)}%/h (read ${isoOf(input.weekly.readAtMs)})`,
    input.issues.length === 0
      ? `${ISSUES_LINE}none`
      : `${ISSUES_LINE}${input.issues.map((n) => `#${n}`).join(", ")}`,
    ...(input.passed.size === 0
      ? []
      : [
          `Left to others: ${[...input.passed]
            .toSorted((a: readonly [number, number], b: readonly [number, number]) => a[0] - b[0])
            .map(
              ([issue, sinceMs]: readonly [number, number]) =>
                `#${issue} (since ${isoOf(sinceMs)})`,
            )
            .join(", ")}`,
        ]),
    ...input.going.map((run) =>
      run.kind === "deps" ? "- ex-deps" : `- ${run.kind} #${run.issue ?? ""} ${run.url ?? ""}`,
    ),
    `${UPDATED_LINE}${input.updatedAtIso}`,
  ].join("\n");

export type MergedPr = { readonly number: number; readonly title: string; readonly url: string };

export type DashboardSnapshot = {
  readonly working: readonly {
    readonly number: number;
    readonly title: string;
    readonly url: string;
    readonly assignees: readonly string[];
  }[];
  readonly waits: readonly {
    readonly label: string;
    readonly url: string;
    readonly detail: string;
  }[];
  readonly merged: readonly MergedPr[];
};

export const snapshotOf = (
  issues: readonly OpenIssue[],
  waits: readonly Wait[],
  merged: readonly MergedPr[],
): DashboardSnapshot => {
  const byNumber = issues.toSorted((a, b) => a.number - b.number);
  const holdUrls = new Set(waits.flatMap((w) => (w.why === "hold" ? [w.url] : [])));
  return {
    working: byNumber
      .filter((issue) => issue.assignees.length > 0)
      .map((issue) => ({
        number: issue.number,
        title: issue.title,
        url: issue.url,
        assignees: issue.assignees,
      })),
    waits: [
      ...waits.flatMap((w) => {
        switch (w.why) {
          case "hold":
            return [{ label: "hold", url: w.url, detail: `holds back ${w.blocks.join(", ")}` }];
          case "project":
            return [
              {
                label: "project",
                url: w.url,
                detail: `${w.next === "user" ? "waits on you: " : "stopped: "}${w.reason}`,
              },
            ];
          default:
            return [];
        }
      }),
      ...byNumber
        .filter((issue) => issue.labels.includes("ask") && !holdUrls.has(issue.url))
        .map((issue) => ({ label: "ask", url: issue.url, detail: issue.title })),
    ],
    merged,
  };
};

const NONE = ["None."];

export const renderDashboardBody = (snapshot: DashboardSnapshot): string =>
  [
    "This issue shows what the ex-drive drives of this repository work on. The drives keep it current; their comments below are their heartbeats.",
    "",
    "## Working",
    "",
    ...(snapshot.working.length === 0
      ? NONE
      : snapshot.working.map(
          (w) => `- #${w.number} ${w.title} (${w.assignees.map((a) => `\`${a}\``).join(", ")})`,
        )),
    "",
    "## Waiting on you",
    "",
    ...(snapshot.waits.length === 0
      ? NONE
      : snapshot.waits.map((w) => `- ${w.label}: ${w.url} ${w.detail}`)),
    "",
    "## Merged in the last 24 hours",
    "",
    ...(snapshot.merged.length === 0
      ? NONE
      : snapshot.merged.map((pr) => `- #${pr.number} ${pr.title} ${pr.url}`)),
    "",
  ].join("\n");
