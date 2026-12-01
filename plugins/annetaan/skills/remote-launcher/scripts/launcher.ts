import {
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  closeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { run, type RunResult } from "../../../scripts/command.ts";
import { mainWorktree } from "../../../scripts/clone.ts";
import { entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";
import {
  closeVerdict,
  continueArgs,
  LAUNCHER_LABEL,
  launcherArgs,
  launcherName,
  launcherState,
  newArgs,
  paneEntries,
  remoteName,
  sessionName,
  type AgentInfo,
  type PaneInfo,
  type TabInfo,
} from "./pure/herdr.ts";
import {
  endedEntry,
  headOf,
  holdsSessionsOf,
  lastTitle,
  newestFirst,
  pickEnded,
  type Candidate,
  type EndedEntry,
  type Head,
  type Log,
} from "./pure/sessions.ts";

const USAGE = `launcher.sh: open Claude Code sessions with Remote Control in tabs of the herdr workspace it runs in.

Subcommands (each prints one JSON object with "status" on stdout):
  start                                   make sure the workspace has one live launcher: started, restarted or running
  list                                    the panes of the workspace and the 10 newest ended sessions: listed
  new --topic <topic> [--worktree]        a new tab and a new session in it: started
  continue --session <id> --topic <topic> a new tab resuming an ended session: started
  close --pane <pane id>                  close the tab of a pane this skill started, when its agent is idle: closed
A refusal prints {"status":"stop","reason":<code>,"message":<text>,...}.
Exit 1 is a usage error or an unexpected failure. Otherwise it exits 0.

Environment: REMOTE_LAUNCHER_PROJECTS overrides ~/.claude/projects (tests).
`;

const ENDED_LIMIT = 10;
const CHUNK = 65536;

type Context = { readonly workspace: string; readonly label: string; readonly dir: string };

type HerdrError = { readonly code: string; readonly message: string };

const parsed = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Failure(`${what} did not print JSON: ${text.trim()}`);
  }
};

const herdrError = (result: RunResult, args: readonly string[]): HerdrError => {
  const text = result.stderr.trim() === "" ? result.stdout : result.stderr;
  const error = (parsed(text, `herdr ${args.join(" ")}`) as { readonly error?: HerdrError }).error;
  if (error === undefined) {
    throw new Failure(`herdr ${args.join(" ")} failed: ${text.trim()}`);
  }
  return error;
};

type HerdrReply =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly error: HerdrError };

const herdrReply = (args: readonly string[]): HerdrReply => {
  const result = run(["herdr", ...args]);
  if (result.code !== 0) {
    return { ok: false, error: herdrError(result, args) };
  }
  const reply = parsed(result.stdout, `herdr ${args.join(" ")}`) as { readonly result: unknown };
  return { ok: true, result: reply.result };
};

const herdr = <T>(args: readonly string[]): T => {
  const reply = herdrReply(args);
  if (!reply.ok) {
    return stop("herdr", reply.error.message, { code: reply.error.code });
  }
  return reply.result as T;
};

const startAgent = (args: readonly string[], tab: string, pane: string, name: string): void => {
  const reply = herdrReply(args);
  if (reply.ok) {
    return;
  }
  const { code, message } = reply.error;
  if (code === "agent_not_ready" || code === "timeout") {
    stop("not-ready", message, { tab, pane, name });
  }
  stop("herdr", message, { code, tab, pane });
};

const tabsOf = (workspace: string): readonly TabInfo[] =>
  herdr<{ readonly tabs: readonly TabInfo[] }>(["tab", "list", "--workspace", workspace]).tabs;

const panesOf = (workspace: string): readonly PaneInfo[] =>
  herdr<{ readonly panes: readonly PaneInfo[] }>(["pane", "list", "--workspace", workspace]).panes;

const agentsOf = (): readonly AgentInfo[] =>
  herdr<{ readonly agents: readonly AgentInfo[] }>(["agent", "list"]).agents;

const createTab = (
  workspace: string,
  cwd: string,
  label: string,
): { readonly tab: string; readonly pane: string } => {
  const created = herdr<{ readonly tab: TabInfo; readonly root_pane: PaneInfo }>([
    "tab",
    "create",
    "--workspace",
    workspace,
    "--cwd",
    cwd,
    "--label",
    label,
    "--no-focus",
  ]);
  return { tab: created.tab.tab_id, pane: created.root_pane.pane_id };
};

