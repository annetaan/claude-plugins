import { LEVEL_SEATS, showAgents, showSeats } from "./agent-table.ts";
import type { PhaseEntry } from "./phases.ts";
import { scopesIn, scopeState, type ReviewDir, type ScopeState } from "./review-file.ts";
import { isDecisions, type Decisions, type Runner } from "./settings-file.ts";
import { DIGIT } from "./text.ts";

const ENTRIES = ["issue", "pr"] as const;

export type Entry = (typeof ENTRIES)[number];

const RUN_MODES = ["ask", "normal", "express", "driven"] as const;

export type RunMode = (typeof RUN_MODES)[number];

export type Delivery = Exclude<Decisions, "ask">;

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
  readonly pr: number | null;
  readonly mode: RunMode;
  readonly decisions: Delivery | null;
  readonly designSession: DesignSession | null;
  readonly phases: readonly PhaseEntry[];
};

export type RunFiles = {
  readonly design: string | null;
  readonly plan: string | null;
  readonly details: readonly string[];
  readonly merge: string | null;
  readonly notApproved: string | null;
  readonly designReview: string | null;
  readonly log: string | null;
  readonly decisionsRecord: string | null;
};

export type NextStep =
  | "design"
  | "design-file"
  | "design-review"
  | "open-questions"
  | "plan-file"
  | "detail"
  | "bring-base-in"
  | "merge-task"
  | "implement"
  | "seats"
  | "verify"
  | "respond"
  | "round-cap"
  | "commit"
  | "push"
  | "decisions"
  | "done";

export type RunScope = `task-${number}` | "merge";

export type Step = { readonly next: NextStep; readonly scope: RunScope | null };

export type RunFacts = {
  readonly workdir: string;
  readonly branch: string | null;
  readonly progress: readonly string[];
  readonly dirty: boolean;
  readonly merging: boolean;
  readonly tasks: readonly string[] | null;
  readonly step: Step;
  readonly files: RunFiles;
};

export type RunState = {
  readonly branch: string | null;
  readonly progress: readonly string[];
  readonly dirty: boolean;
  readonly merging: boolean;
  readonly pushed: boolean;
  readonly tasks: readonly string[] | null;
  readonly files: Readonly<RunFiles>;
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
  "--pr",
  "--mode",
  "--decisions",
] as const;

const NUMBER_FLAGS = ["--issue", "--pr"] as const;

const ENTRY_FLAGS: Readonly<Record<Entry, readonly string[]>> = {
  issue: ["--issue", "--mode"],
  pr: ["--pr", "--head", "--mode"],
};

const ENTRY_MODES: Readonly<Record<Entry, readonly RunMode[]>> = {
  issue: RUN_MODES,
  pr: ["normal", "express"],
};

const TAKES: Readonly<Record<Entry, string>> = {
  issue: "begin --entry issue takes --issue, --mode and, unless --mode is ask, --decisions",
  pr: "begin --entry pr takes --pr, --head and --mode normal or express",
};

const COMMON: readonly string[] = ["--entry", "--base", "--level", "--source"];

const isEntry = (word: string): word is Entry => (ENTRIES as readonly string[]).includes(word);

const isRunMode = (word: string): word is RunMode =>
  (RUN_MODES as readonly string[]).includes(word);

const isDelivery = (word: string): word is Delivery => isDecisions(word) && word !== "ask";

const delivers = (entry: Entry, mode: RunMode): boolean => entry === "issue" && mode !== "ask";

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
    return "begin needs --entry issue or pr";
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
  const mode = given.get("--mode") ?? "";
  if (!isRunMode(mode)) {
    return "begin needs --mode ask, normal, express or driven";
  }
  const decisions = given.get("--decisions");
  if (decisions !== undefined && !isDelivery(decisions)) {
    return "begin needs --decisions issue or pr";
  }
  const needs = [...ENTRY_FLAGS[entry], ...(delivers(entry, mode) ? ["--decisions"] : [])];
  const allowed = new Set([...COMMON, ...needs]);
  if (
    !ENTRY_MODES[entry].includes(mode) ||
    needs.some((flag) => !given.has(flag)) ||
    [...given.keys()].some((flag) => !allowed.has(flag))
  ) {
    return TAKES[entry];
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
    pr: number("--pr"),
    mode,
    decisions: decisions ?? null,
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

export const HEAD_LINE = new RegExp(`^Closes #${DIGIT}+\\s*$`, "u");

export const prHead = (record: Readonly<RunRecord>): readonly string[] =>
  record.entry === "issue" ? [`Closes #${record.issue}`] : [];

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
    pr,
    mode,
    decisions,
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
    !numberOrNull(pr) ||
    typeof mode !== "string" ||
    !isRunMode(mode) ||
    !ENTRY_MODES[entry].includes(mode) ||
    !(decisions === null || (typeof decisions === "string" && isDelivery(decisions))) ||
    (decisions !== null) !== delivers(entry, mode) ||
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
    pr,
    mode,
    decisions,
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
  next: facts.step.next,
  files: { ...facts.files, details: [...facts.files.details] },
  scope: facts.step.scope,
});

