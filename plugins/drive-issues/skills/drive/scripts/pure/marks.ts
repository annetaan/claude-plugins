import type { Issue } from "../../../../scripts/open-issues.ts";
import { byHand } from "./claim.ts";

export type KeptOut = {
  readonly number: number;
  readonly url: string;
  readonly author: string | null;
};

export type MarkWaits = { readonly unmarked: number; readonly keptOut: readonly KeptOut[] };

export const markWaitsOf = (
  issues: readonly Pick<
    Issue,
    "number" | "url" | "labels" | "author" | "marked" | "inSet" | "hold" | "dashboard"
  >[],
): MarkWaits => {
  const open = issues.filter((issue) => !issue.hold && !issue.dashboard);
  return {
    unmarked: open.filter((issue) => !issue.marked && !byHand(issue.labels)).length,
    keptOut: open
      .filter((issue) => issue.marked && !issue.inSet)
      .toSorted((a, b) => a.number - b.number)
      .map(({ number, url, author }) => ({ number, url, author })),
  };
};
