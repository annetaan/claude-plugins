import type { DashboardComment } from "../plugins/drive-issues/scripts/pure/dashboards.ts";
import {
  renderDepsLock,
  type DepsLock,
} from "../plugins/drive-issues/scripts/pure/deps-dashboard.ts";
import { versionText, type PluginVersion } from "../plugins/drive-issues/scripts/pure/version.ts";
import type { AgentState } from "../plugins/drive-issues/skills/drive/scripts/pure/drive-terminal.ts";
import {
  claimWinner,
  type Claim,
} from "../plugins/drive-issues/skills/drive/scripts/pure/claim.ts";
import {
  heartbeatAt,
  HEARTBEAT_STALE_MS,
  parseHeartbeats,
  renderHeartbeat,
  type Announcement,
  type MachineHeartbeat,
} from "../plugins/drive-issues/skills/drive/scripts/pure/dashboard.ts";
import type { DriveTerminal } from "../plugins/drive-issues/skills/drive/scripts/pure/herdr.ts";
import {
  DEPS_STARTS_LABEL,
  depsStartsIn,
  depsStartsLine,
  memoryOf,
  shortFingerprint,
} from "../plugins/drive-issues/skills/drive/scripts/pure/memory.ts";
import {
  newestKnown,
  stepOf,
  type Moves,
  type Step,
} from "../plugins/drive-issues/skills/drive/scripts/pure/move.ts";
import type {
  IssueEnd,
  OpenIssue,
  TickState,
} from "../plugins/drive-issues/skills/drive/scripts/pure/pick.ts";

type Decode<T> = (value: unknown) => T;

type Decoded<D> = D extends Decode<infer T> ? T : never;

const entriesOf = (value: unknown): ReadonlyMap<string, unknown> =>
  new Map(typeof value === "object" && value !== null ? Object.entries(value) : []);

const refused = (wanted: string, value: unknown): Error =>
  new Error(`the trace holds no ${wanted} at ${JSON.stringify(value)?.slice(0, 200)}`);

const text: Decode<string> = (value) => {
  if (typeof value !== "string") {
    throw refused("text", value);
  }
  return value;
};

const truth: Decode<boolean> = (value) => {
  if (typeof value !== "boolean") {
    throw refused("truth value", value);
  }
  return value;
};

const int: Decode<number> = (value) => Number(text(entriesOf(value).get("#bigint")));

const list =
  <T>(item: Decode<T>): Decode<readonly T[]> =>
  (value) => {
    if (!Array.isArray(value)) {
      throw refused("list", value);
    }
    return value.map((each: unknown) => item(each));
  };

const set = <T>(item: Decode<T>): Decode<readonly T[]> => {
  const items = list(item);
  return (value) => items(entriesOf(value).get("#set"));
};

const pair =
  <K, V>(key: Decode<K>, item: Decode<V>): Decode<readonly [K, V]> =>
  (value) => {
    const [k, v] = list((each) => each)(value);
    return [key(k), item(v)];
  };

const map = <K, V>(key: Decode<K>, item: Decode<V>): Decode<ReadonlyMap<K, V>> => {
  const pairs = list(pair(key, item));
  return (value) => new Map(pairs(entriesOf(value).get("#map")));
};

type Fields = Readonly<Record<string, Decode<unknown>>>;

type Row<F extends Fields> = { readonly [K in keyof F]: Decoded<F[K]> };

const record =
  <F extends Fields>(fields: F): Decode<Row<F>> =>
  (value) => {
    const found = entriesOf(value);
    return Object.fromEntries(
      Object.entries(fields).map(([name, decode]) => [name, decode(found.get(name))]),
    ) as Row<F>;
  };

type Choice<F extends Fields> = {
  readonly [K in keyof F & string]: { readonly tag: K; readonly value: Decoded<F[K]> };
}[keyof F & string];

const choice =
  <F extends Fields>(cases: F): Decode<Choice<F>> =>
  (value) => {
    const found = entriesOf(value);
    const tag = text(found.get("tag"));
    const decode = cases[tag];
    if (decode === undefined) {
      throw refused(`known case, but ${tag},`, value);
    }
    return { tag, value: decode(found.get("value")) } as Choice<F>;
  };

