export type AgentState = "idle" | "working" | "blocked" | "done" | "error";

export type AppTerminal = { readonly terminal: string };

export type AppTab = {
  readonly id: string;
  readonly name: string;
  readonly terminals: readonly AppTerminal[];
};

export type AppSpace = {
  readonly id: string;
  readonly name: string;
  readonly tabs: readonly AppTab[];
};

export type CoreTerminal = {
  readonly address: string;
  readonly agent?: string | null;
  readonly status?: AgentState | null;
};

export type Mark = "launcher" | "session";

export const MARK = "annetaan.remote-launcher";

export const LAUNCHER_TAB = "launcher";

const tabOf = (space: AppSpace, terminal: string): AppTab | undefined =>
  space.tabs.find((tab) => tab.terminals.some((held) => held.terminal === terminal));

export const spaceOf = (spaces: readonly AppSpace[], self: string): AppSpace | undefined =>
  spaces.find((space) => tabOf(space, self) !== undefined);

export const tabNameOf = (space: AppSpace, terminal: string): string | null =>
  tabOf(space, terminal)?.name ?? null;

export type LauncherState =
  | { readonly kind: "running"; readonly terminal: string }
  | { readonly kind: "dead"; readonly terminal: string }
  | { readonly kind: "none" };

export const launcherState = (launchers: readonly CoreTerminal[]): LauncherState => {
  const live = launchers.find((launcher) => launcher.agent === "claude-code");
  if (live !== undefined) {
    return { kind: "running", terminal: live.address };
  }
  const first = launchers[0];
  return first === undefined ? { kind: "none" } : { kind: "dead", terminal: first.address };
};

export const remoteName = (space: string, topic: string): string => `${space}: ${topic}`;

export const launcherArgv = (space: string, plugin: string, script: string): readonly string[] => [
  "claude",
  "--remote-control",
  remoteName(space, LAUNCHER_TAB),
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
  "/annetaan:remote-launcher serve",
];

export const newArgv = (
  space: string,
  topic: string,
  worktree: boolean,
  prompt: string | null,
): readonly string[] => [
  "claude",
  ...(worktree ? ["--worktree"] : []),
  "--remote-control",
  remoteName(space, topic),
  ...(prompt === null ? [] : ["--", prompt]),
];

export const continueArgv = (space: string, topic: string, session: string): readonly string[] => [
  "claude",
  "--resume",
  session,
  "--remote-control",
  remoteName(space, topic),
];

export const ready = (status: AgentState | null | undefined): boolean =>
  status === "idle" || status === "done" || status === "working";

export type CloseVerdict =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: "no-terminal" | "is-launcher" | "not-ours" | "not-idle";
      readonly extra: Readonly<Record<string, string>>;
    };

export const closeVerdict = (
  terminal: string,
  core: readonly CoreTerminal[],
  sessions: ReadonlySet<string>,
  launchers: ReadonlySet<string>,
): CloseVerdict => {
  const found = core.find((candidate) => candidate.address === terminal);
  if (found === undefined) {
    return { ok: false, reason: "no-terminal", extra: { terminal } };
  }
  if (launchers.has(terminal)) {
    return { ok: false, reason: "is-launcher", extra: { terminal } };
  }
  if (!sessions.has(terminal)) {
    return { ok: false, reason: "not-ours", extra: { terminal } };
  }
  if (found.status !== "idle" && found.status !== "done") {
    return { ok: false, reason: "not-idle", extra: { terminal, state: found.status ?? "none" } };
  }
  return { ok: true };
};

export type TerminalEntry = {
  readonly terminal: string;
  readonly tab: string | null;
  readonly agent: string | null;
  readonly state: AgentState | "none";
  readonly ours: boolean;
  readonly launcher: boolean;
};

export const terminalEntries = (
  space: AppSpace,
  core: readonly CoreTerminal[],
  sessions: ReadonlySet<string>,
  launchers: ReadonlySet<string>,
): readonly TerminalEntry[] =>
  core.map((found) => ({
    terminal: found.address,
    tab: tabNameOf(space, found.address),
    agent: found.agent ?? null,
    state: found.status ?? "none",
    ours: sessions.has(found.address) || launchers.has(found.address),
    launcher: launchers.has(found.address),
  }));
