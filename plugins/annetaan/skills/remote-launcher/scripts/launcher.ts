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
import { run } from "../../../scripts/command.ts";
import { mainWorktree } from "../../../scripts/clone.ts";
import { entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";
import {
  closeVerdict,
  continueArgv,
  LAUNCHER_TAB,
  launcherArgv,
  launcherState,
  MARK,
  newArgv,
  ready,
  remoteName,
  remoteVerdict,
  spaceOf,
  tabNameOf,
  terminalEntries,
  typedName,
  type AgentState,
  type AppSpace,
  type CoreTerminal,
  type CoreTerminalDetail,
  type Mark,
} from "./pure/herdr.ts";
import {
  encodeProjectDir,
  endedEntry,
  headOf,
  holdsSessionsOf,
  lastTitle,
  lastUserMessage,
  matchAgent,
  newestFirst,
  parseRunningAgents,
  pickEnded,
  type Candidate,
  type EndedEntry,
  type Head,
  type Log,
  type RunningAgent,
} from "./pure/sessions.ts";
import { promptText, remoteOutcome } from "./pure/screen.ts";

const USAGE = `launcher.sh: open Claude Code sessions with Remote Control in tabs of the Herdr.app space it runs in.

Subcommands (each prints one JSON object with "status" on stdout):
  start                                   make sure the space has one live launcher: started, restarted or running
  list                                    the terminals of the space and the 10 newest ended sessions: listed
  new --topic <topic> [--worktree] [--prompt <request>]
                                          a new tab and a new session in it, with <request> as its first message: started
  continue --session <id> --topic <topic> a new tab resuming an ended session: started
  close --terminal <terminal>             end a terminal this skill started, when its session is idle: closed
  remote --terminal <terminal> --topic <topic>
                                          type /remote-control <space>-<topic> with hc keys into an idle Claude Code
                                          session of the space whose prompt line is empty: enabled, or active when
                                          Remote Control was already on. The space name and the topic may hold only
                                          ASCII letters, digits, space, - and .
A refusal prints {"status":"stop","reason":<code>,"message":<text>,...}.
Exit 1 is a usage error or an unexpected failure. Otherwise it exits 0.

Environment: REMOTE_LAUNCHER_PROJECTS overrides ~/.claude/projects (tests).
`;

const ENDED_LIMIT = 10;
const CHUNK = 65536;
const WAIT_SECONDS = "60";

type Context = { readonly space: AppSpace; readonly dir: string };

type Extra = Readonly<Record<string, string | null>>;

const parsed = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Failure(`${what} did not print JSON: ${text.trim()}`);
  }
};

const appError = (text: string): string => {
  try {
    const error = (JSON.parse(text) as { readonly error?: unknown }).error;
    return typeof error === "string" ? error : text;
  } catch {
    return text;
  }
};

const app = <T>(args: readonly string[], extra: Extra = {}): T => {
  const result = run(["herdr-app", ...args]);
  if (result.code !== 0) {
    const text = result.stdout.trim() === "" ? result.stderr.trim() : result.stdout.trim();
    return stop("herdr", appError(text), extra);
  }
  return parsed(result.stdout, `herdr-app ${args.join(" ")}`) as T;
};

const core = <T>(args: readonly string[], extra: Extra = {}): T => {
  const what = `hc ${args.join(" ")}`;
  const result = run(["hc", ...args, "--json"]);
  if (result.code !== 0) {
    const error = (
      parsed(result.stderr, what) as {
        readonly error?: { readonly kind?: string; readonly message: string };
      }
    ).error;
    if (error === undefined) {
      throw new Failure(`${what} failed: ${result.stderr.trim()}`);
    }
    return stop("herdr", error.message, {
      ...(error.kind === undefined ? {} : { code: error.kind }),
      ...extra,
    });
  }
  return parsed(result.stdout, what) as T;
};

const terminalsOf = (space: AppSpace, labels: readonly string[] = []): readonly CoreTerminal[] =>
  core<{ readonly terminals: readonly CoreTerminal[] }>([
    "ls",
    "--label",
    `herdr.space=${space.id}`,
    ...labels.flatMap((label) => ["--label", label]),
  ]).terminals;

const marked = (space: AppSpace, mark: Mark): readonly CoreTerminal[] =>
  terminalsOf(space, [`${MARK}=${mark}`]);

const addresses = (terminals: readonly CoreTerminal[]): ReadonlySet<string> =>
  new Set(terminals.map((terminal) => terminal.address));

const startIn = (
  space: AppSpace,
  folder: string,
  tab: string,
  argv: readonly string[],
  mark: Mark,
): string => {
  const { terminal } = app<{ readonly terminal: string }>([
    "do",
    "tab.new",
    JSON.stringify({ space: space.id, name: tab, folder, argv, focus: false }),
  ]);
  const made = { terminal, tab, session: remoteName(space.name, tab) };
  core(["label", terminal, `${MARK}=${mark}`], made);
  const waited = core<{ readonly status?: AgentState | null }>(
    ["wait", terminal, "--timeout", WAIT_SECONDS],
    made,
  );
  if (!ready(waited.status)) {
    const state = waited.status ?? "none";
    stop("not-ready", `the session reports ${state} after the wait`, { ...made, state });
  }
  return terminal;
};

