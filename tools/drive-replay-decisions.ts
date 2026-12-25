import { isDeepStrictEqual } from "node:util";
import { DEPS_TRIES, depsLockOf } from "../plugins/drive-issues/scripts/pure/deps-dashboard.ts";
import {
  claimStep,
  type ClaimAction,
  type ClaimEnd,
  type ClaimNext,
  type Move,
} from "../plugins/drive-issues/skills/drive/scripts/pure/claim.ts";
import {
  contestedIssuesOf,
  silentMachinesOf,
  takeable,
} from "../plugins/drive-issues/skills/drive/scripts/pure/dashboard.ts";
import {
  giveBackStep,
  wayOf,
  type GiveBackAction,
  type GiveBackEnd,
  type GiveBackNext,
  type Way,
} from "../plugins/drive-issues/skills/drive/scripts/pure/give-back.ts";
import {
  plan,
  surveyOf,
  type Plan,
} from "../plugins/drive-issues/skills/drive/scripts/pure/pick.ts";
import { takenFrom } from "../plugins/drive-issues/skills/drive/scripts/pure/standing.ts";
import {
  claimFrom,
  heartbeatsFrom,
  lockCommentsFrom,
  msOf,
  stepFrom,
  terminalName,
  tickStateFrom,
  type CommentsRead,
  type ModelIssue,
  type ModelMachine,
  type ModelOp,
  type ModelTerminal,
  type State,
  type Ticking,
  type World,
} from "./drive-replay-state.ts";

export type Compared = {
  readonly decision: string;
  readonly row: string;
  readonly input: unknown;
  readonly model: unknown;
  readonly code: unknown;
};

export const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  lock: ["none", "held", "expired"],
  silent: ["none", "some", "giving the issue back"],
  contested: ["none", "some"],
  standing: [
    "out",
    "running",
    "released",
    "elsewhere",
    "person",
    "announced",
    "free",
    "orphan",
    "silent",
  ],
  outcome: [
    "finished",
    "released",
    "cut",
    "superseded",
    "going",
    "asks",
    "error",
    "ended",
    "exited",
  ],
  "held back": ["current", "nothing due", "something due"],
  "deps phase": ["start", "going", "pick", "pick by the own count"],
  terminal: ["stays", "removed", "Release", "Return", "Finish"],
  claim: ["free", "orphan", "takeover"],
  TakeoverCheck: ["goes on", "orphan goes on", "dropped"],
  ClaimRead: [
    "free goes on",
    "free taken by a person",
    "free forestalled",
    "free gone",
    "orphan goes on",
    "orphan dropped",
    "takeover goes on",
  ],
  ClaimCheck: [
    "started",
    "won against a rival",
    "lost to a rival",
    "undone for ask",
    "left to a person",
  ],
  RecoverRead: ["undone", "left"],
  GiveBackCheck: ["Release", "Return", "Finish", "contested"],
  ReleaseClaim: ["edit"],
  ReturnClaim: ["returned"],
  FinishClaim: ["edit"],
};

const sorted = <T extends string | number>(items: Iterable<T>): readonly T[] =>
  [...items].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));

const naming = (step: string, logins: readonly string[]): string =>
  [step, ...sorted(logins)].join(" ");

const namingTarget = (step: string, orphan: boolean, gone: readonly string[]): string =>
  naming(orphan ? `${step} orphan` : step, gone);

const modelStep = (op: ModelOp): string => {
  switch (op.tag) {
    case "GiveBackCheck":
      return `${op.tag} ${op.value.kind.tag}`;
    case "TakeoverAnnounce":
    case "ClaimRemoveDead":
      return naming(op.tag, op.value.gone);
    case "TakeoverCheck":
    case "ClaimRead":
      return namingTarget(op.tag, op.value.path === "orphan", op.value.gone);
    default:
      return op.tag;
  }
};

const modelSteps = (ops: readonly ModelOp[]): readonly string[] =>
  ops.flatMap((op) => {
    if (op.tag !== "ClaimDriving") {
      return [modelStep(op)];
    }
    return op.value.marked ? ["started"] : [op.tag, "started"];
  });

const claimSteps = (move: Move<ClaimNext, ClaimAction, ClaimEnd>): readonly string[] => {
  const actions = move.actions.map((action) => {
    switch (action.do) {
      case "TakeoverAnnounce":
        return naming(action.do, action.from);
      case "ClaimRemoveDead":
        return naming(action.do, action.logins);
      default:
        return action.do;
    }
  });
  if ("end" in move) {
    return move.end === "started" ? [...actions, "started"] : actions;
  }
  const { next } = move;
  switch (next.step) {
    case "TakeoverCheck":
    case "ClaimRead":
      return [...actions, namingTarget(next.step, next.orphan, next.gone)];
    default:
      return [...actions, next.step];
  }
};

