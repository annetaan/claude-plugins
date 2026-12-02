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

export type CoreTerminalDetail = {
  readonly pid?: number | null;
  readonly foreground?: {
    readonly pid?: number | null;
  } | null;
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

export const settled = (status: AgentState | null | undefined): boolean =>
  status === "idle" || status === "done";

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
  if (!settled(found.status)) {
    return { ok: false, reason: "not-idle", extra: { terminal, state: found.status ?? "none" } };
  }
  return { ok: true };
};

export type RemoteVerdict =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: "no-terminal" | "not-claude" | "not-idle";
      readonly extra: Readonly<Record<string, string>>;
    };

export const remoteVerdict = (terminal: string, core: readonly CoreTerminal[]): RemoteVerdict => {
  const found = core.find((candidate) => candidate.address === terminal);
  if (found === undefined) {
    return { ok: false, reason: "no-terminal", extra: { terminal } };
  }
  if (found.agent !== "claude-code") {
    return { ok: false, reason: "not-claude", extra: { terminal, agent: found.agent ?? "none" } };
  }
  if (!settled(found.status)) {
    return { ok: false, reason: "not-idle", extra: { terminal, state: found.status ?? "none" } };
  }
  return { ok: true };
};

export type TypedName =
  | { readonly ok: true; readonly name: string; readonly keys: readonly string[] }
  | { readonly ok: false; readonly in: "space" | "topic"; readonly characters: string };

const keyOf = (character: string): string | null => {
  if (/^[a-z0-9.-]$/u.test(character)) {
    return character;
  }
  if (/^[A-Z]$/u.test(character)) {
    return `shift+${character.toLowerCase()}`;
  }
  return character === " " ? "space" : null;
};

const untypable = (text: string): string =>
  [...new Set(Array.from(text).filter((character) => keyOf(character) === null))].join("");

export const typedName = (space: string, topic: string): TypedName => {
  for (const [where, text] of [
    ["space", space],
    ["topic", topic],
  ] as const) {
    const characters = untypable(text);
    if (characters !== "") {
      return { ok: false, in: where, characters };
    }
  }
  const name = `${space}-${topic}`;
  return {
    ok: true,
    name,
    keys: ["/", ...Array.from("remote-control", keyOf), "space", ...Array.from(name, keyOf)].filter(
      (key): key is string => key !== null,
    ),
  };
};

export type TerminalEntry = {
  readonly terminal: string;
  readonly tab: string | null;
  readonly agent: string | null;
  readonly state: AgentState | "none";
  readonly ours: boolean;
  readonly launcher: boolean;
  readonly lastUserMessage: string | null;
};

export const terminalEntries = (
  space: AppSpace,
  core: readonly CoreTerminal[],
  sessions: ReadonlySet<string>,
  launchers: ReadonlySet<string>,
  lastUserMessages: ReadonlyMap<string, string | null>,
): readonly TerminalEntry[] =>
  core.map((found) => ({
    terminal: found.address,
    tab: tabNameOf(space, found.address),
    agent: found.agent ?? null,
    state: found.status ?? "none",
    ours: sessions.has(found.address) || launchers.has(found.address),
    launcher: launchers.has(found.address),
    lastUserMessage: lastUserMessages.get(found.address) ?? null,
  }));
