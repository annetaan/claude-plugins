import { KEEP_DEFAULT, keepOf } from "../../../../scripts/pure/room.ts";

export type AgentState = "idle" | "working" | "blocked" | "done" | "error";

export type Kind = "workflow" | "pj-auto" | "deps";

export type Role = "drive" | "run" | "deps";

export const ROLE_LABEL = "annetaan.ex-drive";
export const CLONE_LABEL = "annetaan.ex-drive.clone";
export const ISSUE_LABEL = "annetaan.ex-drive.issue";
export const RUNS_LABEL = "annetaan.ex-drive.runs";
export const STALE_LABEL = "annetaan.ex-drive.stale";
export const KEEP_LABEL = "annetaan.ex-drive.keep";
export const HELD_LABEL = "annetaan.ex-drive.held-until";

export const DRIVE_TAB = "ex-drive";

export const DEFAULT_RUNS = 2;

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

export type CoreDetail = {
  readonly address: string;
  readonly argv?: readonly string[];
  readonly created_ms: number;
  readonly state?: string;
  readonly status?: { readonly state?: AgentState | null } | null;
  readonly status_ms?: number | null;
  readonly labels?: Readonly<Record<string, string>>;
};

export type DriveTerminal = {
  readonly terminal: string;
  readonly kind: Kind;
  readonly issue: number | null;
  readonly live: boolean;
  readonly status: AgentState | null;
  readonly statusMs: number | null;
  readonly createdMs: number;
};

export type Start =
  | { readonly kind: "deps"; readonly issue: null; readonly url: null }
  | { readonly kind: "workflow" | "pj-auto"; readonly issue: number; readonly url: string };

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

export const roleOf = (detail: CoreDetail): Role | null => {
  const role = detail.labels?.[ROLE_LABEL];
  return role === "drive" || role === "run" || role === "deps" ? role : null;
};

const POSITIVE = /^[1-9][0-9]*$/u;

export const countOf = (text: string | undefined): number | null =>
  text !== undefined && POSITIVE.test(text) ? Number(text) : null;

const PJ_AUTO = "/annetaan:ex-pj-auto ";

export const driveTerminalOf = (detail: CoreDetail): DriveTerminal | null => {
  const role = roleOf(detail);
  if (role === null || role === "drive") {
    return null;
  }
  const prompt = detail.argv?.at(-1) ?? "";
  return {
    terminal: detail.address,
    kind: role === "deps" ? "deps" : prompt.startsWith(PJ_AUTO) ? "pj-auto" : "workflow",
    issue: role === "deps" ? null : countOf(detail.labels?.[ISSUE_LABEL]),
    live: detail.state === "live",
    status: detail.status?.state ?? null,
    statusMs: detail.status_ms ?? null,
    createdMs: detail.created_ms,
  };
};

export type HcAnswer = "news" | "empty" | "timeout";

export type WaitAnswer = { readonly seconds: number; readonly answer: HcAnswer | "paused" };

export type WaitStep =
  | { readonly status: "woke" }
  | { readonly status: "wait" | "pause"; readonly seconds: number };

export const waitStep = (
  answers: readonly WaitAnswer[],
  elapsedMs: number,
  heldInMs: number | null,
): WaitStep => {
  if (answers.some((a) => a.answer === "news")) {
    return { status: "woke" };
  }
  const waited = answers.reduce(
    (sum, a) => sum + (a.answer === "timeout" || a.answer === "paused" ? a.seconds : 0),
    0,
  );
  const spentMs = Math.max(elapsedMs, waited * 1000);
  const limitMs = Math.min(POLL_SECONDS * 1000, heldInMs ?? Infinity);
  const leftMs = limitMs - spentMs;
  if (leftMs <= 0) {
    return { status: "woke" };
  }
  const left = Math.ceil(leftMs / 1000);
  return answers.at(-1)?.answer === "empty"
    ? { status: "pause", seconds: Math.min(WAIT_TURN_SECONDS, left) }
    : { status: "wait", seconds: left };
};

export const keepLabelOf = (detail: CoreDetail): number =>
  keepOf(detail.labels?.[KEEP_LABEL] ?? "") ?? KEEP_DEFAULT;

export const heldUntilOf = (detail: CoreDetail): number | null => {
  const ms = Date.parse(detail.labels?.[HELD_LABEL] ?? "");
  return Number.isNaN(ms) ? null : ms;
};

const twoDigits = (n: number): string => String(n).padStart(2, "0");

export const localIsoOf = (ms: number, offsetMinutes: number): string => {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const offset = Math.abs(offsetMinutes);
  return `${new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 19)}${sign}${twoDigits(Math.floor(offset / 60))}:${twoDigits(offset % 60)}`;
};

export const remoteName = (space: string, topic: string): string => `${space}: ${topic}`;

export const topicOf = (start: Start): string =>
  start.kind === "deps" ? "ex-deps" : `#${start.issue}`;

const promptOf = (start: Start): string => {
  switch (start.kind) {
    case "deps":
      return "/annetaan:ex-deps";
    case "pj-auto":
      return `${PJ_AUTO}${start.issue}`;
    case "workflow":
      return `/annetaan:ex-workflow ${start.url}`;
  }
};

export const serveArgv = (space: string, plugin: string, script: string): readonly string[] => [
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

export const driveLabels = (main: string, runs: number, keep: number): readonly string[] => [
  `${ROLE_LABEL}=drive`,
  `${CLONE_LABEL}=${main}`,
  `${RUNS_LABEL}=${runs}`,
  `${KEEP_LABEL}=${keep}`,
];

export const childRun = (
  main: string,
  space: Pick<AppSpace, "id" | "name">,
  start: Start,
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
  "claude",
  "--remote-control",
  remoteName(space.name, topicOf(start)),
  "--",
  promptOf(start),
];
