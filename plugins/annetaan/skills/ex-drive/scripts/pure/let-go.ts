import { assignedTo, byHand } from "./claim.ts";
import type { DriveTerminal } from "./herdr.ts";
import type { IssueEnd } from "./pick.ts";

export type LetGo = {
  readonly terminal: string;
  readonly issue: number;
  readonly createdMs: number;
  readonly error: string | null;
};

export type LetGoStep = "clean" | "drop" | "wait";

export const letGoOf = (terminal: DriveTerminal): LetGo | null =>
  terminal.kind === "deps" || terminal.issue === null
    ? null
    : {
        terminal: terminal.terminal,
        issue: terminal.issue,
        createdMs: terminal.createdMs,
        error: null,
      };

export const sameRun = (a: LetGo, b: LetGo): boolean =>
  a.terminal === b.terminal && a.createdMs === b.createdMs;

export const letGoStep = (
  entry: LetGo,
  end: IssueEnd | undefined,
  login: string,
  machines: ReadonlySet<string>,
  contested: ReadonlyMap<number, ReadonlySet<string>>,
): LetGoStep => {
  if (end === undefined) {
    return "wait";
  }
  if (byHand(end.labels)) {
    return "drop";
  }
  if (assignedTo(end.assignees, login)) {
    return end.open && contested.get(entry.issue)?.has(login.toLowerCase()) === true
      ? "wait"
      : "drop";
  }
  if (end.assignees.length === 0) {
    return end.open ? "wait" : "drop";
  }
  if (end.assignees.some((assignee) => machines.has(assignee.toLowerCase()))) {
    return !end.open || end.labels.includes("driving") ? "clean" : "wait";
  }
  return "drop";
};

export type ListedPr = {
  readonly number: number;
  readonly url: string;
  readonly state: "OPEN" | "CLOSED" | "MERGED";
  readonly author: { readonly login: string };
  readonly createdAt: string;
  readonly headRefName: string;
  readonly headRefOid: string;
  readonly isCrossRepository: boolean;
  readonly closingIssuesReferences: readonly { readonly url: string }[];
};

const issueUrlBeside = (pr: ListedPr, issue: number): string =>
  `${pr.url.replace(/\/pull\/\d+$/u, "")}/issues/${issue}`.toLowerCase();

export const lostPrs = (
  entry: LetGo,
  login: string,
  listed: readonly ListedPr[],
): readonly ListedPr[] =>
  listed.filter(
    (pr) =>
      pr.state !== "MERGED" &&
      !pr.isCrossRepository &&
      pr.author.login.toLowerCase() === login.toLowerCase() &&
      Date.parse(pr.createdAt) >= entry.createdMs &&
      pr.closingIssuesReferences.some(
        ({ url }) => url.toLowerCase() === issueUrlBeside(pr, entry.issue),
      ),
  );

export type ListedWorktree = { readonly path: string; readonly mtimeMs: number | null };

export const newerWorktrees = (
  entry: LetGo,
  listed: readonly ListedWorktree[],
): readonly string[] =>
  listed
    .filter(({ mtimeMs }) => mtimeMs !== null && mtimeMs >= entry.createdMs)
    .map(({ path }) => path);