const approves = (review: ReviewDir, scope: RunScope): boolean =>
  scopeState(review, scope).verdict === "approve";

const taskScope = (k: number): RunScope => `task-${k}`;

const isTaskScope = (scope: string): scope is RunScope => /^task-[1-9][0-9]*$/u.test(scope);

const hasDetail = (files: Readonly<RunFiles>, k: number): boolean =>
  files.details.some((path) => path.endsWith(`detail/task-${k}.md`));

const roundStep = (state: Readonly<ScopeState>, seats: readonly string[]): NextStep => {
  const { verdict, open, cap, seatFiles, evidence } = state;
  if (verdict === "approve") {
    return "commit";
  }
  const unanswered = open.some((finding) => finding.reply === null);
  if (verdict !== null && unanswered) {
    return cap ? "round-cap" : "respond";
  }
  if (seats.every((seat) => seatFiles.includes(seat))) {
    return "verify";
  }
  return verdict === null && seatFiles.length === 0 && !evidence ? "implement" : "seats";
};

const inScope = (
  record: Readonly<RunRecord>,
  state: Readonly<RunState>,
  scope: RunScope,
): Step => ({
  next:
    scope === "merge" && state.files.merge === null
      ? "merge-task"
      : roundStep(scopeState(state.review, scope), Object.keys(showSeats(record.level))),
  scope,
});

const outside = (next: NextStep): Step => ({ next, scope: null });

const designStep = (record: Readonly<RunRecord>, state: Readonly<RunState>): NextStep | null => {
  const { files, branch, tasks } = state;
  if (record.designSession === null) {
    return "design";
  }
  if (files.design === null) {
    return "design-file";
  }
  if (tasks === null || !hasDetail(files, 1)) {
    return "plan-file";
  }
  if (branch === null) {
    return files.designReview === null ? "design-review" : "open-questions";
  }
  return null;
};

const finishStep = (record: Readonly<RunRecord>, state: Readonly<RunState>): NextStep => {
  const { files, pushed } = state;
  if (files.decisionsRecord !== null) {
    return "done";
  }
  if (files.log === null) {
    return "bring-base-in";
  }
  if (!pushed) {
    return "push";
  }
  return record.decisions === null ? "done" : "decisions";
};

export const nextStep = (record: Readonly<RunRecord>, state: Readonly<RunState>): Step => {
  const { progress, dirty, merging, review, pushed, files, tasks } = state;
  if (record.entry === "pr") {
    if (merging) {
      return inScope(record, state, "merge");
    }
    if (!approves(review, "merge") && progress.length === 0) {
      return outside("bring-base-in");
    }
    return outside(pushed ? "done" : "push");
  }
  const design = designStep(record, state);
  if (design !== null) {
    return outside(design);
  }
  if (merging) {
    return inScope(record, state, "merge");
  }
  const approved = [...scopesIn(review)].filter(
    (scope) => isTaskScope(scope) && approves(review, scope),
  ).length;
  const done = Math.min(approved, progress.length);
  const count = tasks?.length ?? 0;
  if (files.notApproved !== null) {
    return dirty
      ? { next: "commit", scope: taskScope(done + 1) }
      : outside(finishStep(record, state));
  }
  if (done >= count) {
    return dirty ? inScope(record, state, taskScope(count)) : outside(finishStep(record, state));
  }
  const k = done + 1;
  return k >= 2 && !hasDetail(files, k)
    ? { next: "detail", scope: taskScope(k) }
    : inScope(record, state, taskScope(k));
};
