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
import type { Read } from "./arguments.ts";
import type { PhaseEntry } from "./phases.ts";
import {
  scopesIn,
  scopeState,
  type ReviewDir,
  type Scope,
  type ScopeState,
  type TaskScope,
} from "./review-file.ts";
import type { Decisions, Runner } from "./settings-file.ts";
import { DIGIT } from "./text.ts";

export const ENTRIES = ["issue", "pr"] as const;

export type Entry = (typeof ENTRIES)[number];

export const RUN_MODES = ["ask", "normal", "auto", "driven"] as const;

export type RunMode = (typeof RUN_MODES)[number];

export const isAuto = (mode: RunMode): boolean => mode === "auto" || mode === "driven";

export const DELIVERIES = ["issue", "pr"] as const satisfies readonly Decisions[];

export type Delivery = (typeof DELIVERIES)[number];

export type DesignSession =
  | { readonly runner: Extract<Runner, "agy">; readonly conversationId: string }
  | { readonly runner: Extract<Runner, "claude">; readonly conversationId: null };

export type RecordedPull = { readonly number: number; readonly commit: string };

type Shared = { readonly base: string; readonly level: Level; readonly source: Source };

type Asked =
  | { readonly mode: "ask"; readonly decisions: null }
  | { readonly mode: Exclude<RunMode, "ask">; readonly decisions: Delivery };

type IssueFields = Shared & {
  readonly entry: "issue";
  readonly issue: number;
  readonly designSession: DesignSession | null;
  readonly pullRequest: RecordedPull | null;
} & Asked;

type PrMode = Extract<RunMode, "normal" | "auto">;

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
  readonly log: string | null;
  readonly decisions: string | null;
};

export type NextStep =
  | "design"
  | "approaches"
  | "design-file"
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
  | "pull-request"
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
  readonly commit: string;
  readonly progress: readonly string[];
  readonly dirty: boolean;
  readonly merging: boolean;
  readonly pushed: boolean;
  readonly delivered: string | null;
  readonly tasks: readonly string[] | null;
  readonly fork: boolean;
  readonly designed: boolean;
  readonly files: Readonly<RunFiles>;
  readonly review: ReviewDir;
};

const TAKES: Readonly<Record<Entry, string>> = {
  issue: "begin --entry issue takes --issue, --mode and, unless --mode is ask, --decisions",
  pr: "begin --entry pr takes --pr, --head and --mode normal or auto",
};

const isEntry = (word: string): word is Entry => (ENTRIES as readonly string[]).includes(word);

const isRunMode = (word: string): word is RunMode =>
  (RUN_MODES as readonly string[]).includes(word);

const isDelivery = (word: string): word is Delivery =>
  (DELIVERIES as readonly string[]).includes(word);

const isPrMode = (word: unknown): word is PrMode => word === "normal" || word === "auto";

const askedOf = (mode: RunMode, decisions: Delivery | null): Asked | null => {
  if (mode === "ask") {
    return decisions === null ? { mode, decisions } : null;
  }
  return decisions === null ? null : { mode, decisions };
};

export type BeginFlags = {
  readonly "--entry": Entry;
  readonly "--base": string;
  readonly "--level": Level;
  readonly "--source": Source;
  readonly "--pr": number | null;
  readonly "--head": string | null;
  readonly "--issue": number | null;
  readonly "--mode": RunMode;
  readonly "--decisions": Delivery | null;
};

export const beginFields = (given: BeginFlags): Read<RunFields> => {
  const { "--entry": entry, "--issue": issue, "--pr": pr, "--head": head } = given;
  const { "--mode": mode, "--decisions": decisions } = given;
  const shared = { base: given["--base"], level: given["--level"], source: given["--source"] };
  if (entry === "issue") {
    const asked = askedOf(mode, decisions);
    return asked === null || issue === null || pr !== null || head !== null
      ? { problem: TAKES.issue }
      : { value: { entry, ...shared, issue, ...asked, designSession: null, pullRequest: null } };
  }
  return !isPrMode(mode) || pr === null || head === null || issue !== null || decisions !== null
    ? { problem: TAKES.pr }
    : { value: { entry, ...shared, pr, head, mode } };
};

export const designSessionOf = (runner: Runner, id: string | null): Read<DesignSession> => {
  if (runner === "agy" && id !== null && id.trim() !== "") {
    return { value: { runner, conversationId: id } };
  }
  return runner === "claude" && id === null
    ? { value: { runner, conversationId: null } }
    : { problem: "design-session needs agy <conversationId> or claude" };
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

const recordedPullOrNull = (value: unknown): value is RecordedPull | null => {
  if (value === null) {
    return true;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const found: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(value));
  const { number, commit } = found;
  return (
    Object.keys(found).length === 2 &&
    isPositive(number) &&
    typeof commit === "string" &&
    commit !== ""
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
  const { issue, mode, decisions, designSession, pullRequest } = found;
  if (
    !isPositive(issue) ||
    typeof mode !== "string" ||
    !isRunMode(mode) ||
    !(decisions === null || (typeof decisions === "string" && isDelivery(decisions))) ||
    !designSessionOrNull(designSession) ||
    !recordedPullOrNull(pullRequest)
  ) {
    return null;
  }
  const asked = askedOf(mode, decisions);
  return asked === null
    ? null
    : { entry: "issue", ...shared, issue, ...asked, designSession, pullRequest };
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
  const { files, branch, tasks, fork, designed } = state;
  if (record.designSession === null) {
    return "design";
  }
  if (files.design === null && fork) {
    return "approaches";
  }
  if (!designed) {
    return "design-file";
  }
  if (tasks === null || !hasDetail(files, 1)) {
    return "plan-file";
  }
  return branch === null ? "open-questions" : null;
};

const finishStep = (record: IssueRun, state: Readonly<RunState>): NextStep => {
  const { files, commit, pushed, delivered } = state;
  if (record.pullRequest?.commit === commit) {
    return record.decisions === null || delivered === commit ? "done" : "decisions";
  }
  if (files.log === null) {
    return "bring-base-in";
  }
  return pushed ? "pull-request" : "push";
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

export type ListedPull = {
  readonly number: number;
  readonly url: string;
  readonly state: string;
  readonly headRefOid: string;
  readonly isCrossRepository: boolean;
};

export const runPull = (pulls: readonly ListedPull[], head: string): ListedPull | null => {
  const own = pulls.filter((pull) => !pull.isCrossRepository);
  return (
    own.find((pull) => pull.state === "OPEN") ??
    own.find((pull) => pull.headRefOid === head) ??
    null
  );
};