type GiveBackMove = Move<GiveBackNext, GiveBackAction, GiveBackEnd>;

const giveBackSteps = (
  move: GiveBackMove,
  unmodelled: readonly GiveBackAction["do"][],
): readonly string[] => {
  const actions = move.actions
    .map((action) => action.do)
    .filter((action) => !unmodelled.includes(action));
  if ("end" in move) {
    return actions;
  }
  const { next } = move;
  return [
    ...actions,
    next.step === "GiveBackCheck" ? `${next.step} ${next.kind}` : String(next.step),
  ];
};

const commentsReadOf = ({ phase }: ModelMachine): CommentsRead => {
  if (phase.tag !== "CommentsRead") {
    throw new Error(`readsIssues left a machine in ${phase.tag}, not in CommentsRead`);
  }
  return phase.value;
};

const tickingOf = ({ phase }: ModelMachine): Ticking => {
  if (phase.tag !== "Ticking") {
    throw new Error(`a step of a tick met a machine in ${phase.tag}, not in Ticking`);
  }
  return phase.value;
};

const found = <K, V>(items: ReadonlyMap<K, V>, key: K): V => {
  const item = items.get(key);
  if (item === undefined) {
    throw new Error(`the trace holds nothing for ${String(key)}`);
  }
  return item;
};

const someOf = (items: readonly unknown[]): string => (items.length > 0 ? "some" : "none");

const startsIn = ({ version, starts, counted }: ModelMachine, number: number): number =>
  counted === version ? found(starts, number) : 0;

const phaseRow = (
  { deps, stale, judged }: Ticking["survey"],
  { tries }: World,
  machine: ModelMachine,
): string => {
  const onlyOwnCount = stale.some((number) => {
    const shared = found(tries, number);
    return (
      startsIn(machine, number) >= DEPS_TRIES &&
      (shared.version !== machine.version || shared.total < DEPS_TRIES)
    );
  });
  const closesDeps = judged.some(({ terminal }) => terminal.deps);
  return deps === "pick" && onlyOwnCount && !closesDeps ? "pick by the own count" : deps;
};

const queuedFor = ({ id }: ModelTerminal, ops: readonly ModelOp[]): readonly ModelOp[] => {
  const at = ops.findIndex(
    (op) =>
      (op.tag === "Removed" && op.value === id) ||
      (op.tag === "GiveBackCheck" && op.value.terminal === id),
  );
  if (at === -1) {
    return [];
  }
  return ops.slice(ops[at]?.tag === "Removed" ? at : at - 1, at + 1);
};

const terminalRow = (queued: readonly ModelOp[]): string => {
  const last = queued.at(-1);
  if (last === undefined) {
    return "stays";
  }
  return last.tag === "GiveBackCheck" ? last.value.kind.tag : "removed";
};

const stepsOfWay = (way: Way, told: boolean, login: string): readonly string[] => {
  switch (way.to) {
    case "goes-on":
      return [];
    case "close":
      return way.actions.map((action) => action.do).filter((action) => action !== "LetGo");
    case "give-back":
      return giveBackSteps(
        giveBackStep(
          way.kind === "Finish"
            ? { step: "FinishRead", commented: told }
            : { step: "GiveBack", kind: way.kind },
          login,
        ),
        ["LetGo"],
      );
  }
};

const picksIn = ({ starts, shared }: Plan): string => {
  if (starts.some(({ kind }) => kind === "deps")) {
    return "deps";
  }
  return starts.length + shared.length === 0 ? "nothing" : "runs";
};