const context = (): Context => {
  const self = process.env["HC_TERMINAL_ID"];
  if (self === undefined || self === "") {
    return stop(
      "not-in-herdr",
      "HC_TERMINAL_ID is not set: run this inside a terminal of a Herdr.app space",
    );
  }
  const space = spaceOf(app<{ readonly spaces: readonly AppSpace[] }>(["ls"]).spaces, self);
  if (space === undefined) {
    return stop("not-in-herdr", `terminal ${self} is in no space of Herdr.app`);
  }
  return { space, dir: mainWorktree() ?? process.cwd() };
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

const runningAgents = (): readonly RunningAgent[] => {
  const result = run(["claude", "agents", "--json"]);
  if (result.code !== 0) {
    throw new Failure(`claude agents --json failed: ${result.stderr.trim()}`);
  }
  return parseRunningAgents(parsed(result.stdout, "claude agents --json"));
};

const terminalDetail = (terminal: string): CoreTerminalDetail | null => {
  const result = run(["hc", "get", terminal, "--json"]);
  if (result.code !== 0) {
    return null;
  }
  try {
    const detail: unknown = JSON.parse(result.stdout);
    return typeof detail === "object" && detail !== null && !Array.isArray(detail)
      ? (detail as CoreTerminalDetail)
      : null;
  } catch {
    return null;
  }
};

const sessionLogPath = (
  agent: RunningAgent,
  logsBySession: ReadonlyMap<string, Log>,
): string | null => {
  if (agent.cwd !== null) {
    const direct = join(projectsDir(), encodeProjectDir(agent.cwd), `${agent.sessionId}.jsonl`);
    if (existsSync(direct)) {
      return direct;
    }
  }
  return logsBySession.get(agent.sessionId)?.path ?? null;
};

const logText = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

const terminalLastMessages = (
  coreTerminals: readonly CoreTerminal[],
  agents: readonly RunningAgent[],
  logs: readonly Log[],
): ReadonlyMap<string, string | null> => {
  const logsBySession = new Map(logs.map((log) => [log.session, log]));
  return new Map(
    coreTerminals
      .filter((terminal) => terminal.agent === "claude-code")
      .map((terminal) => {
        const agent = matchAgent(terminalDetail(terminal.address), agents);
        const path = agent === null ? null : sessionLogPath(agent, logsBySession);
        const text = path === null ? null : logText(path);
        return [terminal.address, text === null ? null : lastUserMessage(text)];
      }),
  );
};

function* candidates(logs: readonly Log[]): Generator<Candidate> {
  for (const log of logs) {
    const head = readHead(log.path);
    yield { log, head, cwdExists: head !== null && head.cwd !== null && existsSync(head.cwd) };
  }
}

const endedOf = (
  dir: string,
  logs: readonly Log[] = logsOf(dir),
  agents: readonly RunningAgent[] = runningAgents(),
): readonly EndedEntry[] =>
  pickEnded(
    candidates(newestFirst(logs)),
    dir,
    new Set(agents.map((agent) => agent.sessionId)),
    ENDED_LIMIT,
  ).map((ended) => {
    const text = readFileSync(ended.log.path, "utf8");
    return endedEntry(ended, lastTitle(text), lastUserMessage(text));
  });

const startForm = (ctx: Context): string => {
  const state = launcherState(marked(ctx.space, "launcher"));
  const session = remoteName(ctx.space.name, LAUNCHER_TAB);
  if (state.kind === "running") {
    return statusLine({ status: "running", terminal: state.terminal, session });
  }
  if (state.kind === "dead") {
    core(["kill", state.terminal]);
  }
  const terminal = startIn(
    ctx.space,
    ctx.dir,
    LAUNCHER_TAB,
    launcherArgv(
      ctx.space.name,
      resolve(import.meta.dirname, "../../.."),
      join(import.meta.dirname, "launcher.sh"),
    ),
    "launcher",
  );
  return statusLine({
    status: state.kind === "dead" ? "restarted" : "started",
    terminal,
    tab: LAUNCHER_TAB,
    session,
  });
};

const listForm = (ctx: Context): string => {
  const coreTerminals = terminalsOf(ctx.space);
  const logs = logsOf(ctx.dir);
  const agents = runningAgents();
  return statusLine({
    status: "listed",
    space: ctx.space.name,
    dir: ctx.dir,
    terminals: terminalEntries(
      ctx.space,
      coreTerminals,
      addresses(marked(ctx.space, "session")),
      addresses(marked(ctx.space, "launcher")),
      terminalLastMessages(coreTerminals, agents, logs),
    ),
    ended: endedOf(ctx.dir, logs, agents),
  });
};

const newForm = (ctx: Context, topic: string, worktree: boolean, prompt: string | null): string => {
  const terminal = startIn(
    ctx.space,
    ctx.dir,
    topic,
    newArgv(ctx.space.name, topic, worktree, prompt),
    "session",
  );
  return statusLine({
    status: "started",
    terminal,
    tab: topic,
    session: remoteName(ctx.space.name, topic),
    cwd: ctx.dir,
    worktree,
  });
};

const continueForm = (ctx: Context, id: string, topic: string): string => {
  const found = endedOf(ctx.dir).find((ended) => ended.session === id);
  if (found === undefined) {
    return stop(
      "not-ended",
      `${id} is not among the ended sessions of this space: it is running, too old, unknown, or its directory is gone`,
      { session: id },
    );
  }
  const terminal = startIn(
    ctx.space,
    found.cwd,
    topic,
    continueArgv(ctx.space.name, topic, id),
    "session",
  );
  return statusLine({
    status: "started",
    terminal,
    tab: topic,
    session: remoteName(ctx.space.name, topic),
    cwd: found.cwd,
    resumed: id,
  });
};

const CLOSE_MESSAGES = {
  "no-terminal": "that terminal is not a live terminal of this space",
  "is-launcher": "that terminal is the launcher",
  "not-ours": "this skill did not start that terminal",
  "not-idle": "the session in that terminal is not idle",
} as const;

const closeForm = (ctx: Context, terminal: string): string => {
  const verdict = closeVerdict(
    terminal,
    terminalsOf(ctx.space),
    addresses(marked(ctx.space, "session")),
    addresses(marked(ctx.space, "launcher")),
  );
  if (!verdict.ok) {
    return stop(verdict.reason, CLOSE_MESSAGES[verdict.reason], verdict.extra);
  }
  core(["kill", terminal]);
  return statusLine({ status: "closed", terminal, tab: tabNameOf(ctx.space, terminal) });
};

const REMOTE_MESSAGES = {
  "no-terminal": "that terminal is not a live terminal of this space",
  "not-claude": "that terminal does not run Claude Code",
  "not-idle": "the session in that terminal is not idle",
} as const;

const screenOf = (terminal: string, extra: Extra): string =>
  core<{ readonly text: string }>(["read", terminal], extra).text;

const remoteForm = (ctx: Context, terminal: string, topic: string): string => {
  const typed = typedName(ctx.space.name, topic);
  if (!typed.ok) {
    return stop(
      "not-typable",
      `the ${typed.in === "space" ? "space name" : "topic"} holds ${typed.characters}, which hc keys cannot type`,
      { in: typed.in, characters: typed.characters },
    );
  }
  const verdict = remoteVerdict(terminal, terminalsOf(ctx.space));
  if (!verdict.ok) {
    return stop(verdict.reason, REMOTE_MESSAGES[verdict.reason], verdict.extra);
  }
  const extra = { terminal, tab: tabNameOf(ctx.space, terminal) };
  const before = screenOf(terminal, extra);
  const prompt = promptText(before);
  if (prompt === null) {
    return stop("no-prompt", "the session shows no prompt line, maybe a dialog or a menu", extra);
  }
  if (prompt !== "") {
    return stop("draft", "the prompt line of the session holds text", { ...extra, prompt });
  }
  core(["keys", terminal, ...typed.keys], extra);
  core(["keys", terminal, "enter"], extra);
  let outcome = remoteOutcome(before, screenOf(terminal, extra), typed.name);
  if (outcome.kind === "pending") {
    core(["wait", terminal, "--output", "code/session_", "--timeout", WAIT_SECONDS], extra);
    outcome = remoteOutcome(before, screenOf(terminal, extra), typed.name);
  }
  switch (outcome.kind) {
    case "active":
      core(["keys", terminal, "esc"], extra);
      return statusLine({ status: "active", ...extra, url: outcome.url });
    case "enabled":
      return statusLine({ status: "enabled", ...extra, session: typed.name, url: outcome.url });
    case "refused":
      return stop("not-active", outcome.line, extra);
    case "pending":
      return stop("not-active", "the session showed no Remote Control line after the wait", extra);
  }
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

const promptOf = (found: ReadonlyMap<string, string | true>): string | null => {
  if (!found.has("--prompt")) {
    return null;
  }
  const prompt = required(found, "--prompt");
  if (prompt.trim() === "") {
    throw new UsageError("--prompt must hold text");
  }
  return prompt;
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
      const found = options(rest, ["--topic", "--prompt"], ["--worktree"]);
      const topic = topicOf(found);
      const prompt = promptOf(found);
      return newForm(context(), topic, found.has("--worktree"), prompt);
    }
    case "continue": {
      const found = options(rest, ["--session", "--topic"], []);
      const id = required(found, "--session");
      const topic = topicOf(found);
      return continueForm(context(), id, topic);
    }
    case "close": {
      const terminal = required(options(rest, ["--terminal"], []), "--terminal");
      return closeForm(context(), terminal);
    }
    case "remote": {
      const found = options(rest, ["--terminal", "--topic"], []);
      const terminal = required(found, "--terminal");
      const topic = topicOf(found);
      return remoteForm(context(), terminal, topic);
    }
    default:
      throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
};

entry(import.meta.url, "launcher", USAGE, main);
