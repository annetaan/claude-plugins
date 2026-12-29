import { holdsTable, splitHeadings } from "./decisions-file.ts";
import { fencedLines } from "./fences.ts";
import { ordered, type LintCode, type LintReason } from "./review-file.ts";
import type { Runner } from "./settings-file.ts";
import { splitLines } from "./text.ts";

export const DESIGN = "design.md";
export const APPROACHES = "approaches";
export const FORK_FILE = `${APPROACHES}/fork.md`;
export const OPTIONS = "options.md";
export const OPTIONS_FILE = `${APPROACHES}/${OPTIONS}`;
const COMPARISON_FILE = `${APPROACHES}/comparison.md`;

export type ApproachCall =
  | { readonly kind: "widen"; readonly runner: Runner }
  | { readonly kind: "deepen"; readonly option: string }
  | { readonly kind: "doubt" };

export const APPROACH_KINDS: readonly string[] = [
  "widen",
  "deepen",
  "doubt",
] satisfies readonly ApproachCall["kind"][];

export type ApproachStep =
  | {
      readonly step: "widen" | "narrow" | "deepen" | "choose" | "doubt" | "settle";
      readonly calls: readonly ApproachCall[];
    }
  | { readonly step: "malformed"; readonly reasons: readonly LintReason[] };

export const dashed = (option: string): string => option.replace(".", "-");

export const approachFile = (call: ApproachCall): string => {
  switch (call.kind) {
    case "widen":
      return `${APPROACHES}/widen-${call.runner}.md`;
    case "deepen":
      return `${APPROACHES}/option-${dashed(call.option)}.md`;
    case "doubt":
      return `${APPROACHES}/doubt.md`;
  }
};

const NO_FORK = /^No fork: \S/u;
const ONE_MODEL = /^Widened on one model alone: \S/u;
const CONCLUSIONS: readonly string[] = ["Recommended:", "Others lose:", "Overturned by:"];
const FORK_NAME = /^([1-9][0-9]*)\. \S/u;
const OPTION_NAME = /^([1-9][0-9]*)\.([1-9][0-9]*) \S/u;
const FEWEST_OPTIONS = 2;
const MOST_OPTIONS = 4;
const DROPPED = "Dropped:";
const DROPPED_OPTION = /^- \S.*[:：]\s*\S/u;

const written = (lines: readonly string[]): readonly string[] =>
  lines.filter((line) => line.trim() !== "");

const unfenced = (lines: readonly string[]): readonly string[] => {
  const fenced = fencedLines(lines);
  return lines.filter((_, n) => !fenced.has(n + 1));
};

const onlyNoFork = (lines: readonly string[]): boolean => {
  const [first, ...rest] = written(lines);
  return first !== undefined && rest.length === 0 && NO_FORK.test(first);
};

type Fork = {
  readonly name: string;
  readonly options: readonly string[];
  readonly body: readonly string[];
  readonly last: readonly string[];
};

const forksOf = (lines: readonly string[]): readonly Fork[] =>
  splitHeadings(lines, "## ").parts.map(({ name, body }) => {
    const options = splitHeadings(body, "### ").parts;
    return {
      name,
      options: options.map((option) => option.name),
      body,
      last: options.at(-1)?.body ?? [],
    };
  });

const optionId = (name: string): string => {
  const found = OPTION_NAME.exec(name);
  return found === null ? "" : `${found[1]}.${found[2]}`;
};

const optionsHold = (fork: Fork, number: number): boolean => {
  const ids = fork.options.map(optionId);
  return (
    ids.length >= FEWEST_OPTIONS &&
    ids.length <= MOST_OPTIONS &&
    new Set(ids).size === ids.length &&
    ids.every((id) => id.startsWith(`${number}.`))
  );
};

const droppedHolds = (fork: Fork): boolean => {
  const last = written(unfenced(fork.last));
  const at = last.findIndex((line) => line.startsWith(DROPPED));
  if (at === -1 || unfenced(fork.body).filter((line) => line.startsWith(DROPPED)).length !== 1) {
    return false;
  }
  const [first = "", ...rest] = last.slice(at);
  return first.trimEnd() === `${DROPPED} none`
    ? rest.length === 0
    : first.trimEnd() === DROPPED &&
        DROPPED_OPTION.test(rest[0] ?? "") &&
        rest.every((line) => DROPPED_OPTION.test(line) || /^\s/u.test(line));
};