const context = (): Context => {
  const self = process.env["HERDR_PANE_ID"];
  if (self === undefined || self === "") {
    return stop(
      "not-in-herdr",
      "HERDR_PANE_ID is not set: run this inside a pane of a herdr workspace",
    );
  }
  const workspace = herdr<{ readonly pane: PaneInfo }>(["pane", "get", self]).pane.workspace_id;
  const label = herdr<{ readonly workspace: { readonly label: string } }>([
    "workspace",
    "get",
    workspace,
  ]).workspace.label;
  return { workspace, label, dir: mainWorktree() ?? process.cwd() };
};

const projectsDir = (): string =>
  process.env["REMOTE_LAUNCHER_PROJECTS"] || join(homedir(), ".claude", "projects");

const logsOf = (dir: string): readonly Log[] => {
  const base = projectsDir();
  return readdirSync(base, { withFileTypes: true })
    .filter((found) => found.isDirectory() && holdsSessionsOf(found.name, dir))
    .flatMap((found) =>
      readdirSync(join(base, found.name))
        .filter((name) => name.endsWith(".jsonl"))
        .map((name) => {
          const path = join(base, found.name, name);
          return {
            path,
            session: name.slice(0, -".jsonl".length),
            mtimeMs: statSync(path).mtimeMs,
          };
        }),
    );
};

const readHead = (path: string): Head | null => {
  const fd = openSync(path, "r");
  try {
    const chunks: Buffer[] = [];
    const buffer = Buffer.alloc(CHUNK);
    for (;;) {
      const read = readSync(fd, buffer, 0, CHUNK, null);
      if (read === 0) {
        return headOf(`${Buffer.concat(chunks).toString("utf8")}\n`);
      }
      chunks.push(Buffer.from(buffer.subarray(0, read)));
      const head = headOf(Buffer.concat(chunks).toString("utf8"));
      if (head !== null) {
        return head;
      }
    }
  } finally {
    closeSync(fd);
  }
};

const runningSessions = (): ReadonlySet<string> => {
  const result = run(["claude", "agents", "--json"]);
  if (result.code !== 0) {
    throw new Failure(`claude agents --json failed: ${result.stderr.trim()}`);
  }
  const agents = parsed(result.stdout, "claude agents --json") as readonly {
    readonly sessionId?: string;
  }[];
  return new Set(
    agents.flatMap((agent) => (agent.sessionId === undefined ? [] : [agent.sessionId])),
  );
};

function* candidates(logs: readonly Log[]): Generator<Candidate> {
  for (const log of logs) {
    const head = readHead(log.path);
    yield { log, head, cwdExists: head !== null && head.cwd !== null && existsSync(head.cwd) };
  }
}

const endedOf = (dir: string): readonly EndedEntry[] =>
  pickEnded(candidates(newestFirst(logsOf(dir))), dir, runningSessions(), ENDED_LIMIT).map(
    (ended) => endedEntry(ended, lastTitle(readFileSync(ended.log.path, "utf8"))),
  );

const startForm = (ctx: Context): string => {
  const agents = agentsOf();
  const state = launcherState(ctx.workspace, tabsOf(ctx.workspace), panesOf(ctx.workspace));
  const session = remoteName(ctx.label, LAUNCHER_LABEL);
  if (state.kind === "running") {
    const name = agents.find((agent) => agent.pane_id === state.pane)?.name ?? null;
    return statusLine({ status: "running", tab: state.tab, pane: state.pane, name, session });
  }
  const { tab, pane } =
    state.kind === "dead" ? state : createTab(ctx.workspace, ctx.dir, LAUNCHER_LABEL);
  const name = launcherName(agents);
  startAgent(
    launcherArgs(
      name,
      pane,
      ctx.label,
      resolve(import.meta.dirname, "../../.."),
      join(import.meta.dirname, "launcher.sh"),
    ),
    tab,
    pane,
    name,
  );
  return statusLine({
    status: state.kind === "dead" ? "restarted" : "started",
    tab,
    pane,
    name,
    session,
  });
};

