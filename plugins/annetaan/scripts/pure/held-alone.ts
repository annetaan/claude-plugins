export type HeldView = {
  readonly assignees: readonly string[];
  readonly labels: readonly string[];
};

export const heldAlone = (issue: HeldView, login: string): boolean =>
  issue.assignees.length === 1 &&
  issue.assignees[0]?.toLowerCase() === login.toLowerCase() &&
  issue.labels.includes("driving") &&
  !issue.labels.includes("doing");
