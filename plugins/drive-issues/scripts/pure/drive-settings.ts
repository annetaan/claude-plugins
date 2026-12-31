import { MARK_LABEL } from "./issue-set.ts";
import { countOf, splitLines } from "./text.ts";

export const SETTINGS_PATH = ".claude/drive-issues-settings.md";

export type SkillEntry = {
  readonly label: string;
  readonly skill: string;
  readonly args: string;
  readonly for: string;
  readonly default: boolean;
};

export type Read<T> = { readonly lines: readonly string[] } & (
  | { readonly value: T }
  | { readonly problems: readonly string[] }
);

const problemsOf = (parts: readonly Read<unknown>[]): readonly string[] =>
  parts.flatMap((part) => ("problems" in part ? part.problems : []));

export type DriveSettings = {
  readonly runs: Read<number | null>;
  readonly excludeLabels: Read<readonly string[]>;
  readonly settledFiles: Read<readonly string[]>;
  readonly skills: Read<readonly SkillEntry[]>;
};

export type UsableSettings = {
  readonly excludeLabels: readonly string[];
  readonly settledFiles: readonly string[];
  readonly skills: readonly SkillEntry[];
};

export const usableOf = ({
  excludeLabels,
  settledFiles,
  skills,
}: DriveSettings): { readonly usable: UsableSettings } | { readonly problems: readonly string[] } =>
  "problems" in excludeLabels || "problems" in settledFiles || "problems" in skills
    ? { problems: problemsOf([excludeLabels, settledFiles, skills]) }
    : {
        usable: {
          excludeLabels: excludeLabels.value,
          settledFiles: settledFiles.value,
          skills: skills.value,
        },
      };

export const RESERVED_LABELS: readonly string[] = [
  MARK_LABEL,
  "doing",
  "driving",
  "ask",
  "decision",
  "planned",
  "deps-dashboard",
  "drive-dashboard",
  "queue-dashboard",
];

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

type Given = { readonly entries: Entries; readonly lines: readonly string[] };

const givenOf = (all: Entries, key: string): Given => {
  const entries = all.filter((each) => each.key === key);
  return { entries, lines: entries.flatMap((each) => each.lines) };
};

const problemsAt = (
  lines: readonly string[],
  problems: readonly string[],
): { readonly lines: readonly string[]; readonly problems: readonly string[] } => ({
  lines,
  problems: problems.map((problem) => `${SETTINGS_PATH}: ${problem}`),
});

const runsOf = (all: Entries): Read<number | null> => {
  const { entries, lines } = givenOf(all, "runs");
  const [entry, ...again] = entries;
  if (entry === undefined) {
    return { lines, value: null };
  }
  if (again.length > 0) {
    return problemsAt(lines, ["runs is given twice"]);
  }
  const runs = entry.lines.length === 1 ? countOf(entry.value) : null;
  return runs === null
    ? problemsAt(lines, ["runs is not a whole number from 1"])
    : { lines, value: runs };
};

type ListKey = { readonly key: string; readonly holds: string };

const EXCLUDE_LABELS: ListKey = {
  key: "exclude-labels",
  holds: "label names, such as [wontfix, idea]",
};

const SETTLED_FILES: ListKey = {
  key: "settled-files",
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

const listOf = (all: Entries, { key, holds }: ListKey): Read<readonly string[]> => {
  const { entries, lines } = givenOf(all, key);
  const [entry, ...again] = entries;
  if (entry === undefined) {
    return { lines, value: [] };
  }
  if (again.length > 0) {
    return problemsAt(lines, [`${key} is given twice`]);
  }
  const items = entry.lines.length === 1 ? listItems(entry.value) : null;
  return items === null || items.some((item) => item === "")
    ? problemsAt(lines, [`${key} is not a list of ${holds}`])
    : { lines, value: items };
};

const SKILL_FIELDS: readonly string[] = ["label", "skill", "args", "for", "default"];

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
  args: valueIn(item, "args"),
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
    ? ["the label is reserved, because drive-issues or a skill it runs uses it"]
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
      .map((name) => `"${name}" is not a field; use label, skill, args, for and default`),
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

const skillsOf = (all: Entries, excluded: readonly string[]): Read<readonly SkillEntry[]> => {
  const { entries, lines } = givenOf(all, "skills");
  const [entry, ...again] = entries;
  if (entry === undefined) {
    return problemsAt(lines, ["there is no skills list"]);
  }
  if (again.length > 0) {
    return problemsAt(lines, ["skills is given twice"]);
  }
  if (entry.value !== "") {
    return problemsAt(lines, [
      "skills has a value on its own line; its entries go on the lines below",
    ]);
  }
  const [first, ...rest] = entry.lines.slice(1).filter((line) => !isComment(line));
  if (first === undefined) {
    return problemsAt(lines, ["skills has no entry"]);
  }
  if (!ITEM_START.test(first)) {
    return problemsAt(lines, [
      "skills does not start with an entry, a line that begins with a dash and a space",
    ]);
  }
  const items = itemsOf([first, ...rest]);
  const problems = itemsProblems(items, excluded);
  return problems.length > 0
    ? problemsAt(lines, problems)
    : { lines, value: items.map(skillEntryOf) };
};

const excludeLabelsOf = (all: Entries): Read<readonly string[]> => {
  const read = listOf(all, EXCLUDE_LABELS);
  return "value" in read && sameLabel(MARK_LABEL, read.value)
    ? problemsAt(read.lines, [
        `${EXCLUDE_LABELS.key} names ${MARK_LABEL}, the label that lets a drive start an issue`,
      ])
    : read;
};

const settingsOf = (entries: Entries): DriveSettings => {
  const excludeLabels = excludeLabelsOf(entries);
  return {
    runs: runsOf(entries),
    excludeLabels,
    settledFiles: listOf(entries, SETTLED_FILES),
    skills: skillsOf(entries, "value" in excludeLabels ? excludeLabels.value : []),
  };
};

const withoutKeys = (problem: string): DriveSettings => ({
  ...settingsOf([]),
  skills: problemsAt([], [problem]),
});

export const parseSettings = (text: string | null): DriveSettings => {
  if (text === null) {
    return withoutKeys("the file is missing");
  }
  const entries = frontMatter(text);
  return entries === null
    ? withoutKeys("no front matter between two --- lines")
    : settingsOf(entries);
};
