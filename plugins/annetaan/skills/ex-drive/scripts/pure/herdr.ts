export type AgentState = "idle" | "working" | "blocked" | "done" | "error";

export type Kind = "workflow" | "pj-auto" | "deps";

export type Role = "drive" | "run" | "deps";

export const ROLE_LABEL = "annetaan.ex-drive";
export const CLONE_LABEL = "annetaan.ex-drive.clone";
export const ISSUE_LABEL = "annetaan.ex-drive.issue";
export const RUNS_LABEL = "annetaan.ex-drive.runs";
export const STALE_LABEL = "annetaan.ex-drive.stale";

export const DRIVE_TAB = "ex-drive";

export const DEFAULT_RUNS = 2;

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
  };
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

export const driveLabels = (main: string, runs: number): readonly string[] => [
  `${ROLE_LABEL}=drive`,
  `${CLONE_LABEL}=${main}`,
  `${RUNS_LABEL}=${runs}`,
];

export const childRun = (
  main: string,
  space: Pick<AppSpace, "id" | "name">,
  start: Start,
): readonly ["run", ...string[]] => [
  "run",
  "--bg",
  "--outlive-parent",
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
