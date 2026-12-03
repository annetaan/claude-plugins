import { LEVEL_SEATS } from "./agent-table.ts";
import { showAgents, showSeats, type Runner } from "./level-file.ts";
import type { PhaseEntry } from "./phases.ts";
import { FENCE, scopesIn, scopeState, type ReviewDir } from "./review-file.ts";
import { splitLines } from "./text.ts";

const ENTRIES = ["standalone", "pr", "issue", "sync"] as const;

export type Entry = (typeof ENTRIES)[number];

export type DesignSession =
  | { readonly runner: Extract<Runner, "agy">; readonly conversationId: string }
  | { readonly runner: Extract<Runner, "claude">; readonly conversationId: null };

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
  readonly tmp: string | null;
  readonly designSession: DesignSession | null;
  readonly phases: readonly PhaseEntry[];
};

export type RunFiles = {
  readonly design: string | null;
  readonly plan: string | null;
  readonly notes: string | null;
  readonly adaptations: string | null;
  readonly merge: string | null;
  readonly details: readonly string[];
};

export type NextStep = "design" | `task-${number}` | "integration" | "merge" | "finish";

export type RunFacts = {
  readonly workdir: string;
  readonly branch: string | null;
  readonly progress: readonly string[];
  readonly dirty: boolean;
  readonly merging: boolean;
  readonly tasks: readonly string[] | null;
  readonly next: NextStep | null;
  readonly files: RunFiles;
};

export type RunState = {
  readonly branch: string | null;
  readonly progress: readonly string[];
  readonly dirty: boolean;
  readonly merging: boolean;
  readonly files: Readonly<RunFiles>;
  readonly tasks: readonly string[] | null;
  readonly review: ReviewDir;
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

const NUMBER_FLAGS = ["--issue", "--parent", "--pr"] as const;

const ENTRY_FLAGS: Readonly<
  Record<Entry, { readonly needs: readonly string[]; readonly may: readonly string[] }>
> = {
  standalone: { needs: [], may: ["--issue"] },
  pr: { needs: ["--pr", "--head"], may: [] },
  issue: { needs: ["--issue", "--parent", "--tmp"], may: [] },
  sync: { needs: ["--parent", "--from", "--tmp"], may: [] },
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

export const beginFlags = (
  args: readonly string[],
): Omit<RunRecord, "start" | "phases"> | string => {
  const given = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i] ?? "";
    if (!isValueFlag(word)) {
      return `begin: ${word} is not a flag`;
    }
    if (given.has(word)) {
      return `begin: ${word} given twice`;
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
    tmp: text("--tmp"),
    designSession: null,
  };
};

export const designSessionArgs = (args: readonly string[]): DesignSession | string => {
  const [runner, id] = args;
  if (args.length === 2 && runner === "agy" && id !== undefined && id.trim() !== "") {
    return { runner, conversationId: id };
  }
  if (args.length === 1 && runner === "claude") {
    return { runner, conversationId: null };
  }
  return "design-session needs agy <conversationId> or claude";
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

const designSessionOrNull = (value: unknown): value is DesignSession | null => {
  if (value === null) {
    return true;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const found: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(value));
  const { runner, conversationId } = found;
  return (
    Object.keys(found).length === 2 &&
    ((runner === "agy" && typeof conversationId === "string" && conversationId.trim() !== "") ||
      (runner === "claude" && conversationId === null))
  );
};

const PHASE_KEYS: readonly string[] = ["phase", "start", "end"];

const isPhaseEntry = (value: unknown): value is PhaseEntry => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const found: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(value));
  const { phase, start, end } = found;
  return (
    Object.keys(found).length === PHASE_KEYS.length &&
    Object.keys(found).every((key) => PHASE_KEYS.includes(key)) &&
    typeof phase === "string" &&
    typeof start === "string" &&
    textOrNull(end)
  );
};

const phasesOf = (value: unknown): value is readonly PhaseEntry[] =>
  Array.isArray(value) && value.every(isPhaseEntry);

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
  const {
    start,
    entry,
    base,
    head,
    level,
    source,
    issue,
    parent,
    pr,
    from,
    tmp,
    designSession,
    phases,
  } = found;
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
    !textOrNull(tmp) ||
    !designSessionOrNull(designSession) ||
    !phasesOf(phases)
  ) {
    return null;
  }
  return {
    start,
    entry,
    base,
    head,
    level,
    source,
    issue,
    parent,
    pr,
    from,
    tmp,
    designSession,
    phases,
  };
};

export const statusFields = (record: RunRecord, facts: RunFacts) => ({
  ...record,
  phases: record.phases.map((entry) => ({ ...entry })),
  workdir: facts.workdir,
  branch: facts.branch,
  agents: showAgents(record.level),
  seats: showSeats(record.level),
  progress: [...facts.progress],
  dirty: facts.dirty,
  merging: facts.merging,
  tasks: facts.tasks === null ? null : [...facts.tasks],
  next: facts.next,
  files: { ...facts.files, details: [...facts.files.details] },
});

const TASK_HEADING = /^### ([1-9][0-9]*)\.\s+(\S.*)$/u;

export const planTasks = (text: string): readonly string[] | null => {
  const found: { readonly k: number; readonly name: string }[] = [];
  let fenced = false;
  let inTasks = false;
  let seen = false;
  for (const line of splitLines(text)) {
    if (FENCE.test(line)) {
      fenced = !fenced;
    } else if (!fenced && line.startsWith("## ")) {
      inTasks = !seen && line.slice(3).trim() === "Tasks";
      seen ||= inTasks;
    } else if (!fenced && inTasks) {
      const heading = TASK_HEADING.exec(line);
      if (heading !== null) {
        found.push({ k: Number(heading[1]), name: (heading[2] ?? "").trim() });
      }
    }
  }
  return found.length > 0 && found.every((task, i) => task.k === i + 1)
    ? found.map((task) => task.name)
    : null;
};

const approves = (review: ReviewDir, scope: string): boolean =>
  scopeState(review, scope).verdict === "approve";

export const nextStep = (
  record: Readonly<RunRecord>,
  state: Readonly<RunState>,
): NextStep | null => {
  const { progress, dirty, merging, files, tasks, review } = state;
  if (record.entry === "pr" || record.entry === "sync") {
    return !merging && approves(review, "merge") ? "finish" : "merge";
  }
  if (
    files.plan === null ||
    (record.entry === "standalone" && (files.design === null || state.branch === null))
  ) {
    return "design";
  }
  if (merging) {
    return "merge";
  }
  const scopes = scopesIn(review);
  const approved = [...scopes].filter(
    (scope) => scope.startsWith("task-") && approves(review, scope),
  ).length;
  const done = Math.min(approved, progress.length);
  const following: NextStep = `task-${done + 1}`;
  const integration = !approves(review, "integration") || dirty ? "integration" : "finish";
  if (tasks !== null) {
    if (done < tasks.length) {
      return following;
    }
    return tasks.length >= 2 ? integration : "finish";
  }
  if (scopes.has("integration")) {
    return integration;
  }
  return approved > progress.length || scopes.has(following) ? following : null;
};
