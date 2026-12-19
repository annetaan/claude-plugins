export const sameLogin = (a: string | null, b: string): boolean =>
  a !== null && a.toLowerCase() === b.toLowerCase();

export const assignedTo = (assignees: readonly string[], login: string): boolean =>
  assignees.some((assignee) => sameLogin(assignee, login));

export const byHand = (project: boolean, labels: readonly string[]): boolean =>
  !project && labels.includes("doing");

export type TimelineAssignEvent = {
  readonly id: number;
  readonly createdAtMs: number;
  readonly assignee: string;
};

type Rank = { readonly login: string; readonly id: number; readonly createdAtMs: number };

const before = (a: Rank, b: Rank): number =>
  a.id - b.id ||
  a.createdAtMs - b.createdAtMs ||
  (a.login < b.login ? -1 : a.login > b.login ? 1 : 0);

export const claimWinner = (
  assignees: readonly string[],
  events: readonly TimelineAssignEvent[],
): string | null => {
  if (assignees.length <= 1) {
    return assignees[0] ?? null;
  }
  const ranks = assignees.map((login): Rank & { readonly given: string } => {
    const lower = login.toLowerCase();
    const latest = events
      .filter((event) => event.assignee.toLowerCase() === lower)
      .reduce<TimelineAssignEvent | null>(
        (best, event) => (best === null || event.id > best.id ? event : best),
        null,
      );
    return {
      given: login,
      login: lower,
      id: latest?.id ?? Number.MAX_SAFE_INTEGER,
      createdAtMs: latest?.createdAtMs ?? Number.MAX_SAFE_INTEGER,
    };
  });
  return ranks.toSorted(before)[0]?.given ?? null;
};

export type Claim = {
  readonly open: boolean;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly winner: string | null;
};

export const givenBack = (
  issue: Pick<Claim, "open" | "labels" | "assignees">,
  project: boolean,
): boolean =>
  issue.open &&
  issue.assignees.length === 0 &&
  issue.labels.includes("ask") &&
  !byHand(project, issue.labels);

export const stillOrphan = (claim: Claim, login: string, project: boolean): boolean =>
  claim.open &&
  assignedTo(claim.assignees, login) &&
  claim.labels.includes("driving") &&
  !claim.labels.includes("ask") &&
  !byHand(project, claim.labels);

export type ClaimStep = "leave" | "undo" | "start";

export const claimStep = (claim: Claim, login: string, project: boolean): ClaimStep => {
  if (!assignedTo(claim.assignees, login)) {
    return "leave";
  }
  if (!sameLogin(claim.winner, login)) {
    return "undo";
  }
  if (byHand(project, claim.labels)) {
    return "leave";
  }
  return claim.labels.includes("ask") ? "undo" : "start";
};
