import { DRIVE_HEARTBEAT_PREFIX } from "../../../../scripts/pure/comment-markers.ts";
import type { DashboardComment } from "../../../../scripts/pure/dashboards.ts";
import { sameLogin } from "./claim.ts";
import { spareOf, type Member, type Weekly } from "./deal.ts";
import type { Kind } from "./herdr.ts";
import type { OpenIssue, Wait } from "./pick.ts";

export const HEARTBEAT_STALE_MS = 15 * 60_000;

export const MERGED_WINDOW_MS = 24 * 60 * 60_000;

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
  readonly passed: ReadonlyMap<number, number>;
  readonly overtaken: ReadonlyMap<number, number>;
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
  readonly passed: ReadonlyMap<number, number>;
  readonly overtaken: ReadonlyMap<number, number>;
  readonly updatedAtIso: string;
};

const ISSUES_LINE = "Issues: ";

const TAKING_OVER_LINE = "Taking over: ";

const TAKING_OVER = /^Taking over: #([1-9]\d*) from (.+)$/mu;

const GIVING_BACK_LINE = "Giving back: ";

const GIVING_BACK = /^Giving back: #([1-9]\d*)$/mu;

const UPDATED_LINE = "Updated: ";

const FREE_LINE = /^Runs: \d+ going, (\d+) of \d+ free$/mu;

const HELD_LINE = /^Runs: \d+ going, held until (\S+)$/mu;

const WEEKLY_LINE =
  /^Weekly: used (\d+)%, resets (\d{4}-\d{2}-\d{2}T[\d:.]+Z), keep (\d+), spare -?\d+\.\d{2}%\/h \(read (\d{4}-\d{2}-\d{2}T[\d:.]+Z)\)$/mu;

const PASSED_LINE = "Left to others: ";

const OVERTAKEN_LINE = "Overtaken: ";

const SINCE_ISSUE = /#([1-9]\d*) \(since (\d{4}-\d{2}-\d{2}T[\d:.]+Z)\)/gu;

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

const sincesOf = (body: string, start: string): ReadonlyMap<number, number> => {
  const line = body.split("\n").find((text) => text.startsWith(start)) ?? "";
  return new Map(
    [...line.matchAll(SINCE_ISSUE)].map(([, issue, since]) => [
      Number(issue),
      Date.parse(since ?? ""),
    ]),
  );
};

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
      passed: sincesOf(comment.body, PASSED_LINE),
      overtaken: sincesOf(comment.body, OVERTAKEN_LINE),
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

export const silentMachinesOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): ReadonlyMap<string, number | null> =>
  new Map(
    heartbeats
      .filter((hb) => hb.stale && !sameLogin(hb.login, selfLogin))
      .map((hb) => [hb.login.toLowerCase(), hb.givingBack]),
  );

export const takeable = (
  silent: ReadonlyMap<string, number | null>,
  issue: number,
  assignee: string,
): boolean => {
  const givingBack = silent.get(assignee.toLowerCase());
  return givingBack !== undefined && givingBack !== issue;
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

export const overtakenOf = (
  heartbeats: readonly MachineHeartbeat[],
): ReadonlyMap<number, number> => {
  const maps = heartbeats.filter((hb) => !hb.stale).map((hb) => hb.overtaken);
  return new Map(
    maps
      .flatMap((map) => [...map.keys()])
      .map((issue) => [issue, Math.min(...maps.map((map) => map.get(issue) ?? Infinity))]),
  );
};

const isoOf = (ms: number): string => new Date(ms).toISOString();

const issuesLineOf = (going: HeartbeatInput["going"]): string => {
  const numbers = going.flatMap((run) => (run.issue === null ? [] : [run.issue]));
  return `${ISSUES_LINE}${
    numbers.length === 0
      ? "none"
      : numbers
          .toSorted((a, b) => a - b)
          .map((n) => `#${n}`)
          .join(", ")
  }`;
};

const sincesLineOf = (start: string, sinces: ReadonlyMap<number, number>): readonly string[] =>
  sinces.size === 0
    ? []
    : [
        `${start}${[...sinces]
          .toSorted((a: readonly [number, number], b: readonly [number, number]) => a[0] - b[0])
          .map(
            ([issue, sinceMs]: readonly [number, number]) => `#${issue} (since ${isoOf(sinceMs)})`,
          )
          .join(", ")}`,
      ];

export const renderHeartbeat = (input: HeartbeatInput): string =>
  [
    `${DRIVE_HEARTBEAT_PREFIX}${input.login}`,
    input.heldUntil === null
      ? `Runs: ${input.going.length} going, ${input.free} of ${input.runs} free`
      : `Runs: ${input.going.length} going, held until ${input.heldUntil}`,
    input.weekly === null
      ? "Weekly: not read"
      : `Weekly: used ${input.weekly.usedPercent}%, resets ${isoOf(input.weekly.resetsAtMs)}, keep ${input.weekly.keep}, spare ${spareOf(input.weekly).toFixed(2)}%/h (read ${isoOf(input.weekly.readAtMs)})`,
    issuesLineOf(input.going),
    ...sincesLineOf(PASSED_LINE, input.passed),
    ...sincesLineOf(OVERTAKEN_LINE, input.overtaken),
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
