import { LEVEL_SEATS } from "./agent-table.ts";
import { showAgents, showSeats } from "./level-file.ts";

const ENTRIES = ["standalone", "pr", "issue", "sync"] as const;

export type Entry = (typeof ENTRIES)[number];

export type RunRecord = {
  readonly start: string;
  readonly entry: Entry;
  readonly base: string;
  readonly head: string | null;
  readonly level: string;
  readonly source: string;
  readonly issue: number | null;
  readonly parent: number | null;
  readonly pr: number | null;
  readonly from: string | null;
  readonly unattended: boolean;
  readonly tmp: string | null;
};

export type RunFiles = {
  readonly design: string | null;
  readonly plan: string | null;
  readonly notes: string | null;
  readonly adaptations: string | null;
  readonly merge: string | null;
  readonly details: readonly string[];
};

export type RunFacts = {
  readonly workdir: string;
  readonly branch: string | null;
  readonly progress: readonly string[];
  readonly files: RunFiles;
};

const SOURCES: readonly string[] = ["file", "override", "default"];

const POSITIVE = /^[1-9][0-9]*$/u;

const VALUE_FLAGS = [
  "--entry",
  "--base",
  "--level",
  "--source",
  "--head",
  "--issue",
  "--parent",
  "--pr",
  "--from",
  "--tmp",
] as const;

const UNATTENDED = "--unattended";

const NUMBER_FLAGS = ["--issue", "--parent", "--pr"] as const;

const ENTRY_FLAGS: Readonly<
  Record<Entry, { readonly needs: readonly string[]; readonly may: readonly string[] }>
> = {
  standalone: { needs: [], may: ["--issue"] },
  pr: { needs: ["--pr", "--head"], may: [] },
  issue: { needs: ["--issue", "--parent", "--tmp"], may: [UNATTENDED] },
  sync: { needs: ["--parent", "--from", "--tmp"], may: [UNATTENDED] },
};

const COMMON: readonly string[] = ["--entry", "--base", "--level", "--source"];

const listed = (words: readonly string[]): string =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1] ?? ""}`;

const takes = (entry: Entry): string => {
  const { needs, may } = ENTRY_FLAGS[entry];
  const words = [...needs, ...may.map((flag) => `optionally ${flag}`)];
  return `begin --entry ${entry} takes ${listed(words)}`;
};

const isEntry = (word: string): word is Entry => (ENTRIES as readonly string[]).includes(word);

const isValueFlag = (word: string): boolean => (VALUE_FLAGS as readonly string[]).includes(word);

export const beginFlags = (args: readonly string[]): Omit<RunRecord, "start"> | string => {
  const given = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i] ?? "";
    if (word !== UNATTENDED && !isValueFlag(word)) {
      return `begin: ${word} is not a flag`;
    }
    if (given.has(word)) {
      return `begin: ${word} given twice`;
    }
    if (word === UNATTENDED) {
      given.set(word, "");
      continue;
    }
    const value = args[i + 1];
    if (value === undefined) {
      return `begin: ${word} needs a value`;
    }
    given.set(word, value);
    i += 1;
  }
  const entry = given.get("--entry") ?? "";
  if (!isEntry(entry)) {
    return "begin needs --entry standalone, pr, issue or sync";
  }
  const base = given.get("--base");
  if (base === undefined) {
    return "begin needs --base a branch";
  }
  const level = given.get("--level") ?? "";
  if (!Object.hasOwn(LEVEL_SEATS, level)) {
    return "begin needs --level standard or high";
  }
  const source = given.get("--source") ?? "";
  if (!SOURCES.includes(source)) {
    return "begin needs --source file, override or default";
  }
  for (const flag of NUMBER_FLAGS) {
    const value = given.get(flag);
    if (value !== undefined && !POSITIVE.test(value)) {
      return `begin needs ${flag} a positive integer`;
    }
  }
  const { needs, may } = ENTRY_FLAGS[entry];
  const allowed = new Set([...COMMON, ...needs, ...may]);
  if (needs.some((flag) => !given.has(flag)) || [...given.keys()].some((f) => !allowed.has(f))) {
    return takes(entry);
  }
  const text = (flag: string): string | null => given.get(flag) ?? null;
  const number = (flag: string): number | null => {
    const value = given.get(flag);
    return value === undefined ? null : Number(value);
  };
  return {
    entry,
    base,
    head: text("--head"),
    level,
    source,
    issue: number("--issue"),
    parent: number("--parent"),
    pr: number("--pr"),
    from: text("--from"),
    unattended: given.has(UNATTENDED),
    tmp: text("--tmp"),
  };
};

export const prHead = (record: Readonly<RunRecord>): readonly string[] => {
  if (record.entry === "issue") {
    return [`Implements #${record.issue}`, `Part of #${record.parent}`];
  }
  if (record.entry === "standalone" && record.issue !== null) {
    return [`Closes #${record.issue}`];
  }
  return [];
};

const textOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

const numberOrNull = (value: unknown): value is number | null =>
  value === null || (typeof value === "number" && Number.isInteger(value));

export const parseRecord = (text: string): RunRecord | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const found: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(parsed));
  const { start, entry, base, head, level, source, issue, parent, pr, from, unattended, tmp } =
    found;
  if (
    typeof start !== "string" ||
    typeof entry !== "string" ||
    !isEntry(entry) ||
    typeof base !== "string" ||
    !textOrNull(head) ||
    typeof level !== "string" ||
    typeof source !== "string" ||
    !numberOrNull(issue) ||
    !numberOrNull(parent) ||
    !numberOrNull(pr) ||
    !textOrNull(from) ||
    typeof unattended !== "boolean" ||
    !textOrNull(tmp)
  ) {
    return null;
  }
  return { start, entry, base, head, level, source, issue, parent, pr, from, unattended, tmp };
};

export const statusFields = (record: RunRecord, facts: RunFacts) => ({
  ...record,
  workdir: facts.workdir,
  branch: facts.branch,
  agents: showAgents(record.level),
  seats: showSeats(record.level),
  progress: [...facts.progress],
  files: { ...facts.files, details: [...facts.files.details] },
});
