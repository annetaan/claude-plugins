import {
  ISSUE_LABEL,
  ROLE_LABEL,
  roleOf,
  type AgentState,
  type CoreDetail,
} from "../../../../scripts/pure/drive-terminal.ts";
import type { StaleIssue } from "../../../../scripts/pure/deps-dashboard.ts";
import { KEEP_DEFAULT, keepOf, type Percent } from "../../../../scripts/pure/room.ts";
import { countOf } from "../../../../scripts/pure/text.ts";
import { versionOf, versionText, type PluginVersion } from "../../../../scripts/pure/version.ts";
import type { Failed, Moves } from "./move.ts";
import type { HeldWhy } from "./report.ts";

export type Kind = "workflow" | "deps";

export const CLONE_LABEL = "annetaan.ex-drive.clone";
export const RUNS_LABEL = "annetaan.ex-drive.runs";
export const KEEP_LABEL = "annetaan.ex-drive.keep";
export const HELD_LABEL = "annetaan.ex-drive.held";
export const SHOWN_LABEL = "annetaan.ex-drive.shown";
export const ANSWERED_LABEL = "annetaan.ex-drive.answered";
export const FAILING_LABEL = "annetaan.ex-drive.failing";
export const UNSTARTED_LABEL = "annetaan.ex-drive.unstarted";
export const DEPS_STARTS_LABEL = "annetaan.ex-drive.deps-starts";

export const PLUGIN_LABEL = "annetaan.ex-drive.plugin";
export const MOVES_LABEL = "annetaan.ex-drive.moves";

export const STOP_LABEL = "annetaan.ex-drive.stop";

export type StopState = "asked" | "stopped";

export const stopStateOf = (detail: Pick<CoreDetail, "labels">): StopState | null => {
  const state = detail.labels?.[STOP_LABEL];
  return state === "asked" || state === "stopped" ? state : null;
};

export const WINDOW_SILENT = "the window did not answer";

export const FAILING_LIMIT_MS = 30 * 60_000;

export const FAILING_GAP_MS = 10 * 60_000;

export const DRIVE_TAB = "ex-drive";

export const DEFAULT_RUNS = 2;

export const POLL_SECONDS = 120;

export const WAIT_TURN_SECONDS = 30;

export const WAIT_CEILING_SECONDS = 86_400 - 600;

export const DRIVE_BASH_MAX_MS = 86_400_000;

export type AppTab = {
  readonly id: string;
  readonly name: string;
  readonly terminals: readonly { readonly terminal: string }[];
};

export type AppSpace = {
  readonly id: string;
  readonly name: string;
  readonly tabs: readonly AppTab[];
};

export type StopKind =
  | "question"
  | "permission"
  | "auth"
  | "usage-limit"
  | "asleep"
  | "api"
  | "model";

const errorKindOf = (msg: string): StopKind | null => {
  if (/^You've hit your .*\blimit\b/u.test(msg)) {
    return "usage-limit";
  }
  if (msg.startsWith("API Error: Your computer went to sleep")) {
    return "asleep";
  }
  if (msg.startsWith("API Error") || msg.startsWith("Request timed out")) {
    return "api";
  }
  return msg.startsWith("There's an issue with the selected model") ? "model" : null;
};

export const stopKindOf = (status: CoreDetail["status"]): StopKind | null => {
  const kind = status?.kind;
  if (status?.state === "blocked") {
    return kind === "question" || kind === "permission" || kind === "auth" ? kind : null;
  }
  return status?.state === "error" ? errorKindOf(status.msg ?? "") : null;
};

export type DriveTerminal = {
  readonly terminal: string;
  readonly kind: Kind;
  readonly issue: number | null;
  readonly live: boolean;
  readonly status: AgentState | null;
  readonly stop: StopKind | null;
  readonly statusMs: number | null;
  readonly createdMs: number;
  readonly session: string | null;
};

