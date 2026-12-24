import { LEVEL_SEATS } from "./agent-table.ts";
import { splitLines } from "./text.ts";

export const SETTINGS_PATH = ".claude/annetaan-settings.md";

export type Runner = "agy" | "claude";

export const RUNNER_ROLES = [
  "workflow-design",
  "workflow-design-reviewer",
  "issue-planner",
] as const;

export type RunnerRole = (typeof RUNNER_ROLES)[number];

export type Runners = Readonly<Record<RunnerRole, Runner>>;

export const DEFAULT_RUNNERS: Runners = {
  "workflow-design": "claude",
  "workflow-design-reviewer": "agy",
  "issue-planner": "agy",
};

export type Decisions = "issue" | "pr" | "ask";

export const DEFAULT_DECISIONS: Decisions = "issue";

export const isDecisions = (value: string): value is Decisions =>
  value === "issue" || value === "pr" || value === "ask";

export type RunSettings =
  | { readonly kind: "absent" }
  | { readonly kind: "invalid"; readonly why: string }
  | {
      readonly kind: "valid";
      readonly level: string;
      readonly evaluated: string;
      readonly reviewBy: string;
      readonly runners: Runners;
      readonly unknownRoles: readonly string[];
      readonly express: boolean;
      readonly decisions: Decisions;
    };

export type Settings = {
  readonly run: RunSettings;
  readonly mergeResolver: string | null;
  readonly kept: readonly string[];
};

type FrontMatterEntry = {
  readonly key: string;
  readonly value: string;
  readonly lines: readonly string[];
};

type Entries = readonly FrontMatterEntry[];

const entryOf = (line: string): FrontMatterEntry => {
  const at = line.indexOf(":");
  return at === -1
    ? { key: line.trim(), value: "", lines: [line] }
    : { key: line.slice(0, at).trim(), value: line.slice(at + 1).trim(), lines: [line] };
};

const isComment = (line: string): boolean => line.trimStart().startsWith("#");

const isContinuation = (line: string): boolean => /^[\s-]/u.test(line);

const continuesKey = (line: string, below: readonly string[]): boolean =>
  isContinuation(line) ||
  (isComment(line) && isContinuation(below.find((each) => !isComment(each)) ?? ""));

const frontMatter = (text: string): Entries | null => {
  const lines = splitLines(text);
  const close = lines.indexOf("---", 1);
  if (lines[0] !== "---" || close === -1) {
    return null;
  }
  const given = lines.slice(1, close).filter((line) => line.trim() !== "");
  return given.reduce<Entries>((entries, line, at) => {
    const last = entries.at(-1);
    if (!continuesKey(line, given.slice(at + 1)) || (last === undefined && isComment(line))) {
      return [...entries, entryOf(line)];
    }
    return last === undefined
      ? entries
      : [...entries.slice(0, -1), { ...last, lines: [...last.lines, line] }];
  }, []);
};

const isRunner = (value: string): value is Runner => value === "agy" || value === "claude";

const isRunnerRole = (value: string): value is RunnerRole =>
  (RUNNER_ROLES as readonly string[]).includes(value);

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isDate = (text: string): boolean => {
  const found = ISO_DATE.exec(text);
  if (found === null) {
    return false;
  }
  const [, year, month, day] = found.map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return false;
  }
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days;
};

const parseRunners = (
  fields: ReadonlyMap<string, string>,
  entries: readonly (readonly [string, string])[],
): { readonly runners: Runners; readonly unknownRoles: readonly string[] } | string => {
  if (fields.has("runner")) {
    return "runner is replaced by runners";
  }
  if ((fields.get("runners") ?? "") !== "") {
    return "runners must be a role mapping";
  }
  const given = new Map<RunnerRole, Runner>();
  const unknownRoles = new Set<string>();
  for (const [role, value] of entries) {
    if (!isRunnerRole(role)) {
      unknownRoles.add(role);
      continue;
    }
    if (given.has(role)) {
      return `duplicate runner role: ${role}`;
    }
    if (!isRunner(value)) {
      return `runner for ${role} is not agy or claude`;
    }
    given.set(role, value);
  }
  return {
    runners: { ...DEFAULT_RUNNERS, ...Object.fromEntries(given) },
    unknownRoles: [...unknownRoles],
  };
};

const runnerEntries = (
  entry: FrontMatterEntry | undefined,
): readonly (readonly [string, string])[] =>
  (entry?.lines.slice(1) ?? []).flatMap((line) => {
    const at = line.indexOf(":");
    return at === -1 || isComment(line)
      ? []
      : [[line.slice(0, at).trim(), line.slice(at + 1).trim()] as const];
  });

const invalid = (why: string): RunSettings => ({ kind: "invalid", why });

const runOf = (entries: Entries): RunSettings => {
  const fields = new Map(entries.map((entry) => [entry.key, entry.value]));
  const level = fields.get("level") ?? "";
  if (!Object.hasOwn(LEVEL_SEATS, level)) {
    return invalid("level is not standard or high");
  }
  const evaluated = fields.get("evaluated") ?? "";
  const reviewBy = fields.get("review-by") ?? "";
  if (!isDate(evaluated) || !isDate(reviewBy)) {
    return invalid("evaluated and review-by are not both dates as YYYY-MM-DD");
  }
  const parsed = parseRunners(
    fields,
    runnerEntries(entries.findLast((entry) => entry.key === "runners")),
  );
  if (typeof parsed === "string") {
    return invalid(parsed);
  }
  const express = fields.get("express") ?? "false";
  if (express !== "true" && express !== "false") {
    return invalid("express is not true or false");
  }
  const decisions = fields.get("decisions") ?? DEFAULT_DECISIONS;
  if (!isDecisions(decisions)) {
    return invalid("decisions is not issue, pr or ask");
  }
  return {
    kind: "valid",
    level,
    evaluated,
    reviewBy,
    ...parsed,
    express: express === "true",
    decisions,
  };
};

const mergeResolverOf = (entries: Entries): string | null => {
  const value = entries.findLast((entry) => entry.key === "merge-resolver")?.value ?? "";
  return value === "" ? null : value;
};

const SETTINGS_SKILL_KEYS: ReadonlySet<string> = new Set([
  "level",
  "runners",
  "runner",
  "express",
  "decisions",
  "evaluated",
  "review-by",
]);

const keptOf = (entries: Entries): readonly string[] =>
  entries.filter((entry) => !SETTINGS_SKILL_KEYS.has(entry.key)).flatMap((entry) => entry.lines);

const partsOf = (entries: Entries): Omit<Settings, "run"> => ({
  mergeResolver: mergeResolverOf(entries),
  kept: keptOf(entries),
});

export const parseSettings = (text: string | null): Settings => {
  if (text === null) {
    return { ...partsOf([]), run: { kind: "absent" } };
  }
  const entries = frontMatter(text);
  return entries === null
    ? { ...partsOf([]), run: invalid("no front matter between two --- lines") }
    : { ...partsOf(entries), run: runOf(entries) };
};