export const optionsReasons = (text: string): readonly LintReason[] => {
  const [title = "", ...lines] = splitLines(text);
  const { head } = splitHeadings(lines, "## ");
  const forks = forksOf(lines);
  const found = new Set<LintCode>();
  const counted = forks.every((fork, i) => FORK_NAME.exec(fork.name)?.[1] === String(i + 1));
  const shaped = forks.length === 0 ? onlyNoFork(lines) : written(head).length === 0 && counted;
  if (title.trimEnd() !== "# Options" || !shaped) {
    found.add("forks");
  }
  if (!forks.every((fork, i) => optionsHold(fork, i + 1))) {
    found.add("options");
  }
  if (!forks.every(droppedHolds)) {
    found.add("dropped");
  }
  return ordered(found, "");
};

const optionIds = (text: string): readonly string[] =>
  forksOf(splitLines(text)).flatMap((fork) => fork.options.map(optionId));

export const approachStep = (files: Readonly<Record<string, string>>): ApproachStep => {
  const textOf = (name: string): string => files[name] ?? "";
  const missing = (name: string): boolean => textOf(name).trim() === "";
  const pending = (calls: readonly ApproachCall[]): readonly ApproachCall[] =>
    calls.filter((call) => missing(approachFile(call)));

  const widen = pending([
    { kind: "widen", runner: "claude" },
    { kind: "widen", runner: "agy" },
  ]);
  if (widen.length > 0) {
    return { step: "widen", calls: widen };
  }
  if (missing(OPTIONS_FILE)) {
    return { step: "narrow", calls: [] };
  }
  const options = textOf(OPTIONS_FILE);
  const reasons = optionsReasons(options);
  if (reasons.length > 0) {
    return { step: "malformed", reasons };
  }
  const ids = optionIds(options);
  if (ids.length === 0) {
    return { step: "settle", calls: [] };
  }
  const deepen = pending(ids.map((option) => ({ kind: "deepen", option })));
  if (deepen.length > 0) {
    return { step: "deepen", calls: deepen };
  }
  if (missing(COMPARISON_FILE)) {
    return { step: "choose", calls: [] };
  }
  const doubt = pending([{ kind: "doubt" }]);
  return doubt.length > 0 ? { step: "doubt", calls: doubt } : { step: "settle", calls: [] };
};

type Range = { readonly at: number; readonly end: number };

const HEADING = "## Approaches";

const sectionsIn = (lines: readonly string[]): readonly Range[] => {
  const fenced = fencedLines(lines);
  const headings = lines.flatMap((line, n) =>
    !fenced.has(n + 1) && /^#{1,2} /u.test(line) ? [n] : [],
  );
  return headings.flatMap((at, i) =>
    (lines[at] ?? "").trimEnd() === HEADING ? [{ at, end: headings[i + 1] ?? lines.length }] : [],
  );
};

const withoutBlankEnd = (lines: readonly string[]): readonly string[] =>
  lines.slice(0, lines.findLastIndex((line) => line.trim() !== "") + 1);

const saysMore = (line: string, label: string): boolean =>
  line.startsWith(label) && line.slice(label.length).trim() !== "";

const blockHolds = (body: readonly string[]): boolean => {
  const lines = unfenced(body);
  return (
    holdsTable(body) &&
    CONCLUSIONS.every((label) => lines.some((line) => saysMore(line, label))) &&
    !lines.some((line) => NO_FORK.test(line))
  );
};

const sectionHolds = (lines: readonly string[]): boolean => {
  const { head, parts } = splitHeadings(lines, "### ");
  if (parts.length === 0) {
    return onlyNoFork(head);
  }
  const [opening, ...rest] = written(head);
  return (
    rest.length === 0 &&
    (opening === undefined || ONE_MODEL.test(opening)) &&
    parts.every(({ name, body }) => name !== "" && blockHolds(body))
  );
};

export const designReasons = (design: string): readonly LintReason[] => {
  const lines = splitLines(design);
  const [first, ...others] = sectionsIn(lines);
  const holds =
    first !== undefined &&
    others.length === 0 &&
    sectionHolds(lines.slice(first.at + 1, first.end));
  return ordered(new Set<LintCode>(holds ? [] : ["approaches"]), "");
};

export const approachesOf = (design: string): readonly string[] | null => {
  const lines = splitLines(design);
  const [first] = sectionsIn(lines);
  return first === undefined ? null : withoutBlankEnd(lines.slice(first.at, first.end));
};

export const withApproaches = (
  lines: readonly string[],
  section: readonly string[],
): readonly string[] => {
  const ranges = sectionsIn(lines);
  const kept = lines.filter((_, n) => !ranges.some(({ at, end }) => n >= at && n < end));
  return [...withoutBlankEnd(kept), "", ...section];
};