const unread: Decode<null> = () => null;

const issue = record({
  open: truth,
  assignees: set(text),
  assigned: map(text, int),
  doing: truth,
  driving: truth,
  ask: truth,
  marked: truth,
  cut: truth,
  blocked: truth,
  version: int,
});

const lock = record({ id: int, login: text, updated: int, version: int });

const heartbeat = record({
  updated: int,
  version: int,
  takingOver: set(int),
  takingFrom: set(text),
  givingBack: set(int),
});

const status = choice({
  Starting: unread,
  Working: unread,
  Checked: unread,
  Merged: unread,
  Blocked: unread,
  Erred: unread,
  Done: unread,
  DoneAfterClose: unread,
  CutDone: unread,
});

const terminal = record({
  id: int,
  issue: int,
  deps: truth,
  status,
  live: truth,
  shown: truth,
  told: truth,
});

const onTerminal = record({ terminal: int, issue: int });

const claimStart = record({ issue: int, gone: set(text), path: text });

const deadLogins = record({ issue: int, gone: set(text) });

const op = choice({
  Removed: int,
  GiveBackAnnounce: int,
  GiveBackCheck: record({
    terminal: int,
    issue: int,
    kind: choice({ Release: unread, Return: unread, Finish: unread }),
  }),
  ReleaseClaim: onTerminal,
  ReleaseEdit: unread,
  ReturnClaim: onTerminal,
  ReturnUnassign: unread,
  ReturnComment: unread,
  ReturnAsk: unread,
  ReturnRelease: unread,
  FinishClaim: onTerminal,
  FinishEdit: unread,
  TakeoverAnnounce: deadLogins,
  TakeoverCheck: claimStart,
  ClaimRead: claimStart,
  ClaimRemoveDead: deadLogins,
  ClaimAdd: unread,
  ClaimCheck: record({ issue: int }),
  ClaimUndo: unread,
  ClaimDriving: record({ marked: truth }),
  RecoverRead: int,
  RecoverUndo: unread,
  DropDriving: unread,
  DepsStart: unread,
  HeartbeatEdit: unread,
});

const standing = choice({
  Out: unread,
  Running: unread,
  Released: unread,
  Elsewhere: unread,
  Person: unread,
  Announced: unread,
  Free: unread,
  Orphan: unread,
  Silent: unread,
});

const survey = record({
  lock: record({ holder: lock, expiredIds: set(int) }),
  silent: map(int, set(text)),
  contested: map(int, set(text)),
  judged: set(record({ terminal, outcome: text })),
  standings: map(int, standing),
  takenByHand: set(int),
  stale: set(int),
  free: int,
  deps: text,
  behind: truth,
});

const heartbeats = map(text, heartbeat);

const commentsRead = record({ now: int, heartbeats, locks: set(lock) });

const ticking = record({ now: int, survey, ops: list(op) });

const machine = record({
  phase: choice({ Idle: unread, Refreshed: unread, CommentsRead: commentsRead, Ticking: ticking }),
  terminals: set(terminal),
  version: int,
  label: int,
  depsVersion: int,
  starts: map(int, int),
  counted: int,
});

const world = record({
  issues: map(int, issue),
  heartbeats,
  stale: set(int),
  tries: map(int, record({ version: int, total: int })),
  lastRun: int,
  machines: map(text, machine),
});

const picks = record({ login: choice({ Some: text, None: unread }) });

const state = record({ "mbt::actionTaken": text, "mbt::nondetPicks": picks, w: world });

const trace = record({ states: list(state) });

export type ModelIssue = Decoded<typeof issue>;
export type ModelLock = Decoded<typeof lock>;
export type ModelHeartbeats = Decoded<typeof heartbeats>;
export type ModelTerminal = Decoded<typeof terminal>;
export type ModelOp = Decoded<typeof op>;
export type ModelMachine = Decoded<typeof machine>;
export type CommentsRead = Decoded<typeof commentsRead>;
export type Ticking = Decoded<typeof ticking>;
export type World = Decoded<typeof world>;

export type State = {
  readonly action: string;
  readonly login: string | null;
  readonly world: World;
};

