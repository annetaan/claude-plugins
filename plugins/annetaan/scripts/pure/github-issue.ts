import { splitLines } from "./text.ts";

export const LABELS = {
  planned: [
    "5319E7",
    "Planned before it was filed. Its body holds the goal, the design and the decisions.",
  ],
  doing: ["1D76DB", "Work has started: a person's run took this issue."],
  ask: ["d93f0b", "A decision only you can make. The issues it blocks wait until you close it."],
  decision: ["FBCA04", "A design decision a workflow run made on its own. Read it, then close it."],
} as const satisfies Readonly<Record<string, readonly [string, string]>>;

export type LabelName = keyof typeof LABELS;

export const createdIssue = (out: string): { readonly number: number; readonly url: string } => {
  const url = splitLines(out.trim()).at(-1) ?? "";
  return { number: Number.parseInt(url.replace(/\/+$/u, "").split("/").at(-1) ?? "", 10), url };
};

const CREATED = /^https?:\/\/\S+\/(?:issues|pull)\/[0-9]+$/u;

export const createdUrl = (out: string): string | null => {
  const last = splitLines(out.trim()).at(-1) ?? "";
  return CREATED.test(last) ? last : null;
};
