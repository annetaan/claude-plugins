export type AgentStatus = "idle" | "working" | "blocked" | "done" | "unknown";

export type TabInfo = {
  readonly tab_id: string;
  readonly workspace_id: string;
  readonly label: string;
  readonly pane_count: number;
};

export type PaneInfo = {
  readonly pane_id: string;
  readonly tab_id: string;
  readonly workspace_id: string;
  readonly agent?: string | null;
  readonly agent_status: AgentStatus;
};

export type AgentInfo = {
  readonly pane_id: string;
  readonly name?: string | null;
  readonly agent?: string | null;
  readonly agent_status: AgentStatus;
  readonly workspace_id: string;
};

export const LAUNCHER_LABEL = "launcher";
export const OURS = "rl-";
const NAME_LIMIT = 32;

export type LauncherState =
  | { readonly kind: "running"; readonly tab: string; readonly pane: string }
  | { readonly kind: "dead"; readonly tab: string; readonly pane: string }
  | { readonly kind: "none" };

const launcherTab = (workspace: string, tabs: readonly TabInfo[]): TabInfo | undefined =>
  tabs.find((tab) => tab.workspace_id === workspace && tab.label === LAUNCHER_LABEL);

export const launcherState = (
  workspace: string,
  tabs: readonly TabInfo[],
  panes: readonly PaneInfo[],
): LauncherState => {
  const tab = launcherTab(workspace, tabs);
  if (tab === undefined) {
    return { kind: "none" };
  }
  const inTab = panes.filter((pane) => pane.tab_id === tab.tab_id);
  const live = inTab.find((pane) => pane.agent === "claude");
  if (live !== undefined) {
    return { kind: "running", tab: tab.tab_id, pane: live.pane_id };
  }
  const first = inTab[0];
  return first === undefined
    ? { kind: "none" }
    : { kind: "dead", tab: tab.tab_id, pane: first.pane_id };
};

const liveNames = (agents: readonly AgentInfo[]): ReadonlySet<string> =>
  new Set(agents.flatMap((agent) => (typeof agent.name === "string" ? [agent.name] : [])));

const freeName = (base: string, agents: readonly AgentInfo[]): string => {
  const live = liveNames(agents);
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? "" : `-${n}`;
    const name = `${base.slice(0, NAME_LIMIT - suffix.length).replace(/-+$/u, "")}${suffix}`;
    if (!live.has(name)) {
      return name;
    }
  }
};

export const launcherName = (agents: readonly AgentInfo[]): string =>
  freeName(`${OURS}launcher`, agents);

export const sessionName = (topic: string, agents: readonly AgentInfo[]): string => {
  const slug = topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return freeName(`${OURS}${slug === "" ? "session" : slug}`, agents);
};

export const remoteName = (label: string, topic: string): string => `${label}: ${topic}`;

const start = (name: string, pane: string, args: readonly string[]): readonly string[] => [
  "agent",
  "start",
  name,
  "--kind",
  "claude",
  "--pane",
  pane,
  "--",
  ...args,
];

export const launcherArgs = (
  name: string,
  pane: string,
  label: string,
  plugin: string,
  script: string,
): readonly string[] =>
  start(name, pane, [
    "--remote-control",
    remoteName(label, LAUNCHER_LABEL),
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
  ]);

export const newArgs = (
  name: string,
  pane: string,
  label: string,
  topic: string,
  worktree: boolean,
): readonly string[] =>
  start(name, pane, [
    ...(worktree ? ["--worktree"] : []),
    "--remote-control",
    remoteName(label, topic),
  ]);

export const continueArgs = (
  name: string,
  pane: string,
  label: string,
  topic: string,
  session: string,
): readonly string[] =>
  start(name, pane, ["--resume", session, "--remote-control", remoteName(label, topic)]);

const agentOf = (pane: string, agents: readonly AgentInfo[]): AgentInfo | undefined =>
  agents.find((agent) => agent.pane_id === pane);

export type CloseVerdict =
  | { readonly ok: true; readonly tab: string }
  | {
      readonly ok: false;
      readonly reason: "no-pane" | "is-launcher" | "not-ours" | "not-idle" | "other-panes";
      readonly extra: Readonly<Record<string, string>>;
    };

export const closeVerdict = (
  pane: string,
  tabs: readonly TabInfo[],
  panes: readonly PaneInfo[],
  agents: readonly AgentInfo[],
): CloseVerdict => {
  const found = panes.find((candidate) => candidate.pane_id === pane);
  const tab = tabs.find((candidate) => candidate.tab_id === found?.tab_id);
  if (found === undefined || tab === undefined) {
    return { ok: false, reason: "no-pane", extra: { pane } };
  }
  if (tab.label === LAUNCHER_LABEL) {
    return { ok: false, reason: "is-launcher", extra: { pane } };
  }
  const agent = agentOf(pane, agents);
  if (agent?.name?.startsWith(OURS) !== true) {
    return { ok: false, reason: "not-ours", extra: { pane } };
  }
  if (agent.agent_status !== "idle" && agent.agent_status !== "done") {
    return { ok: false, reason: "not-idle", extra: { pane, state: agent.agent_status } };
  }
  if (panes.filter((candidate) => candidate.tab_id === tab.tab_id).length > 1) {
    return { ok: false, reason: "other-panes", extra: { pane, tab: tab.tab_id } };
  }
  return { ok: true, tab: tab.tab_id };
};

export type PaneEntry = {
  readonly tab: string;
  readonly tabLabel: string | null;
  readonly pane: string;
  readonly agent: string | null;
  readonly name: string | null;
  readonly state: AgentStatus;
  readonly ours: boolean;
  readonly launcher: boolean;
};

export const paneEntries = (
  tabs: readonly TabInfo[],
  panes: readonly PaneInfo[],
  agents: readonly AgentInfo[],
): readonly PaneEntry[] =>
  panes.map((pane) => {
    const tabLabel = tabs.find((tab) => tab.tab_id === pane.tab_id)?.label ?? null;
    const name = agentOf(pane.pane_id, agents)?.name ?? null;
    return {
      tab: pane.tab_id,
      tabLabel,
      pane: pane.pane_id,
      agent: pane.agent ?? null,
      name,
      state: pane.agent_status,
      ours: name?.startsWith(OURS) === true,
      launcher: tabLabel === LAUNCHER_LABEL,
    };
  });
