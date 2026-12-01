export const SHARE_PREFIX = "worktreeinclude";

export type Pull = { readonly number: number; readonly url: string };
export type SharedPull = Pull & { readonly blob: string | null };
export type ClosedPull = SharedPull & { readonly merged: boolean };
export type LocalFacts = {
  readonly ignored: boolean;
  readonly main: string | null;
  readonly base: string | null;
};
export type ShareFacts = LocalFacts & {
  readonly open: SharedPull | null;
  readonly closed: ClosedPull | null;
};
export type ShareState =
  | { readonly state: "absent" | "ignored" | "same"; readonly pr: null }
  | { readonly state: "proposed" | "declined"; readonly pr: Pull }
  | { readonly state: "differs"; readonly open: Pull | null };

const pullOf = (p: Pull): Pull => ({ number: p.number, url: p.url });

export const localState = (facts: LocalFacts): ShareState | null => {
  if (facts.main === null) {
    return { state: "absent", pr: null };
  }
  if (facts.ignored) {
    return { state: "ignored", pr: null };
  }
  return facts.main === facts.base ? { state: "same", pr: null } : null;
};

export const shareState = (facts: ShareFacts): ShareState => {
  const local = localState(facts);
  if (local !== null) {
    return local;
  }
  const { open, closed } = facts;
  if (open !== null) {
    return open.blob === facts.main
      ? { state: "proposed", pr: pullOf(open) }
      : { state: "differs", open: pullOf(open) };
  }
  if (closed !== null && !closed.merged && closed.blob === facts.main) {
    return { state: "declined", pr: pullOf(closed) };
  }
  return { state: "differs", open: null };
};

export type LineChanges = {
  readonly added: readonly string[];
  readonly removed: readonly string[];
};

const linesOf = (text: string): readonly string[] => [
  ...new Set(text.split("\n").filter((line) => line !== "")),
];

const missingFrom = (from: readonly string[], other: readonly string[]): readonly string[] => {
  const kept = new Set(other);
  return from.filter((line) => !kept.has(line));
};

export const lineChanges = (main: string, base: string): LineChanges => {
  const mainLines = linesOf(main);
  const baseLines = linesOf(base);
  return { added: missingFrom(mainLines, baseLines), removed: missingFrom(baseLines, mainLines) };
};

export const shareBody = (changes: LineChanges): string =>
  [
    "```diff\n",
    ...changes.added.map((line) => `+${line}\n`),
    ...changes.removed.map((line) => `-${line}\n`),
    "```\n",
  ].join("");

export type ListedPull = {
  readonly number: number;
  readonly url: string;
  readonly state: string;
  readonly headRefName: string;
  readonly headRefOid: string;
};

export const newestShared = (prs: readonly ListedPull[]): ListedPull | null =>
  prs
    .filter((p) => p.headRefName.startsWith(`${SHARE_PREFIX}/`))
    .toSorted((a, b) => b.number - a.number)[0] ?? null;
