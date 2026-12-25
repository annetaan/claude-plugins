import type { AgentName, Seat } from "./agent-table.ts";
import type { PhaseStep } from "./phases.ts";
import { isScope, noSuchScope, taskNumber, type Scope, type TaskScope } from "./review-file.ts";

type PlainCall = { readonly kind: "design" | "design-review" | "report" | "decisions" };

type ScopeCall = {
  readonly kind: "work" | "again" | "respond" | "commit";
  readonly scope: Scope;
};

type DetailCall = { readonly kind: "detail"; readonly scope: TaskScope };

type SeatCall = { readonly kind: "seat"; readonly scope: Scope; readonly seat: Seat };

export type ScopedCall = ScopeCall | DetailCall | SeatCall;

export type PromptCall = PlainCall | ScopedCall;

export type PromptKind = PromptCall["kind"];

type Row = {
  readonly needs: "any run" | "issue run" | "decisions";
  readonly agent: AgentName | "workflow-reviewer" | null;
  readonly scratch: "design" | "work" | null;
  readonly tree: boolean;
};

type PlainRow = Row & { readonly takes: "nothing"; readonly phase: PhaseStep };

type ScopedRow<Takes extends string> = Row & {
  readonly takes: Takes;
  readonly afterRound: boolean;
  readonly phase: (scope: Scope, round: number) => PhaseStep;
};

export type PromptKinds = Readonly<
  Record<PlainCall["kind"], PlainRow> &
    Record<ScopeCall["kind"], ScopedRow<"scope">> &
    Record<DetailCall["kind"], ScopedRow<"later task">> &
    Record<SeatCall["kind"], ScopedRow<"scope and seat">>
>;

export const PROMPT_KINDS: PromptKinds = {
  design: {
    takes: "nothing",
    needs: "issue run",
    agent: "workflow-design",
    scratch: "design",
    tree: true,
    phase: { close: null, open: "design" },
  },
  "design-review": {
    takes: "nothing",
    needs: "issue run",
    agent: "workflow-design-reviewer",
    scratch: null,
    tree: true,
    phase: { close: "others", open: "design-review" },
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
};

const isPromptKind = (word: string): word is PromptKind => Object.hasOwn(PROMPT_KINDS, word);

const takesNothing = (kind: PromptKind): kind is PlainCall["kind"] =>
  PROMPT_KINDS[kind].takes === "nothing";

const takesScope = (kind: PromptKind): kind is ScopeCall["kind"] =>
  PROMPT_KINDS[kind].takes === "scope";

export const promptCall = (words: readonly string[]): PromptCall | string | null => {
  const [kind = "", word] = words;
  if (!isPromptKind(kind) || kind === "seat") {
    return null;
  }
  if (takesNothing(kind)) {
    return words.length === 1 ? { kind } : null;
  }
  if (word === undefined || words.length > 2) {
    return null;
  }
  if (!isScope(word)) {
    return noSuchScope(word);
  }
  if (takesScope(kind)) {
    return { kind, scope: word };
  }
  return word === "merge" || taskNumber(word) === 1
    ? `detail needs task-<k> with k of 2 or more: ${word}`
    : { kind, scope: word };
};