const tickCompared = (world: World, next: World, login: string): readonly Compared[] => {
  const machine = found(world.machines, login);
  const read = commentsReadOf(machine);
  const { survey: model, ops } = tickingOf(found(next.machines, login));
  const issues = [...world.issues];
  const heartbeats = heartbeatsFrom(read.heartbeats, read.now);
  const silent = silentMachinesOf(heartbeats, login);
  const contested = contestedIssuesOf(heartbeats, login);
  const lock = depsLockOf(lockCommentsFrom(read.locks), msOf(read.now));
  const step = stepFrom(world, machine, heartbeats, lock.holder, msOf(read.now));
  const tick = tickStateFrom(world, machine, login, {
    silent,
    contested,
    depsLocked: lock.holder !== null,
    behind: step.kind !== "current",
    nowMs: msOf(read.now),
  });
  const code = surveyOf(tick);
  const due = picksIn(plan({ ...tick, behind: false }));
  const holder = model.lock.holder.id === -1 ? null : model.lock.holder.id;
  const heartbeatInput = { now: read.now, heartbeats: read.heartbeats };
  const surveyInput = { ...heartbeatInput, issues: world.issues, terminals: machine.terminals };
  const readingInput = { ...surveyInput, stale: world.stale, version: machine.version };
  const perIssue = issues.flatMap(([number, issue]): readonly Compared[] => {
    const modelSilent = sorted(found(model.silent, number));
    const modelContested = sorted(found(model.contested, number));
    const standing = found(model.standings, number).tag.toLowerCase();
    return [
      {
        decision: "silent",
        row:
          modelSilent.length === 0 && [...silent.values()].includes(number)
            ? "giving the issue back"
            : someOf(modelSilent),
        input: { issue: number, ...heartbeatInput },
        model: modelSilent,
        code: sorted([...issue.assigned.keys()].filter((each) => takeable(silent, number, each))),
      },
      {
        decision: "contested",
        row: someOf(modelContested),
        input: { issue: number, ...heartbeatInput },
        model: modelContested,
        code: sorted(contested.get(number) ?? []),
      },
      ...(issue.open
        ? [
            {
              decision: "standing",
              row: standing,
              input: { issue: number, ...surveyInput },
              model: standing,
              code: code.standings.get(number),
            },
          ]
        : []),
    ];
  });
  const perTerminal = model.judged.flatMap(({ terminal, outcome }): readonly Compared[] => {
    const judged = code.judged.find((each) => each.terminal.terminal === terminalName(terminal.id));
    const input = {
      terminal,
      issue: world.issues.get(terminal.issue),
      heartbeats: read.heartbeats,
    };
    const queued = queuedFor(terminal, ops);
    return [
      { decision: "outcome", row: outcome, input, model: outcome, code: judged?.outcome },
      {
        decision: "terminal",
        row: terminalRow(queued),
        input,
        model: modelSteps(queued),
        code:
          judged === undefined
            ? null
            : stepsOfWay(
                wayOf(judged, tick.ends.get(terminal.issue), tick.shown),
                terminal.told,
                login,
              ),
      },
    ];
  });
  const claims = ops.flatMap((op, index): readonly Compared[] => {
    if (op.tag !== "TakeoverAnnounce" && op.tag !== "ClaimRead") {
      return [];
    }
    const { issue } = op.value;
    const { assignees } = found(world.issues, issue);
    const takeover = op.tag === "TakeoverAnnounce";
    return [
      {
        decision: "claim",
        row: takeover ? "takeover" : op.value.path,
        input: { issue, ...surveyInput },
        model: modelSteps(ops.slice(index, takeover ? index + 2 : index + 1)),
        code: claimSteps(
          claimStep(
            {
              step: "Claim",
              gone: assignees.filter((each) => takeable(silent, issue, each)),
              orphan: code.standings.get(issue) === "orphan",
            },
            login,
          ),
        ),
      },
    ];
  });
  return [
    {
      decision: "lock",
      row: holder !== null ? "held" : model.lock.expiredIds.length > 0 ? "expired" : "none",
      input: { now: read.now, locks: read.locks },
      model: { holder, expiredIds: sorted(model.lock.expiredIds) },
      code: { holder: lock.holder?.commentId ?? null, expiredIds: sorted(lock.expiredIds) },
    },
    ...perIssue,
    {
      decision: "free slots",
      row: String(model.free),
      input: surveyInput,
      model: model.free,
      code: code.free,
    },
    {
      decision: "held back",
      row: model.behind ? (due === "nothing" ? "nothing due" : "something due") : "current",
      input: {
        ...readingInput,
        locks: read.locks,
        lastRun: world.lastRun,
        label: machine.label,
        depsVersion: machine.depsVersion,
        starts: machine.starts,
      },
      model: { behind: model.behind, starts: model.behind ? "nothing" : due },
      code: { behind: tick.behind, starts: picksIn(plan(tick)) },
    },
    {
      decision: "deps phase",
      row: phaseRow(model, world, machine),
      input: {
        ...readingInput,
        locks: read.locks,
        tries: world.tries,
        depsVersion: machine.depsVersion,
        starts: machine.starts,
        counted: machine.counted,
      },
      model: model.deps,
      code: code.deps,
    },
    {
      decision: "stale",
      row: someOf(model.stale),
      input: readingInput,
      model: sorted(model.stale),
      code: sorted(code.stale.map((issue) => issue.number)),
    },
    {
      decision: "taken by hand",
      row: someOf(model.takenByHand),
      input: { issues: world.issues },
      model: sorted(model.takenByHand),
      code: sorted(code.takenByHand),
    },
    ...perTerminal,
    ...claims,
  ];
};