const listForm = (ctx: Context): string =>
  statusLine({
    status: "listed",
    label: ctx.label,
    dir: ctx.dir,
    panes: paneEntries(tabsOf(ctx.workspace), panesOf(ctx.workspace), agentsOf()),
    ended: endedOf(ctx.dir),
  });

const newForm = (ctx: Context, topic: string, worktree: boolean): string => {
  const agents = agentsOf();
  const { tab, pane } = createTab(ctx.workspace, ctx.dir, topic);
  const name = sessionName(topic, agents);
  startAgent(newArgs(name, pane, ctx.label, topic, worktree), tab, pane, name);
  return statusLine({
    status: "started",
    tab,
    pane,
    name,
    session: remoteName(ctx.label, topic),
    cwd: ctx.dir,
    worktree,
  });
};

const continueForm = (ctx: Context, id: string, topic: string): string => {
  const found = endedOf(ctx.dir).find((ended) => ended.session === id);
  if (found === undefined) {
    return stop(
      "not-ended",
      `${id} is not among the ended sessions of this workspace: it is running, too old, unknown, or its directory is gone`,
      { session: id },
    );
  }
  const agents = agentsOf();
  const { tab, pane } = createTab(ctx.workspace, found.cwd, topic);
  const name = sessionName(topic, agents);
  startAgent(continueArgs(name, pane, ctx.label, topic, id), tab, pane, name);
  return statusLine({
    status: "started",
    tab,
    pane,
    name,
    session: remoteName(ctx.label, topic),
    cwd: found.cwd,
    resumed: id,
  });
};

const CLOSE_MESSAGES = {
  "no-pane": "that pane is not in this workspace",
  "is-launcher": "that pane is in the launcher tab",
  "not-ours": "this skill did not start the agent in that pane",
  "not-idle": "the agent in that pane is not idle",
  "other-panes": "that tab holds other panes as well",
} as const;

const closeForm = (ctx: Context, pane: string): string => {
  const verdict = closeVerdict(pane, tabsOf(ctx.workspace), panesOf(ctx.workspace), agentsOf());
  if (!verdict.ok) {
    return stop(verdict.reason, CLOSE_MESSAGES[verdict.reason], verdict.extra);
  }
  herdr(["tab", "close", verdict.tab]);
  return statusLine({ status: "closed", tab: verdict.tab, pane });
};

const options = (
  args: readonly string[],
  valued: readonly string[],
  flags: readonly string[],
): ReadonlyMap<string, string | true> => {
  const found = new Map<string, string | true>();
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i] ?? "";
    if (found.has(key)) {
      throw new UsageError(`${key} given twice`);
    }
    if (flags.includes(key)) {
      found.set(key, true);
    } else if (valued.includes(key)) {
      const value = args[i + 1];
      if (value === undefined) {
        throw new UsageError(`${key} needs a value`);
      }
      found.set(key, value);
      i += 1;
    } else {
      throw new UsageError(`unknown argument: ${key}`);
    }
  }
  return found;
};

const required = (found: ReadonlyMap<string, string | true>, key: string): string => {
  const value = found.get(key);
  if (typeof value !== "string") {
    throw new UsageError(`${key} is required`);
  }
  return value;
};

const topicOf = (found: ReadonlyMap<string, string | true>): string => {
  const topic = required(found, "--topic");
  if (topic.trim() === "" || /[\r\n]/u.test(topic)) {
    throw new UsageError("--topic must be one line of text");
  }
  return topic;
};

const main = (args: readonly string[]): string => {
  const [command, ...rest] = args;
  switch (command) {
    case "start":
    case "list": {
      options(rest, [], []);
      const ctx = context();
      return command === "start" ? startForm(ctx) : listForm(ctx);
    }
    case "new": {
      const found = options(rest, ["--topic"], ["--worktree"]);
      const topic = topicOf(found);
      return newForm(context(), topic, found.has("--worktree"));
    }
    case "continue": {
      const found = options(rest, ["--session", "--topic"], []);
      const id = required(found, "--session");
      const topic = topicOf(found);
      return continueForm(context(), id, topic);
    }
    case "close": {
      const pane = required(options(rest, ["--pane"], []), "--pane");
      return closeForm(context(), pane);
    }
    default:
      throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
};

entry(import.meta.url, "launcher", USAGE, main);
