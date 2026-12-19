import { assignedTo, byHand, sameLogin } from "./claim.ts";
import { takeable } from "./dashboard.ts";
import type { OpenIssue } from "./pick.ts";

export type Standing =
  | "running"
  | "released"
  | "out"
  | "elsewhere"
  | "person"
  | "announced"
  | "free"
  | "orphan"
  | "silent";

export type Holds = {
  readonly login: string;
  readonly running: ReadonlySet<number>;
  readonly released: ReadonlySet<number>;
  readonly silent: ReadonlyMap<string, number | null>;
  readonly contested: ReadonlyMap<number, ReadonlySet<string>>;
};

export const takenFrom = (
  contested: ReadonlyMap<number, ReadonlySet<string>>,
  issue: number,
  login: string,
): boolean => contested.get(issue)?.has(login.toLowerCase()) === true;

export const standingOf = (issue: OpenIssue, holds: Holds): Standing => {
  const { number, assignees, labels } = issue;
  const manual = byHand(issue.project, labels);
  const driving = labels.includes("driving");
  if (holds.running.has(number)) {
    return "running";
  }
  if (holds.released.has(number)) {
    return "released";
  }
  if (!issue.inSet) {
    return "out";
  }
  if (
    assignees.some(
      (a) =>
        !sameLogin(a, holds.login) && (manual || !driving || !takeable(holds.silent, number, a)),
    )
  ) {
    return "elsewhere";
  }
  if (manual) {
    return "person";
  }
  if (
    takenFrom(holds.contested, number, holds.login) ||
    (assignees.length === 0 && holds.contested.has(number))
  ) {
    return "announced";
  }
  if (assignees.length === 0) {
    return "free";
  }
  if (!assignedTo(assignees, holds.login)) {
    return "silent";
  }
  return driving ? "orphan" : "person";
};