const NOT_IN_A_STEP: readonly GiveBackAction["do"][] = ["LetGo", "Removed", "AskEnsured"];

const returnSteps = (issue: ModelIssue, commented: boolean, login: string): readonly string[] => {
  const move = giveBackStep({ step: "ReturnClaim", claim: claimFrom(issue) }, login);
  return giveBackSteps(
    "end" in move ? move : giveBackStep({ step: "ReturnComment", commented }, login),
    NOT_IN_A_STEP,
  );
};

const withoutRepeatedComment = (put: readonly ModelOp[], commented: boolean): readonly ModelOp[] =>
  put.filter(({ tag }) => !commented || tag !== "ReturnComment");

const checkRow = (issue: ModelIssue, put: readonly ModelOp[], login: string): string => {
  const rival = issue.assignees.length > 1;
  if (put[0]?.tag === "ClaimDriving") {
    return rival ? "won against a rival" : "started";
  }
  if (put[0]?.tag === "ClaimUndo") {
    const mine = found(issue.assigned, login);
    return issue.assignees.some((each) => found(issue.assigned, each) < mine)
      ? "lost to a rival"
      : "undone for ask";
  }
  return issue.assignees.includes(login) ? "left to a person" : "not assigned any more";
};

const claimReadRow = (
  issue: ModelIssue,
  path: string,
  gone: readonly string[],
  put: readonly ModelOp[],
  login: string,
): string => {
  if (put.length > 0) {
    return `${path} goes on`;
  }
  if (path !== "free") {
    return `${path} dropped`;
  }
  if (issue.doing) {
    return "free taken by a person";
  }
  return issue.assignees.some((each) => each !== login && !gone.includes(each))
    ? "free forestalled"
    : "free gone";
};

const stepCompared = (world: World, next: World, login: string): readonly Compared[] => {
  const machine = found(world.machines, login);
  const { now, ops, survey } = tickingOf(machine);
  const isOrphan = (issue: number): boolean => found(survey.standings, issue).tag === "Orphan";
  const [op, ...rest] = ops;
  if (op === undefined || op.tag === "HeartbeatEdit") {
    return [];
  }
  const left = tickingOf(found(next.machines, login)).ops;
  const put = left
    .slice(0, Math.max(0, left.length - rest.length))
    .filter(({ tag }) => tag !== "HeartbeatEdit");
  const goesOn = put.length > 0 ? "goes on" : "dropped";
  const compared = (row: string, input: unknown, code: readonly string[]): readonly Compared[] => [
    { decision: op.tag, row, input, model: modelSteps(put), code },
  ];
  switch (op.tag) {
    case "TakeoverCheck": {
      const { gone, issue } = op.value;
      const silent = silentMachinesOf(heartbeatsFrom(world.heartbeats, now), login);
      return compared(
        isOrphan(issue) ? `orphan ${goesOn}` : goesOn,
        { ...op.value, now, heartbeats: world.heartbeats },
        claimSteps(
          claimStep(
            {
              step: op.tag,
              gone,
              orphan: isOrphan(issue),
              takeable: gone.every((each) => takeable(silent, issue, each)),
            },
            login,
          ),
        ),
      );
    }
    case "ClaimRead": {
      const { gone, path } = op.value;
      const issue = found(world.issues, op.value.issue);
      return compared(
        claimReadRow(issue, path, gone, put, login),
        { ...op.value, read: issue },
        claimSteps(
          claimStep(
            { step: op.tag, gone, orphan: isOrphan(op.value.issue), claim: claimFrom(issue) },
            login,
          ),
        ),
      );
    }
    case "ClaimCheck": {
      const issue = found(world.issues, op.value.issue);
      return compared(
        checkRow(issue, put, login),
        { issue: op.value.issue, read: issue },
        claimSteps(claimStep({ step: op.tag, claim: claimFrom(issue) }, login)),
      );
    }
    case "RecoverRead": {
      const issue = found(world.issues, op.value);
      return compared(
        put.length > 0 ? "undone" : "left",
        { issue: op.value, read: issue },
        claimSteps(claimStep({ step: op.tag, claim: claimFrom(issue) }, login)),
      );
    }
    case "GiveBackCheck": {
      const { issue, kind } = op.value;
      const contested = contestedIssuesOf(heartbeatsFrom(world.heartbeats, now), login);
      return compared(
        put.length > 0 ? kind.tag : "contested",
        { issue, kind: kind.tag, heartbeats: world.heartbeats },
        giveBackSteps(
          giveBackStep(
            { step: op.tag, kind: kind.tag, contested: takenFrom(contested, issue, login) },
            login,
          ),
          NOT_IN_A_STEP,
        ),
      );
    }
    case "ReleaseClaim":
    case "FinishClaim": {
      const issue = found(world.issues, op.value.issue);
      return compared(
        put.length > 0 ? "edit" : "nothing to write",
        { ...op.value, read: issue },
        giveBackSteps(
          giveBackStep({ step: op.tag, claim: claimFrom(issue) }, login),
          NOT_IN_A_STEP,
        ),
      );
    }
    case "ReturnClaim": {
      const issue = found(world.issues, op.value.issue);
      const commented = machine.terminals.some(({ id, told }) => id === op.value.terminal && told);
      return [
        {
          decision: op.tag,
          row:
            put[0]?.tag === "ReturnComment" ? "returned" : put.length > 0 ? "unassigned" : "left",
          input: { ...op.value, commented, read: issue },
          model: modelSteps(withoutRepeatedComment(put, commented)),
          code: returnSteps(issue, commented, login),
        },
      ];
    }
    default:
      return [];
  }
};

