import { DRIVE_READY_PREFIX } from "../../../../scripts/pure/comment-markers.ts";
import {
  BODY_LIMIT,
  linesWithin,
  type DashboardComment,
} from "../../../../scripts/pure/dashboards.ts";
import type { OpenIssue, Readiness } from "./pick.ts";

export const QUEUE_POSTS_PER_ROUND = 20;

export type QueueEntry = {
  readonly commentId: number;
  readonly issue: number;
  readonly sinceMs: number;
};

export type QueueChanges = {
  readonly posts: readonly number[];
  readonly deletes: readonly QueueEntry[];
};

export type QueueRow = {
  readonly number: number;
  readonly title: string;
  readonly sinceMs: number;
};

const ISSUE = /^#([1-9]\d*)$/u;

export const readyComment = (issue: number): string => `${DRIVE_READY_PREFIX}#${issue}`;

export const queueOf = (comments: readonly DashboardComment[]): readonly QueueEntry[] =>
  comments.flatMap(({ id, body, createdAtMs }) => {
    const [, issue] = body.startsWith(DRIVE_READY_PREFIX)
      ? (ISSUE.exec(body.slice(DRIVE_READY_PREFIX.length)) ?? [])
      : [];
    return issue === undefined
      ? []
      : [{ commentId: id, issue: Number(issue), sinceMs: createdAtMs }];
  });

const oldestOf = (entries: readonly QueueEntry[]): ReadonlyMap<number, QueueEntry> =>
  new Map(
    entries
      .toSorted((a, b) => b.sinceMs - a.sinceMs || b.commentId - a.commentId)
      .map((entry) => [entry.issue, entry]),
  );

export const readySinceOf = (entries: readonly QueueEntry[]): ReadonlyMap<number, number> =>
  new Map([...oldestOf(entries).values()].map(({ issue, sinceMs }) => [issue, sinceMs]));

const goesOn = (readiness: Readiness | undefined): boolean =>
  readiness === "ready" || readiness === "unknown";

export const queueChanges = (
  entries: readonly QueueEntry[],
  readiness: ReadonlyMap<number, Readiness>,
): QueueChanges => {
  const oldest = oldestOf(entries);
  return {
    posts: [...readiness]
      .flatMap(([issue, state]: readonly [number, Readiness]) =>
        state === "ready" && !oldest.has(issue) ? [issue] : [],
      )
      .toSorted((a, b) => a - b)
      .slice(0, QUEUE_POSTS_PER_ROUND),
    deletes: entries.filter(
      (entry) => !goesOn(readiness.get(entry.issue)) || oldest.get(entry.issue) !== entry,
    ),
  };
};

export const queueRowsOf = (
  entries: readonly QueueEntry[],
  readiness: ReadonlyMap<number, Readiness>,
  issues: readonly OpenIssue[],
): readonly QueueRow[] => {
  const since = readySinceOf(entries);
  return issues.flatMap(({ number, title }) => {
    const sinceMs = since.get(number);
    return sinceMs === undefined || !goesOn(readiness.get(number))
      ? []
      : [{ number, title, sinceMs }];
  });
};

const INTRO =
  "This issue lists the issues the ex-drive drives of this repository could start and have not started yet, the longest wait first. The drives keep it current; each comment below that starts `**[ex-drive]** Ready:` is the start of one issue's wait. An issue whose text changed keeps its place here while ex-deps still has to judge it.\n\n";

export const renderQueueBody = (rows: readonly QueueRow[]): string => {
  const lines = rows
    .toSorted((a, b) => a.sinceMs - b.sinceMs || a.number - b.number)
    .map(
      ({ number, title, sinceMs }) =>
        `- #${number} ${title} (since ${new Date(sinceMs).toISOString()})`,
    );
  const shown = linesWithin(lines, BODY_LIMIT - INTRO.length - 1);
  return `${INTRO}${shown.length === 0 ? "None." : shown.join("\n")}\n`;
};
