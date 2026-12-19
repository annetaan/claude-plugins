import { assignedTo, byHand } from "./claim.ts";
import type { DriveTerminal } from "./herdr.ts";
import type { IssueEnd } from "./pick.ts";

export type Owned = {
  readonly path: string;
  readonly branch: string | null;
  readonly tip: string;
};

export type LetGo = {
  readonly terminal: string;
  readonly kind: "workflow" | "pj-auto";
  readonly issue: number;
  readonly createdMs: number;
  readonly owned: readonly Owned[] | null;
  readonly error: string | null;
};

export type LetGoStep = "clean" | "drop" | "wait";

export const letGoOf = (terminal: DriveTerminal): LetGo | null =>
  terminal.kind === "deps" || terminal.issue === null
    ? null
    : {
        terminal: terminal.terminal,
        kind: terminal.kind,
        issue: terminal.issue,
        createdMs: terminal.createdMs,
        owned: null,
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
  if (byHand(entry.kind === "pj-auto", end.labels)) {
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

export const worktreePrefix = (entry: LetGo): string =>
  entry.kind === "pj-auto" ? `pj-${entry.issue}-` : "run-";

const PROJECT_BASE = /^pj\/[0-9]+$/u;

export const ownBranch = (branch: string | null, defaultBranch: string): string | null =>
  branch === null || branch === defaultBranch || PROJECT_BASE.test(branch) ? null : branch;
