import type { IssueView, PullRequest } from "../../../../scripts/pure/project-view.ts";

export type Due = "already" | "due" | "not-due" | "unknown";

const closedOr = (state: string, merged: boolean): Due =>
  state === "CLOSED" ? "already" : merged ? "due" : "not-due";

export type DueFacts = {
  readonly issues: readonly (Pick<IssueView, "number" | "state"> & {
    readonly pr: Pick<PullRequest, "state"> | null;
  })[];
};

export const due = (proj: DueFacts, n: number): Due => {
  const issue = proj.issues.find((i) => i.number === n);
  if (issue === undefined) {
    return "unknown";
  }
  return closedOr(issue.state, issue.pr !== null && issue.pr.state === "MERGED");
};