export type Start =
  | { readonly kind: "deps"; readonly issue: null; readonly url: null }
  | { readonly kind: "workflow"; readonly issue: number; readonly url: string };

export const DEPS_START: Start = { kind: "deps", issue: null, url: null };

export const spaceOf = (spaces: readonly AppSpace[], terminal: string): AppSpace | undefined =>
  spaces.find((space) =>
    space.tabs.some((tab) => tab.terminals.some((held) => held.terminal === terminal)),
  );

export const shownOf = (spaces: readonly AppSpace[]): ReadonlySet<string> =>
  new Set(
    spaces.flatMap((space) =>
      space.tabs.flatMap((tab) => tab.terminals.map((held) => held.terminal)),
    ),
  );

const SESSION_FLAG = "--session-id";

const sessionOf = (argv: readonly string[]): string | null => {
  const end = argv.indexOf("--");
  const flags = end === -1 ? argv : argv.slice(0, end);
  const at = flags.indexOf(SESSION_FLAG);
  return at === -1 ? null : (flags[at + 1] ?? null);
};

export const driveTerminalOf = (detail: CoreDetail): DriveTerminal | null => {
  const role = roleOf(detail);
  if (role === null || role === "drive") {
    return null;
  }
  return {
    terminal: detail.address,
    kind: role === "deps" ? "deps" : "workflow",
    issue: role === "deps" ? null : countOf(detail.labels?.[ISSUE_LABEL]),
    live: detail.state === "live",
    status: detail.status?.state ?? null,
    stop: stopKindOf(detail.status),
    statusMs: detail.status_ms ?? null,
    createdMs: detail.created_ms,
    session: sessionOf(detail.argv ?? []),
  };
};

export type HcAnswer = "news" | "message" | "empty" | "timeout";

export type WaitAnswer = { readonly seconds: number; readonly answer: HcAnswer | "paused" };

export type WokeBy = "news" | "message" | "held" | "poll";

export type WaitStep =
  | { readonly status: "woke"; readonly by: WokeBy }
  | { readonly status: "wait" | "pause"; readonly seconds: number };

const waitedMs = (answers: readonly WaitAnswer[], elapsedMs: number): number =>
  Math.max(
    elapsedMs,
    answers.reduce(
      (sum, a) => sum + (a.answer === "timeout" || a.answer === "paused" ? a.seconds : 0),
      0,
    ) * 1000,
  );

export const waitStep = (
  answers: readonly WaitAnswer[],
  elapsedMs: number,
  heldInMs: number | null,
): WaitStep => {
  const told = answers.find((a) => a.answer === "news" || a.answer === "message")?.answer;
  if (told === "news" || told === "message") {
    return { status: "woke", by: told };
  }
  const leftMs = Math.min(POLL_SECONDS * 1000, heldInMs ?? Infinity) - waitedMs(answers, elapsedMs);
  if (leftMs <= 0) {
    return {
      status: "woke",
      by: heldInMs !== null && heldInMs <= POLL_SECONDS * 1000 ? "held" : "poll",
    };
  }
  const left = Math.ceil(leftMs / 1000);
  return answers.at(-1)?.answer === "empty"
    ? { status: "pause", seconds: Math.min(WAIT_TURN_SECONDS, left) }
    : { status: "wait", seconds: left };
};

export const lookFits = (answers: readonly WaitAnswer[], elapsedMs: number): boolean =>
  waitedMs(answers, elapsedMs) + POLL_SECONDS * 1000 <= WAIT_CEILING_SECONDS * 1000;

export type HeldLine = HeldWhy & { readonly keep: number; readonly readAt: string };

const percentOf = (value: unknown): Percent | null =>
  typeof (value as { readonly usedPercent?: unknown } | null | undefined)?.usedPercent === "number"
    ? (value as Percent)
    : null;

const isTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