export const statesOf = (itf: unknown): readonly State[] =>
  trace(itf).states.map((each) => ({
    action: each["mbt::actionTaken"],
    login: each["mbt::nondetPicks"].login.value,
    world: each.w,
  }));

export const CLOCK_STEP_MS = 5 * 60_000;

const CLOSED_AT_MS = 1;
const DONE_BEFORE_CLOSE_MS = 0;
const DONE_AFTER_CLOSE_MS = 2;

const RUNS = 2;

export const msOf = (clock: number): number => clock * CLOCK_STEP_MS;

const isoOf = (clock: number): string => new Date(msOf(clock)).toISOString();

export const terminalName = (id: number): string => String(id);

const labelsOf = (found: ModelIssue): readonly string[] => [
  ...(found.doing ? ["doing"] : []),
  ...(found.driving ? ["driving"] : []),
  ...(found.ask ? ["ask"] : []),
];

const urlOf = (number: number): string => `https://github.com/o/r/issues/${number}`;

export const claimFrom = (found: ModelIssue): Claim => ({
  open: found.open,
  labels: labelsOf(found),
  assignees: found.assignees,
  winner: claimWinner(
    found.assignees,
    [...found.assigned]
      .filter(([, serial]) => serial >= 0)
      .map(([assignee, serial]) => ({ id: serial, createdAtMs: serial, assignee })),
  ),
});

const announcementOf = ({
  takingOver,
  takingFrom,
  givingBack,
}: Decoded<typeof heartbeat>): Announcement | null => {
  if (takingOver[0] !== undefined) {
    return { kind: "taking-over", issue: takingOver[0], from: takingFrom };
  }
  return givingBack[0] === undefined ? null : { kind: "giving-back", issue: givingBack[0] };
};

const pluginVersionFrom = (version: number): PluginVersion => ({
  version: `0.${version}.0`,
  released: true,
});

export const heartbeatsFrom = (
  written: ModelHeartbeats,
  now: number,
): readonly MachineHeartbeat[] =>
  parseHeartbeats(
    [...written]
      .filter(([, { updated }]) => updated >= 0)
      .map(([login, found], index): DashboardComment => {
        const updatedAtIso = isoOf(found.updated);
        const body = renderHeartbeat({
          login,
          version: pluginVersionFrom(found.version),
          needs: null,
          stop: null,
          runs: RUNS,
          free: 0,
          heldUntil: null,
          weekly: null,
          going: [],
          passed: new Map(),
          missingSkills: [],
          updatedAtIso,
        });
        return {
          id: index + 1,
          login,
          body: heartbeatAt(body, updatedAtIso, announcementOf(found)),
          createdAtMs: 0,
          updatedAtMs: msOf(found.updated),
        };
      }),
    msOf(now),
    HEARTBEAT_STALE_MS,
  );

export const lockCommentsFrom = (locks: readonly ModelLock[]): readonly DashboardComment[] =>
  locks.map(({ id, login, updated, version }) => ({
    id,
    login,
    body: renderDepsLock(login, isoOf(updated), pluginVersionFrom(version)),
    createdAtMs: 0,
    updatedAtMs: msOf(updated),
  }));

const AGENT_STATES: Readonly<Record<ModelTerminal["status"]["tag"], AgentState>> = {
  Starting: "working",
  Working: "working",
  Checked: "working",
  Merged: "working",
  Blocked: "blocked",
  Erred: "error",
  Done: "done",
  DoneAfterClose: "done",
  CutDone: "done",
};

const terminalFrom = (found: ModelTerminal): DriveTerminal => ({
  terminal: terminalName(found.id),
  kind: found.deps ? "deps" : "run",
  issue: found.deps ? null : found.issue,
  skill: null,
  live: found.live,
  status: AGENT_STATES[found.status.tag],
  stop: null,
  statusMs: found.status.tag === "DoneAfterClose" ? DONE_AFTER_CLOSE_MS : DONE_BEFORE_CLOSE_MS,
  createdMs: found.id,
  session: null,
});

const BEFORE_EVERY_TERMINAL_MS = -1;

const cutAtFrom = (
  number: number,
  found: ModelIssue,
  terminals: readonly ModelTerminal[],
): number | null =>
  found.cut
    ? (terminals.find((each) => each.issue === number && each.status.tag === "CutDone")?.id ??
      BEFORE_EVERY_TERMINAL_MS)
    : null;

