import { APPROACH_KINDS, type ApproachCall } from "../../../../scripts/pure/approaches.ts";
import type { AgentName, Seat } from "../../../../scripts/pure/agent-table.ts";
import type { Read } from "../../../../scripts/pure/arguments.ts";
import type { PhaseStep } from "../../../../scripts/pure/phases.ts";
import { taskNumber, type Scope, type TaskScope } from "../../../../scripts/pure/review-file.ts";

type PlainCall = { readonly kind: "design" | "report" | "decisions" };

type ScopeCall = {
  readonly kind: "work" | "again" | "respond" | "commit";
  readonly scope: Scope;
};

type DetailCall = { readonly kind: "detail"; readonly scope: TaskScope };

type SeatCall = { readonly kind: "seat"; readonly scope: Scope; readonly seat: Seat };

export type ScopedCall = ScopeCall | DetailCall | SeatCall;

export type PromptCall = PlainCall | ScopedCall | ApproachCall;

export type PromptKind = PromptCall["kind"];

type Row = {
  readonly needs: "any run" | "issue run" | "decisions";
  readonly agent: AgentName | "workflow-reviewer" | null;
  readonly scratch: "design" | "work" | null;
  readonly tree: boolean;
};

type PlainRow = Row & { readonly takes: "nothing"; readonly phase: PhaseStep };

type ApproachRow = Row & { readonly takes: "approach"; readonly phase: PhaseStep };

type ScopedRow<Takes extends string> = Row & {
  readonly takes: Takes;
  readonly afterRound: boolean;
  readonly phase: (scope: Scope, round: number) => PhaseStep;
};

export type PromptKinds = Readonly<
  Record<PlainCall["kind"], PlainRow> &
    Record<ScopeCall["kind"], ScopedRow<"scope">> &
    Record<DetailCall["kind"], ScopedRow<"later task">> &
    Record<SeatCall["kind"], ScopedRow<"scope and seat">> &
    Record<ApproachCall["kind"], ApproachRow>
>;

const APPROACH: ApproachRow = {
  takes: "approach",
  needs: "issue run",
  agent: "workflow-approach",
  scratch: null,
  tree: false,
  phase: { close: null, open: "approaches" },
};

export const PROMPT_KINDS: PromptKinds = {
  design: {
    takes: "nothing",
    needs: "issue run",
    agent: "workflow-design",
    scratch: "design",
    tree: true,
    phase: { close: null, open: "design" },
  },
  detail: {
    takes: "later task",
    needs: "any run",
    afterRound: false,
    agent: "workflow-design",
    scratch: "design",
    tree: false,
    phase: () => ({ close: null, open: null }),
  },
  work: {
    takes: "scope",
    needs: "any run",
    afterRound: false,
    agent: "workflow-worker",
    scratch: "work",
    tree: false,
    phase: (scope) => ({ close: "all", open: scope }),
  },
  seat: {
    takes: "scope and seat",
    needs: "any run",
    afterRound: false,
    agent: "workflow-reviewer",
    scratch: null,
    tree: false,
    phase: (scope, round) => ({ close: { phase: scope }, open: `${scope}-round-${round}` }),
  },
  again: {
    takes: "scope",
    needs: "any run",
    afterRound: true,
    agent: null,
    scratch: null,
    tree: false,
    phase: (scope, round) => ({
      close: { phase: `${scope}-respond-${round - 1}` },
      open: `${scope}-round-${round}`,
    }),
  },
  respond: {
    takes: "scope",
    needs: "any run",
    afterRound: true,
    agent: null,
    scratch: null,
    tree: false,
    phase: (scope, round) => ({ close: "all", open: `${scope}-respond-${round - 1}` }),
  },
  commit: {
    takes: "scope",
    needs: "any run",
    afterRound: false,
    agent: "workflow-worker",
    scratch: null,
    tree: false,
    phase: () => ({ close: "all", open: null }),
  },
  report: {
    takes: "nothing",
    needs: "any run",
    agent: "workflow-worker",
    scratch: null,
    tree: false,
    phase: { close: "all", open: "finish" },
  },
  decisions: {
    takes: "nothing",
    needs: "decisions",
    agent: "workflow-reviewer",
    scratch: null,
    tree: false,
    phase: { close: null, open: null },
  },
  widen: { ...APPROACH },
  deepen: { ...APPROACH },
  doubt: { ...APPROACH },
};

export type CalledKind = Exclude<PromptKind, "seat" | ApproachCall["kind"]>;

export const CALLED_KINDS: readonly CalledKind[] = Object.keys(PROMPT_KINDS).filter(
  (word): word is CalledKind => word !== "seat" && !APPROACH_KINDS.includes(word),
);

const takesNothing = (kind: CalledKind): kind is PlainCall["kind"] =>
  PROMPT_KINDS[kind].takes === "nothing";

const takesScope = (kind: CalledKind): kind is ScopeCall["kind"] =>
  PROMPT_KINDS[kind].takes === "scope";

export const promptCall = (kind: CalledKind, scope: Scope | null): Read<PromptCall> => {
  if (takesNothing(kind)) {
    return scope === null ? { value: { kind } } : { problem: `${kind} takes no scope: ${scope}` };
  }
  if (scope === null) {
    return { problem: `${kind} needs a scope` };
  }
  if (takesScope(kind)) {
    return { value: { kind, scope } };
  }
  return scope === "merge" || taskNumber(scope) === 1
    ? { problem: `detail needs task-<k> with k of 2 or more: ${scope}` }
    : { value: { kind, scope } };
};
