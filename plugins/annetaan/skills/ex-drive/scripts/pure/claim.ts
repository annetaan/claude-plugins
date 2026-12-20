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

export const holds = (claim: Claim, login: string): boolean =>
  claim.open && sameLogin(claim.winner, login);

export type Move<Next, Action, End> =
  | { readonly actions: readonly Action[]; readonly next: Next }
  | { readonly actions: readonly Action[]; readonly end: End };

export type Who = { readonly login: string; readonly project: boolean };

type Target = { readonly gone: readonly string[]; readonly orphan: boolean };

export type ClaimNext =
  | ({ readonly step: "Claim" } & Target)
  | ({ readonly step: "TakeoverCheck" } & Target)
  | ({ readonly step: "ClaimRead" } & Target)
  | { readonly step: "ClaimCheck" | "RecoverRead" };

export type ClaimAt =
  | ({ readonly step: "Claim" } & Target)
  | ({ readonly step: "TakeoverCheck"; readonly takeable: boolean } & Target)
  | ({ readonly step: "ClaimRead"; readonly claim: Claim } & Target)
  | { readonly step: "ClaimCheck" | "RecoverRead"; readonly claim: Claim };

export type ClaimAction =
  | { readonly do: "TakeoverAnnounce"; readonly from: readonly string[] }
  | { readonly do: "ClaimRemoveDead"; readonly logins: readonly string[] }
  | { readonly do: "ClaimAdd" | "ClaimUndo" | "ClaimDriving" | "RecoverUndo" };

export type ClaimEnd = "started" | "dropped";

const verdictOf = (claim: Claim, { login, project }: Who): "leave" | "undo" | "start" => {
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

export const claimStep = (at: ClaimAt, who: Who): Move<ClaimNext, ClaimAction, ClaimEnd> => {
  switch (at.step) {
    case "Claim": {
      const { gone, orphan } = at;
      return gone.length > 0
        ? {
            actions: [{ do: "TakeoverAnnounce", from: gone }],
            next: { step: "TakeoverCheck", gone, orphan },
          }
        : { actions: [], next: { step: "ClaimRead", gone, orphan } };
    }
    case "TakeoverCheck":
      return at.takeable
        ? { actions: [], next: { step: "ClaimRead", gone: at.gone, orphan: at.orphan } }
        : { actions: [], end: "dropped" };
    case "ClaimRead": {
      const { claim, gone, orphan } = at;
      if (
        orphan ? !stillOrphan(claim, who.login, who.project) : byHand(who.project, claim.labels)
      ) {
        return { actions: [], end: "dropped" };
      }
      return {
        actions: [
          ...(gone.length > 0 ? [{ do: "ClaimRemoveDead", logins: gone } as const] : []),
          { do: "ClaimAdd" },
        ],
        next: { step: "ClaimCheck" },
      };
    }
    case "ClaimCheck": {
      const verdict = verdictOf(at.claim, who);
      if (verdict !== "start") {
        return { actions: verdict === "undo" ? [{ do: "ClaimUndo" }] : [], end: "dropped" };
      }
      return {
        actions: at.claim.labels.includes("driving") ? [] : [{ do: "ClaimDriving" }],
        end: "started",
      };
    }
    case "RecoverRead": {
      const verdict = verdictOf(at.claim, who);
      const takesOff =
        verdict === "undo" || (verdict === "start" && !at.claim.labels.includes("driving"));
      return { actions: takesOff ? [{ do: "RecoverUndo" }] : [], end: "dropped" };
    }
  }
};