const endFrom = (
  number: number,
  found: ModelIssue,
  terminals: readonly ModelTerminal[],
): IssueEnd => ({
  number,
  url: urlOf(number),
  open: found.open,
  closedAtMs: found.open ? null : CLOSED_AT_MS,
  prs: [],
  assignees: found.assignees,
  labels: labelsOf(found),
  cutAtMs: cutAtFrom(number, found, terminals),
  stopComment: null,
});

const PLANNED_ISSUE = 9;

const fingerprintIn = (version: number): string => `v${version} reads this text as this`;

const openFrom = (
  number: number,
  found: ModelIssue,
  stale: boolean,
  version: number,
): OpenIssue => ({
  number,
  title: "",
  url: urlOf(number),
  labels: labelsOf(found),
  assignees: found.assignees,
  inSet: found.marked && !found.ask,
  hold: found.ask,
  blockedBy: found.blocked ? [PLANNED_ISSUE] : [],
  fingerprint: fingerprintIn(version),
  record: { fingerprint: stale ? "before" : fingerprintIn(found.version), files: [] },
  designed: null,
  cut: found.cut,
});

const depsStartsFrom = ({
  version,
  starts,
  counted: countedIn,
}: ModelMachine): TickState["depsStarts"] => {
  const fingerprint = shortFingerprint(fingerprintIn(countedIn));
  const counted = new Map(
    [...starts].map(([number, tries]) => [number, { number, fingerprint, tries }] as const),
  );
  const line = depsStartsLine({
    version: versionText(pluginVersionFrom(countedIn)),
    starts: counted,
  });
  const { depsStarts } = memoryOf({ labels: { [DEPS_STARTS_LABEL]: line } });
  return depsStartsIn(depsStarts, pluginVersionFrom(version));
};

const NO_MOVES: Moves = { seen: null, update: null, come: [] };

const dirOf = (version: number): string => `/${version}`;

export const stepFrom = (
  { lastRun }: World,
  { version, label, depsVersion }: ModelMachine,
  heartbeats: readonly MachineHeartbeat[],
  lock: DepsLock | null,
  nowMs: number,
): Step =>
  stepOf(
    pluginVersionFrom(version),
    { ...pluginVersionFrom(label), dir: dirOf(label), there: true },
    {
      ...pluginVersionFrom(depsVersion),
      kind: "installed",
      id: "",
      scope: "",
      dir: dirOf(depsVersion),
      autoUpdate: true,
    },
    newestKnown(heartbeats, lock, lastRun === 0 ? null : { version: pluginVersionFrom(lastRun) }),
    NO_MOVES,
    nowMs,
  );

export const tickStateFrom = (
  found: World,
  machine: ModelMachine,
  login: string,
  read: Pick<TickState, "silent" | "contested" | "depsLocked" | "behind" | "nowMs">,
): TickState => ({
  ...read,
  login,
  runs: RUNS,
  terminals: machine.terminals.map(terminalFrom),
  ends: new Map(
    [...found.issues].map(([number, each]) => [number, endFrom(number, each, machine.terminals)]),
  ),
  shown: new Set(
    machine.terminals.filter((each) => each.shown).map((each) => terminalName(each.id)),
  ),
  issues: [...found.issues]
    .filter(([, each]) => each.open)
    .map(([number, each]) => openFrom(number, each, found.stale.includes(number), machine.version)),
  tries: new Map(
    [...found.tries].map(([number, { version, total }]) => [
      number,
      { number, fingerprint: fingerprintIn(version), tries: total },
    ]),
  ),
  depsStarts: depsStartsFrom(machine),
  version: pluginVersionFrom(machine.version),
  depsVersion: null,
  stopping: false,
  others: [],
  passed: new Map(),
  settledFiles: [],
  skills: [
    { label: "ex-workflow", skill: "annetaan:ex-workflow", args: "", for: "Any", default: true },
  ],
  installedSkills: new Set(["annetaan:ex-workflow"]),
  readySince: new Map(),
  unstarted: new Map(),
  unclosed: new Set(),
});
