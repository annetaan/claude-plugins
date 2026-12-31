import {
  CLONE_LABEL,
  ISSUE_LABEL,
  ROLE_LABEL,
  roleOf,
  type AgentState,
  type CoreDetail,
} from "./drive-terminal.ts";
import { field, parseJson } from "../../../../scripts/pure/json.ts";
import { countOf } from "../../../../scripts/pure/text.ts";

export type Kind = "run" | "deps";

export const SKILL_LABEL = "drive-issues.skill";

const WINDOW_SILENCES = ["the window did not answer", "the window hung up"];

export const DRIVE_TAB = "drive-issues";

export const DRIVE_AGENT = "drive-issues";

export const POLL_SECONDS = 120;

export const WAIT_TURN_SECONDS = 30;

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
  readonly skill: string | null;
  readonly live: boolean;
  readonly status: AgentState | null;
  readonly stop: StopKind | null;
  readonly statusMs: number | null;
  readonly createdMs: number;
  readonly session: string | null;
};

export type Start =
  | { readonly kind: "deps"; readonly issue: null; readonly url: null }
  | {
      readonly kind: "run";
      readonly issue: number;
      readonly url: string;
      readonly skill: string;
      readonly args: string;
    };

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
    kind: role === "deps" ? "deps" : "run",
    issue: role === "deps" ? null : countOf(detail.labels?.[ISSUE_LABEL]),
    skill: role === "deps" ? null : (detail.labels?.[SKILL_LABEL] ?? null),
    live: detail.state === "live",
    status: detail.status?.state ?? null,
    stop: stopKindOf(detail.status),
    statusMs: detail.status_ms ?? null,
    createdMs: detail.created_ms,
    session: sessionOf(detail.argv ?? []),
  };
};

export type HcAnswer = "news" | "empty" | "timeout";

export type WaitAnswer = { readonly seconds: number; readonly answer: HcAnswer | "paused" };

export type WokeBy = "news" | "held" | "poll";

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
  if (answers.some((a) => a.answer === "news")) {
    return { status: "woke", by: "news" };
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

export const windowSilence = (failed: string): string | null => {
  const said = field(parseJson(failed), "error") ?? failed.replace(/^herdr-app: /u, "");
  return WINDOW_SILENCES.find((silence) => silence === said) ?? null;
};

const twoDigits = (n: number): string => String(n).padStart(2, "0");

export const localIsoOf = (ms: number, offsetMinutes: number): string => {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const offset = Math.abs(offsetMinutes);
  return `${new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 19)}${sign}${twoDigits(Math.floor(offset / 60))}:${twoDigits(offset % 60)}`;
};

export const remoteName = (space: string, topic: string): string => `${space}: ${topic}`;

export const topicOf = (start: Start): string =>
  start.kind === "deps" ? "deps" : `#${start.issue}`;

export const DEPS_COMMAND = "/drive-issues:deps";

const promptOf = (start: Start): string =>
  start.kind === "deps"
    ? DEPS_COMMAND
    : [`/${start.skill}`, start.args, start.url].filter((part) => part !== "").join(" ");

export const loopArgv = (script: string): readonly string[] => [script, "loop"];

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
  ...(start.kind === "deps"
    ? []
    : ["--label", `${ISSUE_LABEL}=${start.issue}`, "--label", `${SKILL_LABEL}=${start.skill}`]),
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
