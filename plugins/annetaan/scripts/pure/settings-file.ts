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

export type SkillEntry = {
  readonly label: string;
  readonly skill: string;
  readonly for: string;
  readonly default: boolean;
};

export type SkillMap =
  | { readonly entries: readonly SkillEntry[]; readonly lines: readonly string[] }
  | { readonly problems: readonly string[]; readonly lines: readonly string[] };

export const RESERVED_LABELS: readonly string[] = [
  "doing",
  "driving",
  "ask",
  "decision",
  "planned",
  "deps-dashboard",
  "drive-dashboard",
  "queue-dashboard",
];

export type Settings = {
  readonly run: RunSettings;
  readonly driveRuns: DriveRuns;
  readonly skills: SkillMap;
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

const SKILL_FIELDS: readonly string[] = ["label", "skill", "for", "default"];

const SKILL_NAME = /^[\w.-]+(?::[\w.-]+)?$/u;

const LABEL_NAME = /^[^,"]{1,50}$/u;

const ITEM_START = /^\s*- /u;

const SURROUNDED = /^"(.*)"$|^'(.*)'$/u;

type Field = { readonly name: string; readonly value: string };

type Item = readonly Field[];

const fieldOf = (line: string): Field => {
  const { key, value } = entryOf(line);
  const surrounded = SURROUNDED.exec(value);
  return { name: key, value: surrounded?.[1] ?? surrounded?.[2] ?? value };
};

const itemsOf = (lines: readonly string[]): readonly Item[] =>
  lines.reduce<readonly Item[]>((items, line) => {
    if (ITEM_START.test(line)) {
      return [...items, [fieldOf(line.replace(ITEM_START, ""))]];
    }
    const last = items.at(-1);
    return last === undefined ? items : [...items.slice(0, -1), [...last, fieldOf(line)]];
  }, []);

const valueIn = (item: Item, name: string): string =>
  item.find((field) => field.name === name)?.value ?? "";

const skillEntryOf = (item: Item): SkillEntry => ({
  label: valueIn(item, "label"),
  skill: valueIn(item, "skill"),
  for: valueIn(item, "for"),
  default: valueIn(item, "default") === "true",
});

const sameLabel = (label: string, others: readonly string[]): boolean =>
  others.some((other) => other.toLowerCase() === label.toLowerCase());

const labelProblems = (
  label: string,
  before: readonly string[],
  excluded: readonly string[],
): readonly string[] => [
  ...(LABEL_NAME.test(label)
    ? []
    : ["the label is not 1 to 50 characters with no comma and no double quote"]),
  ...(sameLabel(label, before) ? ["an entry above has the same label"] : []),
  ...(sameLabel(label, RESERVED_LABELS)
    ? ["the label is reserved, because the skills of annetaan use it"]
    : []),
  ...(sameLabel(label, excluded) ? ["exclude-labels names the label"] : []),
];

const itemProblems = (
  item: Item,
  before: readonly string[],
  excluded: readonly string[],
): readonly string[] => {
  const names = item.map((field) => field.name);
  const { label, skill } = skillEntryOf(item);
  const flag = item.find((field) => field.name === "default")?.value ?? "false";
  return [
    ...[...new Set(names)]
      .filter((name) => !SKILL_FIELDS.includes(name))
      .map((name) => `"${name}" is not a field; use label, skill, for and default`),
    ...SKILL_FIELDS.filter((name) => names.filter((each) => each === name).length > 1).map(
      (name) => `${name} is given twice`,
    ),
    ...["label", "skill", "for"]
      .filter((name) => valueIn(item, name).trim() === "")
      .map((name) => `${name} is missing or empty`),
    ...(label.trim() === "" ? [] : labelProblems(label, before, excluded)),
    ...(skill.trim() === "" || SKILL_NAME.test(skill)
      ? []
      : ["skill is not a skill name, such as acme:fix or fix"]),
    ...(flag === "true" || flag === "false" ? [] : ["default is not true or false"]),
  ];
};

const itemsProblems = (items: readonly Item[], excluded: readonly string[]): readonly string[] => {
  const labels = items.map((item) => valueIn(item, "label"));
  const defaults = items.filter((item) => skillEntryOf(item).default).length;
  return [
    ...items.flatMap((item, at) => {
      const label = labels[at]?.trim() ?? "";
      const where = label === "" ? `entry ${at + 1}` : `entry ${at + 1} (${label})`;
      return itemProblems(item, labels.slice(0, at), excluded).map(
        (problem) => `skills ${where}: ${problem}`,
      );
    }),
    ...(defaults === 1
      ? []
      : [`skills needs default: true on exactly one entry, and ${defaults} have it`]),
  ];
};

const skillsOf = (entries: Entries): SkillMap => {
  const given = entries.filter((each) => each.key === "skills");
  const lines = given.flatMap((each) => each.lines);
  const [entry, ...again] = given;
  if (entry === undefined) {
    return { entries: [], lines };
  }
  const malformed = (problems: readonly string[]): SkillMap => ({
    problems: problems.map((problem) => `${SETTINGS_PATH}: ${problem}`),
    lines,
  });
  if (again.length > 0) {
    return malformed(["skills is given twice"]);
  }
  if (entry.value !== "") {
    return malformed(["skills has a value on its own line; its entries go on the lines below"]);
  }
  const [first, ...rest] = entry.lines.slice(1).filter((line) => !isComment(line));
  if (first === undefined) {
    return malformed(["skills has no entry"]);
  }
  if (!ITEM_START.test(first)) {
    return malformed([
      "skills does not start with an entry, a line that begins with a dash and a space",
    ]);
  }
  const items = itemsOf([first, ...rest]);
  const problems = itemsProblems(items, listOf(entries, EXCLUDE_LABELS).items);
  return problems.length > 0 ? malformed(problems) : { entries: items.map(skillEntryOf), lines };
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
  "skills",
  "evaluated",
  "review-by",
]);

const keptOf = (entries: Entries): readonly string[] =>
  entries.filter((entry) => !SETTINGS_SKILL_KEYS.has(entry.key)).flatMap((entry) => entry.lines);

const partsOf = (entries: Entries): Omit<Settings, "run"> => ({
  driveRuns: driveRunsOf(entries),
  skills: skillsOf(entries),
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