export const comparedAt = (before: State, after: State): readonly Compared[] => {
  const { action, login } = after;
  if (login === null) {
    return [];
  }
  switch (action) {
    case "readsIssues":
      return tickCompared(before.world, after.world, login);
    case "proceed":
      return stepCompared(before.world, after.world, login);
    default:
      return [];
  }
};

export type Source = { readonly seed: string; readonly trace: number | null };

export type Seen = Compared & {
  readonly source: Source;
  readonly step: number;
  readonly machine: string | null;
};

export const seenIn = (source: Source, states: readonly State[]): readonly Seen[] =>
  states.flatMap((after, step) => {
    const before = states[step - 1];
    return before === undefined
      ? []
      : comparedAt(before, after).map((each) => ({
          ...each,
          source,
          step,
          machine: after.login,
        }));
  });

const isMismatch = ({ model, code }: Compared): boolean => !isDeepStrictEqual(model, code);

const printed = (value: unknown): string =>
  JSON.stringify(value, (_, each: unknown) =>
    each instanceof Map ? Object.fromEntries(each) : each,
  ) ?? "undefined";

const whereOf = ({ seed, trace }: Source): string =>
  trace === null ? `seed ${seed}` : `seed ${seed}, trace ${trace}`;

const replayLine = ({ seed, trace }: Source): string =>
  `Replay: bash tools/drive-replay.sh --seed=${seed}${trace === null ? "" : ` --trace=${trace}`}`;

const mismatchText = (seen: Seen): string =>
  [
    `MISMATCH ${whereOf(seen.source)}, step ${seen.step}, machine ${seen.machine}: ${seen.decision} (${seen.row})`,
    `  input: ${printed(seen.input)}`,
    `  model: ${printed(seen.model)}`,
    `  code: ${printed(seen.code)}`,
    `  ${replayLine(seen.source)}`,
  ].join("\n");

const SHOWN_MISMATCHES = 5;

const missingRows = (seen: readonly Compared[]): readonly string[] => {
  const met = new Set(seen.map(({ decision, row }) => `${decision}, ${row}`));
  return Object.entries(REQUIRED)
    .flatMap(([decision, rows]) => rows.map((row) => `${decision}, ${row}`))
    .filter((name) => !met.has(name));
};

export type Replayed = {
  readonly traces: number;
  readonly seen: readonly Seen[];
  readonly rows: "required" | "any";
};

export const reportOf = ({
  traces,
  seen,
  rows,
}: Replayed): { readonly text: string; readonly passed: boolean } => {
  const mismatches = seen.filter(isMismatch);
  const missing = rows === "required" ? missingRows(seen) : [];
  const hidden = mismatches.length - SHOWN_MISMATCHES;
  return {
    text: [
      ...mismatches.slice(0, SHOWN_MISMATCHES).map(mismatchText),
      ...(hidden > 0 ? [`and ${hidden} more mismatches`] : []),
      ...missing.map(
        (name) =>
          `MISSING ${name}: no trace reached it, so give the batch another seed or aim a trace at it`,
      ),
      `${traces} ${traces === 1 ? "trace" : "traces"}, ${seen.length} decisions compared, ${mismatches.length} mismatches, ${missing.length} missing rows`,
      "",
    ].join("\n"),
    passed: mismatches.length === 0 && missing.length === 0,
  };
};