const objectOf = (text: string): Readonly<Record<string, unknown>> | null => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? (value as Readonly<Record<string, unknown>>)
      : null;
  } catch {
    return null;
  }
};

const heldLineOfText = (text: string): HeldLine | null => {
  const value = objectOf(text);
  if (value === null) {
    return null;
  }
  const { reason, keep, until, readAt, fiveHour, sevenDay } = value;
  if (typeof keep !== "number" || !isTime(until) || !isTime(readAt)) {
    return null;
  }
  if (reason === "unread") {
    return { reason, keep, until, readAt };
  }
  const seven = percentOf(sevenDay);
  const five = percentOf(fiveHour);
  return reason === "usage" && seven !== null && (fiveHour === null || five !== null)
    ? { reason, keep, until, readAt, fiveHour: five, sevenDay: seven }
    : null;
};

export const windowSilent = (text: string): boolean => objectOf(text)?.["error"] === WINDOW_SILENT;

export type Failing = { readonly since: string; readonly last: string; readonly error: string };

export type FailingStep = { readonly status: "again" | "stop"; readonly failing: Failing };

export const failingOf = (detail: CoreDetail): Failing | null => {
  const text = detail.labels?.[FAILING_LABEL];
  const value = text === undefined ? null : objectOf(text);
  if (value === null) {
    return null;
  }
  const { since, last, error } = value;
  return isTime(since) && isTime(last) && typeof error === "string" ? { since, last, error } : null;
};

export const failingStep = (
  kept: Failing | null,
  round: { readonly beganMs: number; readonly endedMs: number; readonly error: string },
): FailingStep => {
  const last = new Date(round.endedMs).toISOString();
  const failing =
    kept !== null && round.beganMs - Date.parse(kept.last) <= FAILING_GAP_MS
      ? { ...kept, last }
      : { since: last, last, error: round.error };
  return {
    status: round.endedMs - Date.parse(failing.since) >= FAILING_LIMIT_MS ? "stop" : "again",
    failing,
  };
};

export const unstartedOf = (detail: CoreDetail): ReadonlyMap<number, string> =>
  new Map(
    Object.entries(objectOf(detail.labels?.[UNSTARTED_LABEL] ?? "{}") ?? {}).flatMap(
      ([text, error]: readonly [string, unknown]) => {
        const issue = countOf(text);
        return issue === null || typeof error !== "string" ? [] : [[issue, error] as const];
      },
    ),
  );

export const unstartedLine = (unstarted: ReadonlyMap<number, string>): string =>
  unstarted.size === 0 ? "" : JSON.stringify(Object.fromEntries(unstarted));

const KEPT_OF_FINGERPRINT = 12;

export const shortFingerprint = (fingerprint: string): string =>
  fingerprint.slice(0, KEPT_OF_FINGERPRINT);

export const depsStartsOf = (
  detail: Pick<CoreDetail, "labels">,
  own: PluginVersion,
): ReadonlyMap<number, StaleIssue> => {
  const kept = objectOf(detail.labels?.[DEPS_STARTS_LABEL] ?? "{}");
  if (kept?.["version"] !== versionText(own)) {
    return new Map();
  }
  return new Map(
    Object.entries(kept["texts"] ?? {}).flatMap(([text, entry]: readonly [string, unknown]) => {
      const number = countOf(text);
      const { fingerprint, starts } = (entry ?? {}) as Readonly<Record<string, unknown>>;
      return number === null || typeof fingerprint !== "string" || typeof starts !== "number"
        ? []
        : [[number, { number, fingerprint, tries: starts }] as const];
    }),
  );
};

export const depsStartsLine = (
  starts: ReadonlyMap<number, StaleIssue>,
  own: PluginVersion,
): string =>
  JSON.stringify({
    version: versionText(own),
    texts: Object.fromEntries(
      [...starts.values()].map(({ number, fingerprint, tries }) => [
        number,
        { fingerprint, starts: tries },
      ]),
    ),
  });

