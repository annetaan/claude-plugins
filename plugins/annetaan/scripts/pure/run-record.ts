import {
  isLevel,
  isSource,
  levelSeats,
  showAgents,
  showSeats,
  type Level,
  type Seat,
  type Source,
} from "./agent-table.ts";
import type { PhaseEntry } from "./phases.ts";
import {
  scopesIn,
  scopeState,
  type ReviewDir,
  type Scope,
  type ScopeState,
  type TaskScope,
} from "./review-file.ts";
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

type Shared = { readonly base: string; readonly level: Level; readonly source: Source };

type Asked =
  | { readonly mode: "ask"; readonly decisions: null }
  | { readonly mode: Exclude<RunMode, "ask">; readonly decisions: Delivery };

type IssueFields = Shared & {
  readonly entry: "issue";
  readonly issue: number;
  readonly designSession: DesignSession | null;
} & Asked;

type PrMode = Extract<RunMode, "normal" | "express">;

type PrFields = Shared & {
  readonly entry: "pr";
  readonly pr: number;
  readonly head: string;
  readonly mode: PrMode;
};

type Begun = { readonly start: string; readonly phases: readonly PhaseEntry[] };

export type RunFields = IssueFields | PrFields;

export type IssueRun = Begun & IssueFields;

export type PrRun = Begun & PrFields;

export type RunRecord = IssueRun | PrRun;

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

export type Step = { readonly next: NextStep; readonly scope: Scope | null };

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

const TAKES: Readonly<Record<Entry, string>> = {
  issue: "begin --entry issue takes --issue, --mode and, unless --mode is ask, --decisions",
  pr: "begin --entry pr takes --pr, --head and --mode normal or express",
};

const isEntry = (word: string): word is Entry => (ENTRIES as readonly string[]).includes(word);

const isRunMode = (word: string): word is RunMode =>
  (RUN_MODES as readonly string[]).includes(word);

const isDelivery = (word: string): word is Delivery => isDecisions(word) && word !== "ask";

const isPrMode = (word: unknown): word is PrMode => word === "normal" || word === "express";

const askedOf = (mode: RunMode, decisions: Delivery | null): Asked | null => {
  if (mode === "ask") {
    return decisions === null ? { mode, decisions } : null;
  }
  return decisions === null ? null : { mode, decisions };
};

const isValueFlag = (word: string): boolean => (VALUE_FLAGS as readonly string[]).includes(word);

export const beginFlags = (args: readonly string[]): RunFields | string => {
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
  if (!isLevel(level)) {
    return "begin needs --level standard or high";
  }
  const source = given.get("--source") ?? "";
  if (!isSource(source)) {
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
  const shared = { base, level, source };
  const issue = given.get("--issue");
  const pr = given.get("--pr");
  const head = given.get("--head");
  if (entry === "issue") {
    const asked = askedOf(mode, decisions ?? null);
    return asked === null || issue === undefined || pr !== undefined || head !== undefined
      ? TAKES.issue
      : { entry, ...shared, issue: Number(issue), ...asked, designSession: null };
  }
  return !isPrMode(mode) ||
    pr === undefined ||
    head === undefined ||
    issue !== undefined ||
    decisions !== undefined
    ? TAKES.pr
    : { entry, ...shared, pr: Number(pr), head, mode };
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

export const prHead = (record: RunRecord): readonly string[] =>
  record.entry === "issue" ? [`Closes #${record.issue}`] : [];

const textOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

const isPositive = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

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

type Found = Readonly<Record<string, unknown>>;

const issueFieldsOf = (found: Found, shared: Shared): IssueFields | null => {
  const { issue, mode, decisions, designSession } = found;
  if (
    !isPositive(issue) ||
    typeof mode !== "string" ||
    !isRunMode(mode) ||
    !(decisions === null || (typeof decisions === "string" && isDelivery(decisions))) ||
    !designSessionOrNull(designSession)
  ) {
    return null;
  }
  const asked = askedOf(mode, decisions);
  return asked === null ? null : { entry: "issue", ...shared, issue, ...asked, designSession };
};

const prFieldsOf = (found: Found, shared: Shared): PrFields | null => {
  const { pr, head, mode } = found;
  return isPositive(pr) && typeof head === "string" && isPrMode(mode)
    ? { entry: "pr", ...shared, pr, head, mode }
    : null;
};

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
  const found: Found = Object.fromEntries(Object.entries(parsed));
  const { start, entry, base, level, source, phases } = found;
  if (
    typeof start !== "string" ||
    typeof entry !== "string" ||
    !isEntry(entry) ||
    typeof base !== "string" ||
    typeof level !== "string" ||
    !isLevel(level) ||
    typeof source !== "string" ||
    !isSource(source) ||
    !phasesOf(phases)
  ) {
    return null;
  }
  const shared = { base, level, source };
  const fields = entry === "issue" ? issueFieldsOf(found, shared) : prFieldsOf(found, shared);
  if (fields === null) {
    return null;
  }
  const record = { start, ...fields, phases };
  return Object.keys(found).every((key) => Object.hasOwn(record, key)) ? record : null;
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

const approves = (review: ReviewDir, scope: Scope): boolean =>
  scopeState(review, scope).verdict === "approve";

const taskScope = (k: number): TaskScope => `task-${k}`;

const hasDetail = (files: Readonly<RunFiles>, k: number): boolean =>
  files.details.some((path) => path.endsWith(`detail/task-${k}.md`));

const roundStep = (state: Readonly<ScopeState>, seats: readonly Seat[]): NextStep => {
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

const inScope = (record: RunRecord, state: Readonly<RunState>, scope: Scope): Step => ({
  next:
    scope === "merge" && state.files.merge === null
      ? "merge-task"
      : roundStep(scopeState(state.review, scope), levelSeats(record.level)),
  scope,
});

const outside = (next: NextStep): Step => ({ next, scope: null });

const designStep = (record: IssueRun, state: Readonly<RunState>): NextStep | null => {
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

const finishStep = (record: IssueRun, state: Readonly<RunState>): NextStep => {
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

export const nextStep = (record: RunRecord, state: Readonly<RunState>): Step => {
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
    (scope) => scope !== "merge" && approves(review, scope),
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
