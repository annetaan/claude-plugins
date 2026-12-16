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