const failedOf = (value: unknown): readonly Failed[] => {
  const { to, why, atMs } = (value ?? {}) as Readonly<Record<string, unknown>>;
  return typeof to === "string" &&
    versionOf(to) !== null &&
    typeof why === "string" &&
    typeof atMs === "number"
    ? [{ to, why, atMs }]
    : [];
};

export const movesOf = (detail: Pick<CoreDetail, "labels">): Moves => {
  const { seen, update, come } = objectOf(detail.labels?.[MOVES_LABEL] ?? "{}") ?? {};
  return {
    seen: typeof seen === "string" && versionOf(seen) !== null ? seen : null,
    update: failedOf(update)[0] ?? null,
    come: Array.isArray(come) ? come.flatMap(failedOf) : [],
  };
};

export const movesLine = (moves: Moves): string =>
  moves.seen === null && moves.update === null && moves.come.length === 0
    ? ""
    : JSON.stringify(moves);

export const turnOf = (detail: CoreDetail): string => String(detail.turn ?? "none");

export const heldLineOf = (detail: CoreDetail): HeldLine | null => {
  const text = detail.labels?.[HELD_LABEL];
  return text === undefined ? null : heldLineOfText(text);
};

export const keepLabelOf = (detail: CoreDetail): number =>
  keepOf(detail.labels?.[KEEP_LABEL] ?? "") ?? KEEP_DEFAULT;

const twoDigits = (n: number): string => String(n).padStart(2, "0");

export const localIsoOf = (ms: number, offsetMinutes: number): string => {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const offset = Math.abs(offsetMinutes);
  return `${new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 19)}${sign}${twoDigits(Math.floor(offset / 60))}:${twoDigits(offset % 60)}`;
};

export const remoteName = (space: string, topic: string): string => `${space}: ${topic}`;

export const topicOf = (start: Start): string =>
  start.kind === "deps" ? "ex-deps" : `#${start.issue}`;

const promptOf = (start: Start): string =>
  start.kind === "deps" ? "/annetaan:ex-deps" : `/annetaan:ex-workflow ${start.url}`;

export const serveArgv = (space: string, plugin: string, script: string): readonly string[] => [
  "env",
  `BASH_MAX_TIMEOUT_MS=${DRIVE_BASH_MAX_MS}`,
  "claude",
  "--remote-control",
  remoteName(space, DRIVE_TAB),
  "--restricted",
  "--plugin-dir",
  plugin,
  "--tools",
  "Bash",
  "--permission-mode",
  "dontAsk",
  "--allowedTools",
  `Bash(${script} *)`,
  "--",
  "/annetaan:ex-drive serve",
];

export const driveLabels = (
  main: string,
  runs: number,
  keep: number,
  plugin: string,
): readonly string[] => [
  `${ROLE_LABEL}=drive`,
  `${CLONE_LABEL}=${main}`,
  `${RUNS_LABEL}=${runs}`,
  `${KEEP_LABEL}=${keep}`,
  `${PLUGIN_LABEL}=${plugin}`,
];

export const childRun = (
  main: string,
  space: Pick<AppSpace, "id" | "name">,
  start: Start,
  path: string,
  session: string,
): readonly ["run", ...string[]] => [
  "run",
  "--bg",
  "--no-notify",
  "--cwd",
  main,
  "--label",
  `herdr.space=${space.id}`,
  "--label",
  `${ROLE_LABEL}=${start.kind === "deps" ? "deps" : "run"}`,
  "--label",
  `${CLONE_LABEL}=${main}`,
  ...(start.issue === null ? [] : ["--label", `${ISSUE_LABEL}=${start.issue}`]),
  "env",
  `PATH=${path}`,
  "claude",
  "--remote-control",
  remoteName(space.name, topicOf(start)),
  SESSION_FLAG,
  session,
  "--",
  promptOf(start),
];
