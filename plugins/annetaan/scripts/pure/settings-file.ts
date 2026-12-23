import { LEVEL_SEATS } from "./agent-table.ts";
import { countOf, splitLines } from "./text.ts";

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

export type DriveRuns = {
  readonly runs: number | null;
  readonly problem: string | null;
  readonly lines: readonly string[];
};

export type IssueSettings =
  | { readonly excludeLabels: readonly string[]; readonly settledFiles: readonly string[] }
  | { readonly problems: readonly string[] };

export type Settings = {
  readonly run: RunSettings;
  readonly driveRuns: DriveRuns;
  readonly issues: IssueSettings;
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

const frontMatter = (text: string): Entries | null => {
  const lines = splitLines(text);
  const close = lines.indexOf("---", 1);
  if (lines[0] !== "---" || close === -1) {
    return null;
  }
  return lines.slice(1, close).reduce<Entries>((entries, line) => {
    if (line.trim() === "") {
      return entries;
    }
    if (!/^\s/u.test(line)) {
      return [...entries, entryOf(line)];
    }
    const last = entries.at(-1);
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
    return at === -1 ? [] : [[line.slice(0, at).trim(), line.slice(at + 1).trim()] as const];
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

const driveRunsOf = (all: Entries): DriveRuns => {
  const entries = all.filter((each) => each.key === "drive-runs");
  const lines = entries.flatMap((each) => each.lines);
  const [entry, ...again] = entries;
  if (entry === undefined) {
    return { runs: null, problem: null, lines };
  }
  if (again.length > 0) {
    return { runs: null, problem: `${SETTINGS_PATH}: drive-runs is given twice`, lines };
  }
  const runs = entry.lines.length === 1 ? countOf(entry.value) : null;
  return {
    runs,
    problem: runs === null ? `${SETTINGS_PATH}: drive-runs is not a whole number from 1` : null,
    lines,
  };
};

type ListKey = { readonly key: string; readonly holds: string };

const EXCLUDE_LABELS: ListKey = {
  key: "exclude-labels",
  holds: "label names, such as [wontfix, idea]",
};

const SETTLED_FILES: ListKey = {
  key: "merge-resolver-files",
  holds: "file paths, such as [package-lock.json, packages/*/version.json]",
};

const QUOTED = /^"([^"\\]*)"$|^'([^']*)'$/u;

const PLAIN = /^[^\s,[\]{}"'#][^,[\]{}"']*$/u;

const listItems = (value: string): readonly string[] | null => {
  if (!value.startsWith("[") || !value.endsWith("]")) {
    return null;
  }
  const inner = value.slice(1, -1).trim();
  if (inner === "") {
    return [];
  }
  const items: string[] = [];
  for (const raw of inner.split(",")) {
    const item = raw.trim();
    const quoted = QUOTED.exec(item);
    if (quoted !== null) {
      items.push(quoted[1] ?? quoted[2] ?? "");
    } else if (PLAIN.test(item)) {
      items.push(item);
    } else {
      return null;
    }
  }
  return items;
};

type Listed = { readonly items: readonly string[]; readonly problems: readonly string[] };

const listOf = (entries: Entries, { key, holds }: ListKey): Listed => {
  const [entry, ...again] = entries.filter((each) => each.key === key);
  if (entry === undefined) {
    return { items: [], problems: [] };
  }
  if (again.length > 0) {
    return { items: [], problems: [`${SETTINGS_PATH}: ${key} is given twice`] };
  }
  const items = entry.lines.length === 1 ? listItems(entry.value) : null;
  return items === null || items.some((item) => item === "")
    ? { items: [], problems: [`${SETTINGS_PATH}: ${key} is not a list of ${holds}`] }
    : { items, problems: [] };
};

const issuesOf = (entries: Entries): IssueSettings => {
  const labels = listOf(entries, EXCLUDE_LABELS);
  const files = listOf(entries, SETTLED_FILES);
  const problems = [...labels.problems, ...files.problems];
  return problems.length > 0
    ? { problems }
    : { excludeLabels: labels.items, settledFiles: files.items };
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
  "drive-runs",
  "evaluated",
  "review-by",
]);

const keptOf = (entries: Entries): readonly string[] =>
  entries.filter((entry) => !SETTINGS_SKILL_KEYS.has(entry.key)).flatMap((entry) => entry.lines);

const partsOf = (entries: Entries): Omit<Settings, "run"> => ({
  driveRuns: driveRunsOf(entries),
  issues: issuesOf(entries),
  mergeResolver: mergeResolverOf(entries),
  kept: keptOf(entries),
});

export const parseSettings = (text: string | null): Settings => {
  if (text === null) {
    return { ...partsOf([]), run: { kind: "absent" } };
  }
  const entries = frontMatter(text);
  if (entries === null) {
    const why = "no front matter between two --- lines";
    return {
      ...partsOf([]),
      run: invalid(why),
      issues: { problems: [`${SETTINGS_PATH} has ${why}`] },
    };
  }
  return { ...partsOf(entries), run: runOf(entries) };
};
