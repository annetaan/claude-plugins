import { assignedTo, byHand, givenBack, holds, type Claim, type Move } from "./claim.ts";
import type { DriveTerminal } from "./herdr.ts";
import { cutItsIssue, stopOf, type IssueEnd, type Judged, type Shown } from "./pick.ts";
import type { ReturnOutcome } from "./return-comment.ts";

export type GiveBackKind = "Release" | "Return" | "Finish";

export type GiveBackNext =
  | { readonly step: "GiveBack"; readonly kind: GiveBackKind }
  | { readonly step: "GiveBackCheck"; readonly kind: GiveBackKind }
  | {
      readonly step:
        | "FinishRead"
        | "ReleaseClaim"
        | "ReturnClaim"
        | "ReturnComment"
        | "FinishClaim";
    };

export type GiveBackAt =
  | { readonly step: "GiveBack"; readonly kind: GiveBackKind }
  | {
      readonly step: "GiveBackCheck";
      readonly kind: GiveBackKind;
      readonly contested: boolean;
    }
  | { readonly step: "FinishRead" | "ReturnComment"; readonly commented: boolean }
  | {
      readonly step: "ReleaseClaim" | "ReturnClaim" | "FinishClaim";
      readonly claim: Claim;
    };

export type ClosingAction = { readonly do: "LetGo" | "Removed" };

export type GiveBackAction =
  | ClosingAction
  | {
      readonly do:
        | "GiveBackAnnounce"
        | "ReleaseEdit"
        | "ReturnUnassign"
        | "AskEnsured"
        | "ReturnComment"
        | "ReturnAsk"
        | "ReturnRelease"
        | "FinishEdit";
    };

export type GiveBackEnd = "returned" | "released" | "superseded" | "unreturned";

const LET_GO: readonly ClosingAction[] = [{ do: "LetGo" }, { do: "Removed" }];

const CLAIM_STEPS = {
  Release: "ReleaseClaim",
  Return: "ReturnClaim",
  Finish: "FinishClaim",
} as const;

export const giveBackStep = (
  at: GiveBackAt,
  login: string,
): Move<GiveBackNext, GiveBackAction, GiveBackEnd> => {
  switch (at.step) {
    case "GiveBack":
      return at.kind === "Finish"
        ? { actions: [], next: { step: "FinishRead" } }
        : { actions: [{ do: "GiveBackAnnounce" }], next: { step: "GiveBackCheck", kind: at.kind } };
    case "FinishRead":
      return at.commented
        ? {
            actions: [{ do: "GiveBackAnnounce" }],
            next: { step: "GiveBackCheck", kind: "Finish" },
          }
        : { actions: LET_GO, end: "unreturned" };
    case "GiveBackCheck":
      return at.contested
        ? { actions: LET_GO, end: "superseded" }
        : { actions: [], next: { step: CLAIM_STEPS[at.kind] } };
    case "ReleaseClaim":
      if (byHand(at.claim.labels)) {
        return { actions: LET_GO, end: "superseded" };
      }
      return {
        actions: holds(at.claim, login) ? [{ do: "ReleaseEdit" }, { do: "Removed" }] : LET_GO,
        end: "released",
      };
    case "ReturnClaim": {
      const person = byHand(at.claim.labels);
      if (!person && holds(at.claim, login)) {
        return { actions: [{ do: "AskEnsured" }], next: { step: "ReturnComment" } };
      }
      return {
        actions: [
          ...(!person && assignedTo(at.claim.assignees, login)
            ? [{ do: "ReturnUnassign" } as const]
            : []),
          ...LET_GO,
        ],
        end: "superseded",
      };
    }
    case "ReturnComment":
      return {
        actions: [
          ...(at.commented ? [] : [{ do: "ReturnComment" } as const]),
          { do: "ReturnAsk" },
          { do: "ReturnRelease" },
          { do: "Removed" },
        ],
        end: "returned",
      };
    case "FinishClaim":
      if (!givenBack(at.claim)) {
        return { actions: LET_GO, end: "superseded" };
      }
      return {
        actions: [
          ...(at.claim.labels.includes("driving") ? [{ do: "FinishEdit" } as const] : []),
          { do: "Removed" },
        ],
        end: "returned",
      };
  }
};

export type Run = DriveTerminal & { readonly issue: number };

const runOf = (terminal: DriveTerminal): Run | null =>
  terminal.kind === "deps" || terminal.issue === null
    ? null
    : { ...terminal, issue: terminal.issue };

export type Way =
  | { readonly to: "goes-on" }
  | {
      readonly to: "close";
      readonly actions: readonly ClosingAction[];
      readonly told: "closed" | "superseded" | "cut" | null;
    }
  | {
      readonly to: "give-back";
      readonly kind: "Release";
      readonly run: Run;
      readonly told: "cut" | null;
    }
  | {
      readonly to: "give-back";
      readonly kind: "Return";
      readonly run: Run;
      readonly outcome: ReturnOutcome;
    }
  | {
      readonly to: "give-back";
      readonly kind: "Finish";
      readonly run: Run;
      readonly outcome: ReturnOutcome;
      readonly unreturned: "superseded" | null;
    };

const wayOfLost = (terminal: DriveTerminal, end: IssueEnd | undefined, shown: Shown): Way => {
  const run = runOf(terminal);
  const tabClosed = !terminal.live && !shown.has(terminal.terminal);
  const heldByNobody = end?.open === true && end.assignees.length === 0 && !byHand(end.labels);
  if (heldByNobody && !tabClosed && cutItsIssue(terminal, end)) {
    return { to: "close", actions: LET_GO, told: "cut" };
  }
  const told = heldByNobody && tabClosed ? null : "superseded";
  const outcome = stopOf(terminal, end, shown) ?? (terminal.live ? null : "exited");
  if (run !== null && end !== undefined && outcome !== null && givenBack(end)) {
    return { to: "give-back", kind: "Finish", run, outcome, unreturned: told };
  }
  return { to: "close", actions: LET_GO, told };
};

export const wayOf = (
  { terminal, outcome }: Judged,
  end: IssueEnd | undefined,
  shown: Shown,
): Way => {
  const run = runOf(terminal);
  switch (outcome) {
    case "going":
      return { to: "goes-on" };
    case "superseded":
      return wayOfLost(terminal, end, shown);
    case "finished":
      return { to: "close", actions: [{ do: "Removed" }], told: "closed" };
    case "released":
    case "cut":
      return run === null
        ? { to: "close", actions: [{ do: "Removed" }], told: null }
        : { to: "give-back", kind: "Release", run, told: outcome === "cut" ? "cut" : null };
    case "asks":
    case "error":
    case "ended":
    case "exited":
      return run === null
        ? { to: "close", actions: [{ do: "Removed" }], told: "closed" }
        : { to: "give-back", kind: "Return", run, outcome };
  }
};
