import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  closeVerdict,
  continueArgv,
  launcherArgv,
  launcherState,
  newArgv,
  ready,
  remoteVerdict,
  spaceOf,
  terminalEntries,
  typedName,
  type AgentState,
  type AppSpace,
  type CoreTerminal,
  type CoreTerminalDetail,
} from "../../plugins/remote-launcher/skills/start/scripts/pure/herdr.ts";
import {
  encodeProjectDir,
  headOf,
  holdsSessionsOf,
  lastTitle,
  lastUserMessage,
  matchAgent,
  newestFirst,
  parseRunningAgents,
  pickEnded,
  type Candidate,
  type Head,
} from "../../plugins/remote-launcher/skills/start/scripts/pure/sessions.ts";
import {
  promptText,
  remoteOutcome,
} from "../../plugins/remote-launcher/skills/start/scripts/pure/screen.ts";

const root = join(import.meta.dirname, "../..");
const skill = join(root, "plugins/remote-launcher/skills/start");
const script = join(skill, "scripts/launcher.sh");
const plugin = join(root, "plugins/remote-launcher");

const terminal = (
  address: string,
  agent: string | null = null,
  status: AgentState | null = null,
): CoreTerminal => ({
  address,
  ...(agent === null ? {} : { agent }),
  ...(status === null ? {} : { status }),
});

const space = (tabs: Readonly<Record<string, readonly string[]>>): AppSpace => ({
  id: "s1",
  name: "proj",
  tabs: Object.entries(tabs).map(([name, held], i) => ({
    id: `tb${i + 1}`,
    name,
    terminals: held.map((address) => ({ terminal: address })),
  })),
});

test("launcher state: running when a marked launcher runs claude-code, dead when it runs something else, none without one", () => {
  assert.deepEqual(launcherState([terminal("t2", "zsh"), terminal("t3", "claude-code", "idle")]), {
    kind: "running",
    terminal: "t3",
  });
  assert.deepEqual(launcherState([terminal("t2", "zsh"), terminal("t4")]), {
    kind: "dead",
    terminal: "t2",
  });
  assert.deepEqual(launcherState([]), { kind: "none" });
});

test("launcher argv: restricted, plugin dir, Bash only, dontAsk, the script rule, and -- before the serve prompt", () => {
  assert.deepEqual(launcherArgv("proj", "/plug", "/plug/s/launcher.sh"), [
    "claude",
    "--remote-control",
    "proj: launcher",
    "--restricted",
    "--plugin-dir",
    "/plug",
    "--tools",
    "Bash",
    "--permission-mode",
    "dontAsk",
    "--allowedTools",
    "Bash(/plug/s/launcher.sh *)",
    "--",
    "/remote-launcher:start serve",
  ]);
});

test("session argv: new adds --worktree only when asked, continue resumes the id, both name <space>: <topic>", () => {
  assert.deepEqual(newArgv("proj", "ログイン", false, null), [
    "claude",
    "--remote-control",
    "proj: ログイン",
  ]);
  assert.deepEqual(newArgv("proj", "ログイン", true, null), [
    "claude",
    "--worktree",
    "--remote-control",
    "proj: ログイン",
  ]);
  assert.deepEqual(newArgv("proj", "x", true, '-a "b"\n/c'), [
    "claude",
    "--worktree",
    "--remote-control",
    "proj: x",
    "--",
    '-a "b"\n/c',
  ]);
  assert.deepEqual(continueArgv("proj", "old work", "abc-123"), [
    "claude",
    "--resume",
    "abc-123",
    "--remote-control",
    "proj: old work",
  ]);
});

test("close verdict: ok only for our idle or done session, each other case its code", () => {
  const core = [
    terminal("t2", "claude-code", "idle"),
    terminal("t4", "claude-code", "idle"),
    terminal("t5", "claude-code", "done"),
    terminal("t6", "claude-code", "idle"),
    terminal("t7", "claude-code", "working"),
    terminal("t8", "claude-code", "blocked"),
    terminal("t9", "claude-code", "error"),
    terminal("t10", "zsh"),
  ];
  const sessions = new Set(["t4", "t5", "t7", "t8", "t9", "t10", "t11"]);
  const launchers = new Set(["t2"]);
  assert.deepEqual(closeVerdict("t4", core, sessions, launchers), { ok: true });
  assert.deepEqual(closeVerdict("t5", core, sessions, launchers), { ok: true });
  assert.deepEqual(closeVerdict("t11", core, sessions, launchers), {
    ok: false,
    reason: "no-terminal",
    extra: { terminal: "t11" },
  });
  assert.deepEqual(closeVerdict("t2", core, sessions, launchers), {
    ok: false,
    reason: "is-launcher",
    extra: { terminal: "t2" },
  });
  assert.deepEqual(closeVerdict("t6", core, sessions, launchers), {
    ok: false,
    reason: "not-ours",
    extra: { terminal: "t6" },
  });
  for (const [address, state] of [
    ["t7", "working"],
    ["t8", "blocked"],
    ["t9", "error"],
    ["t10", "none"],
  ] as const) {
    assert.deepEqual(closeVerdict(address, core, sessions, launchers), {
      ok: false,
      reason: "not-idle",
      extra: { terminal: address, state },
    });
  }
});

test("remote verdict: ok only for an idle or done claude-code terminal of the space, each other case its code", () => {
  const core = [
    terminal("t2", "claude-code", "idle"),
    terminal("t3", "claude-code", "done"),
    terminal("t4", "zsh"),
    terminal("t5"),
    terminal("t6", "claude-code", "working"),
    terminal("t7", "claude-code", "blocked"),
    terminal("t8", "claude-code"),
  ];
  assert.deepEqual(remoteVerdict("t2", core), { ok: true });
  assert.deepEqual(remoteVerdict("t3", core), { ok: true });
  assert.deepEqual(remoteVerdict("t9", core), {
    ok: false,
    reason: "no-terminal",
    extra: { terminal: "t9" },
  });
  for (const [address, agent] of [
    ["t4", "zsh"],
    ["t5", "none"],
  ] as const) {
    assert.deepEqual(remoteVerdict(address, core), {
      ok: false,
      reason: "not-claude",
      extra: { terminal: address, agent },
    });
  }
  for (const [address, state] of [
    ["t6", "working"],
    ["t7", "blocked"],
    ["t8", "none"],
  ] as const) {
    assert.deepEqual(remoteVerdict(address, core), {
      ok: false,
      reason: "not-idle",
      extra: { terminal: address, state },
    });
  }
});

test("typed name: <space>-<topic>, shift+ for capitals, space and - and . as keys, the first refused characters of the space name, then of the topic", () => {
  assert.deepEqual(typedName("proj", "Login fix 2.1"), {
    ok: true,
    name: "proj-Login fix 2.1",
    keys: [
      ..."/remote-control".split(""),
      "space",
      ..."proj-".split(""),
      "shift+l",
      ..."ogin".split(""),
      "space",
      ..."fix".split(""),
      "space",
      "2",
      ".",
      "1",
    ],
  });
  assert.deepEqual(typedName("proj", "ログイン"), {
    ok: false,
    in: "topic",
    characters: "ログイン",
  });
  assert.deepEqual(typedName("proj", "a:b_c:"), { ok: false, in: "topic", characters: ":_" });
  assert.deepEqual(typedName("my:space", "ログ"), { ok: false, in: "space", characters: ":" });
});

const RULE = "─".repeat(40);

const shown = (above: readonly string[], ...inBox: readonly string[]): string =>
  ["", " ▐▛███▛█   Claude Code", ...above, RULE, ...inBox, RULE, "  ⏵⏵ auto mode on"].join("\n");

const box = (...lines: readonly string[]): string => shown([], ...lines);

const idleWith = (above: readonly string[]): string => shown(above, "❯ ");

const URL = "https://claude.ai/code/session_X";

const dialog = [
  "▔".repeat(40),
  "  Remote Control",
  "",
  `  This session is available in the Claude mobile app and at ${URL}.`,
  "",
  "    Disconnect this session",
  "    Show QR code",
  "  ❯ Continue",
  "",
  "  Esc to close",
];

const echoed = (name: string, said: readonly string[]): readonly string[] => [
  "",
  `❯ /remote-control ${name}`,
  "",
  ...said,
  "",
];

test("prompt text: empty box, a draft, a multi-line draft, a Try placeholder as text, null without a box or under a dialog", () => {
  assert.equal(promptText(box("❯ ")), "");
  assert.equal(promptText(box("❯ hi")), "hi");
  assert.equal(promptText(box("❯ first line", "  second line")), "first line\nsecond line");
  assert.equal(promptText(box('❯ Try "fix typecheck errors"')), 'Try "fix typecheck errors"');
  assert.equal(promptText("❯ hi\n  ⏵⏵ auto mode on"), null);
  assert.equal(promptText([RULE, "  /annetaan:workflow", "    /yomiyasu", RULE].join("\n")), null);
  assert.equal(promptText(["", ...dialog].join("\n")), null);
});

test("remote outcome: enabled with the url, active from the dialog even with an old echo above it, a url or an echo wrapped over two lines, a name ending in a space, refused with the next line, pending without the echo or with the command still in the box, even under an old echo of the same name, pending for an earlier echo of the same name that was on the screen before typing, enabled for a second echo, enabled under a box with text", () => {
  const name = "proj-Login fix";
  const active = `  /remote-control is active · Continue here, on your phone, or at ${URL}`;
  const empty = box("❯ ");
  const earlier = idleWith(echoed(name, [active]));
  assert.deepEqual(remoteOutcome(empty, idleWith(echoed(name, [active])), name), {
    kind: "enabled",
    url: URL,
  });
  assert.deepEqual(
    remoteOutcome(
      empty,
      idleWith(
        echoed(name, [
          "  /remote-control is active · Continue here, on your phone, or at https://claude.ai/code/",
          "  session_X",
        ]),
      ),
      name,
    ),
    { kind: "enabled", url: URL },
  );
  assert.deepEqual(
    remoteOutcome(earlier, [...echoed(name, [active]), ...dialog].join("\n"), name),
    { kind: "active", url: URL },
  );
  assert.deepEqual(
    remoteOutcome(
      empty,
      [
        ...dialog.slice(0, 3),
        "  This session is available in the Claude mobile app and at https://claude.ai/code/sess",
        "  ion_X.",
        ...dialog.slice(4),
      ].join("\n"),
      name,
    ),
    { kind: "active", url: URL },
  );
  assert.deepEqual(
    remoteOutcome(empty, idleWith(echoed(name, ["  Remote Control is not available"])), name),
    { kind: "refused", line: "Remote Control is not available" },
  );
  assert.deepEqual(remoteOutcome(empty, box("❯ "), name), { kind: "pending" });
  assert.deepEqual(remoteOutcome(empty, box(`❯ /remote-control ${name}`), name), {
    kind: "pending",
  });
  assert.deepEqual(
    remoteOutcome(earlier, shown(echoed(name, [active]), `❯ /remote-control ${name}`), name),
    { kind: "pending" },
  );
  assert.deepEqual(
    remoteOutcome(
      empty,
      idleWith([
        "",
        "❯ /remote-control proj-Login",
        "  fix",
        "",
        "  /remote-control is active · Continue here, on your phone,",
        "  or at https://claude.ai/code/",
        "  session_X",
        "",
      ]),
      name,
    ),
    { kind: "enabled", url: URL },
  );
  assert.deepEqual(remoteOutcome(empty, idleWith(echoed(name, [active])), `${name} `), {
    kind: "enabled",
    url: URL,
  });
  assert.deepEqual(remoteOutcome(empty, idleWith(echoed("proj-other", [active])), name), {
    kind: "pending",
  });
  assert.deepEqual(remoteOutcome(empty, ["", `❯ /remote-control ${name}`, ""].join("\n"), name), {
    kind: "pending",
  });
  assert.deepEqual(remoteOutcome(earlier, earlier, name), { kind: "pending" });
  assert.deepEqual(
    remoteOutcome(
      earlier,
      idleWith([...echoed(name, [active]), ...echoed(name, [active]).slice(1)]),
      name,
    ),
    { kind: "enabled", url: URL },
  );
  assert.deepEqual(remoteOutcome(empty, shown(echoed(name, [active]), "❯ hi"), name), {
    kind: "enabled",
    url: URL,
  });
});

test("ready: idle, done and working are ready; blocked, error and no status are not", () => {
  for (const status of ["idle", "done", "working"] as const) {
    assert.equal(ready(status), true, status);
  }
  for (const status of ["blocked", "error", null, undefined] as const) {
    assert.equal(ready(status), false, String(status));
  }
});

test("terminal entries: tab name from the app, state from the core, ours and launcher from the marks, lastUserMessage from the map", () => {
  const app = space({ main: ["t1"], launcher: ["t2"], "Login fix": ["t4", "t6"] });
  const other: AppSpace = { ...space({ elsewhere: ["t8"] }), id: "s2", name: "other" };
  assert.equal(spaceOf([other, app], "t6"), app);
  assert.equal(spaceOf([other, app], "t9"), undefined);
  assert.deepEqual(
    terminalEntries(
      app,
      [
        terminal("t1", "claude-code", "working"),
        terminal("t2", "claude-code", "idle"),
        terminal("t4", "claude-code", "done"),
        terminal("t6", "zsh"),
        terminal("t7", "claude-code", "idle"),
      ],
      new Set(["t4", "t7"]),
      new Set(["t2"]),
      new Map([
        ["t1", "fix the login page"],
        ["t2", null],
        ["t4", "/annetaan:workflow add a test"],
      ]),
    ),
    [
      {
        terminal: "t1",
        lastUserMessage: "fix the login page",
        tab: "main",
        agent: "claude-code",
        state: "working",
        ours: false,
        launcher: false,
      },
      {
        terminal: "t2",
        lastUserMessage: null,
        tab: "launcher",
        agent: "claude-code",
        state: "idle",
        ours: true,
        launcher: true,
      },
      {
        terminal: "t4",
        lastUserMessage: "/annetaan:workflow add a test",
        tab: "Login fix",
        agent: "claude-code",
        state: "done",
        ours: true,
        launcher: false,
      },
      {
        terminal: "t6",
        lastUserMessage: null,
        tab: "Login fix",
        agent: "zsh",
        state: "none",
        ours: false,
        launcher: false,
      },
      {
        terminal: "t7",
        lastUserMessage: null,
        tab: null,
        agent: "claude-code",
        state: "idle",
        ours: true,
        launcher: false,
      },
    ],
  );
});

const userLine = (fields: Readonly<Record<string, unknown>>, content: string): string =>
  JSON.stringify({ type: "user", message: { role: "user", content }, ...fields });

const serveContent =
  "<command-message>remote-launcher:start</command-message>\n<command-name>/remote-launcher:start</command-name>\n<command-args>serve</command-args>";

const logText = (
  cwd: string,
  options: {
    readonly entrypoint?: string;
    readonly content?: string;
    readonly titles?: readonly string[];
  } = {},
): string =>
  [
    JSON.stringify({ type: "mode", mode: "normal" }),
    "not json",
    userLine({ cwd, entrypoint: options.entrypoint ?? "cli" }, options.content ?? "hello"),
    ...(options.titles ?? []).map((aiTitle) => JSON.stringify({ type: "ai-title", aiTitle })),
    "",
  ].join("\n");

test("log summary: cwd and entrypoint from the head, the last aiTitle, the serve command detected", () => {
  assert.deepEqual(headOf(logText("/w")), { cwd: "/w", entrypoint: "cli", serve: false });
  assert.deepEqual(headOf(logText("/w", { entrypoint: "sdk-cli", content: serveContent })), {
    cwd: "/w",
    entrypoint: "sdk-cli",
    serve: true,
  });
  const cut = logText("/w");
  assert.equal(headOf(cut.slice(0, cut.indexOf('"cwd"'))), null);
  assert.equal(
    headOf(
      [{ type: "user", message: { content: [{ type: "text", text: serveContent }] }, cwd: "/w" }]
        .map((line) => JSON.stringify(line))
        .join("\n")
        .concat("\n"),
    )?.serve,
    true,
  );
  assert.equal(lastTitle(logText("/w", { titles: ["first", "second"] })), "second");
  assert.equal(lastTitle(logText("/w")), null);
});

test("ended sessions: only cwd under the directory, entrypoint cli, not running, not a launcher, cwd existing, newest 10", () => {
  assert.equal(encodeProjectDir("/Users/a/claude-plugins"), "-Users-a-claude-plugins");
  assert.ok(holdsSessionsOf("-Users-a-claude-plugins", "/Users/a/claude-plugins"));
  assert.ok(
    holdsSessionsOf("-Users-a-claude-plugins--claude-worktrees-run-1", "/Users/a/claude-plugins"),
  );
  assert.ok(!holdsSessionsOf("-Users-a-claude-pluginsx", "/Users/a/claude-plugins"));
  const head = (cwd: string, entrypoint = "cli", serve = false): Head => ({
    cwd,
    entrypoint,
    serve,
  });
  const candidate = (
    session: string,
    mtimeMs: number,
    h: Head | null,
    cwdExists = true,
  ): Candidate => ({
    log: { path: `/p/${session}.jsonl`, session, mtimeMs },
    head: h,
    cwdExists,
  });
  const all: readonly Candidate[] = [
    candidate("under", 20, head("/d/.claude/worktrees/run")),
    candidate("sibling", 19, head("/d-private")),
    candidate("sdk", 18, head("/d", "sdk-cli")),
    candidate("running", 17, head("/d")),
    candidate("launcher", 16, head("/d", "cli", true)),
    candidate("gone", 15, head("/d/gone"), false),
    candidate("headless", 14, null),
    ...Array.from({ length: 12 }, (_, i) => candidate(`s${i}`, 13 - i, head("/d"))),
  ];
  const ordered = newestFirst(all.map((c) => c.log).toReversed());
  assert.deepEqual(
    ordered.slice(0, 3).map((log) => log.session),
    ["under", "sibling", "sdk"],
  );
  const picked = pickEnded(all, "/d", new Set(["running"]), 10);
  assert.deepEqual(
    picked.map((ended) => ended.log.session),
    ["under", ...Array.from({ length: 9 }, (_, i) => `s${i}`)],
  );
  assert.equal(picked[0]?.cwd, "/d/.claude/worktrees/run");
});

test("last user message: latest user text or human prompt queued mid-turn, whitespace collapsed, reminders stripped, meta/sidechain/tool_result/synthetic/interrupt/markup-only skipped, slash command formatted, capped at 120 code points with ellipsis, null when none", () => {
  const log = (...lines: readonly unknown[]): string =>
    lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line))).join("\n");
  const user = (content: unknown, fields: Readonly<Record<string, unknown>> = {}): unknown => ({
    type: "user",
    message: { role: "user", content },
    ...fields,
  });
  const assistant = { type: "assistant", message: { content: [{ type: "text", text: "ok" }] } };
  assert.equal(
    lastUserMessage(log(user("first ask"), assistant, user("second\n  ask\tnow  "), assistant)),
    "second ask now",
  );
  assert.equal(
    lastUserMessage(
      log(
        user("the real one"),
        user([
          { type: "text", text: "<system-reminder>\nnote\n</system-reminder>\nwith reminder" },
        ]),
      ),
    ),
    "with reminder",
  );
  const skipped: readonly unknown[] = [
    user("meta", { isMeta: true }),
    user("sidechain", { isSidechain: true }),
    user([{ type: "tool_result", tool_use_id: "x", content: "tool output" }]),
    user("<system-reminder>only a reminder</system-reminder>"),
    user("Another Claude session sent a message: hi"),
    user("<task-notification>done</task-notification>"),
    user("<local-command-stdout>out</local-command-stdout>"),
    user("Caveat: The messages below were generated"),
    user("This session is being continued from a previous conversation"),
    user("[Request interrupted by user]"),
    user("<command-message>x</command-message>\n<bash-stdout>y</bash-stdout>"),
    user("<command-name> </command-name>"),
    user("   "),
    { type: "assistant", message: { content: "user" } },
    'not json with "user"',
  ];
  const queued = (prompt: unknown, origin: unknown, commandMode = "prompt"): unknown => ({
    type: "attachment",
    isSidechain: false,
    attachment: { type: "queued_command", prompt, commandMode, origin },
  });
  assert.equal(
    lastUserMessage(
      log(
        user("first ask"),
        assistant,
        queued("typed while\n it worked", { kind: "human" }),
        assistant,
      ),
    ),
    "typed while it worked",
  );
  assert.equal(
    lastUserMessage(
      log(user("first ask"), queued([{ type: "text", text: "as blocks" }], { kind: "human" })),
    ),
    "as blocks",
  );
  assert.equal(
    lastUserMessage(
      log(
        user("kept"),
        queued(
          "<task-notification>done</task-notification>",
          { kind: "task-notification" },
          "task-notification",
        ),
        queued("a report", { kind: "peer", name: "annetaan:workflow-design" }),
        queued("<task-notification>x</task-notification>", { kind: "human" }),
        { type: "attachment", attachment: { type: "edited_text_file", prompt: "user" } },
      ),
    ),
    "kept",
  );
  assert.equal(lastUserMessage(log(user("kept"), ...skipped)), "kept");
  assert.equal(lastUserMessage(log(...skipped)), null);
  assert.equal(lastUserMessage(""), null);
  assert.equal(
    lastUserMessage(
      log(
        user(
          "<command-message>annetaan:workflow</command-message>\n<command-name>/annetaan:workflow</command-name>\n<command-args>add\n a test</command-args>",
        ),
      ),
    ),
    "/annetaan:workflow add a test",
  );
  assert.equal(
    lastUserMessage(
      log(user("<command-name>/compact</command-name>\n<command-args></command-args>")),
    ),
    "/compact",
  );
  assert.equal(lastUserMessage(log(user("<command-name>/clear</command-name>"))), "/clear");
  assert.equal(lastUserMessage(`${JSON.stringify(user("crlf"))}\r\n`), "crlf");
  const exact = "😀".repeat(120);
  assert.equal(lastUserMessage(log(user(exact))), exact);
  const capped = lastUserMessage(log(user(`${"😀".repeat(119)}ab`)));
  assert.equal(capped, `${"😀".repeat(119)}…`);
  assert.equal(Array.from(capped ?? "").length, 120);
});

test("running agent match: foreground pid preferred over terminal pid, fallback to terminal pid, null when unmatched or missing", () => {
  const agents = parseRunningAgents([
    { sessionId: "a", pid: 10, cwd: "/w", kind: "interactive" },
    { sessionId: "b", pid: 20 },
    { sessionId: "c", pid: Number.POSITIVE_INFINITY, cwd: 3 },
    { id: "bg", pid: 30 },
    "junk",
  ]);
  assert.deepEqual(agents, [
    { sessionId: "a", pid: 10, cwd: "/w" },
    { sessionId: "b", pid: 20, cwd: null },
    { sessionId: "c", pid: null, cwd: null },
  ]);
  assert.deepEqual(parseRunningAgents({ sessionId: "a" }), []);
  const detail = (pid: number | null, foreground: number | null): CoreTerminalDetail => ({
    pid,
    foreground: { pid: foreground },
  });
  assert.equal(matchAgent(detail(20, 10), agents)?.sessionId, "a");
  assert.equal(matchAgent(detail(20, 99), agents)?.sessionId, "b");
  assert.equal(matchAgent(detail(20, null), agents)?.sessionId, "b");
  assert.equal(matchAgent({ pid: 10, foreground: null }, agents)?.sessionId, "a");
  assert.equal(matchAgent({ pid: 20 }, agents)?.sessionId, "b");
  assert.equal(matchAgent(detail(98, 99), agents), null);
  assert.equal(matchAgent({}, agents), null);
  assert.equal(matchAgent(null, agents), null);
});

const tmp = mkdtempSync(join(tmpdir(), "remote-launcher-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
const home = join(tmp, "home");
const projects = join(home, ".claude", "projects");
const workDir = join(tmp, "work");
for (const dir of [bin, fake, projects, workDir]) {
  mkdirSync(dir, { recursive: true });
}
const work = realpathSync(workDir);
const calls = join(fake, "calls.log");

const setHerdr = (state: {
  readonly tabs: Readonly<Record<string, readonly string[]>>;
  readonly core?: readonly CoreTerminal[];
  readonly launchers?: readonly CoreTerminal[];
  readonly sessions?: readonly CoreTerminal[];
  readonly wait?: AgentState | null;
  readonly reads?: readonly string[];
  readonly details?: Readonly<Record<string, CoreTerminalDetail>>;
}): void => {
  const files: Readonly<Record<string, unknown>> = {
    "app-ls.json": {
      spaces: [{ ...space({ elsewhere: ["t8"] }), id: "s2", name: "other" }, space(state.tabs)],
      recent: [],
    },
    "tab-new.json": { space: "s1", tab: "tb9", terminal: "t9" },
    "hc-ls.json": { hidden_finished: 0, terminals: state.core ?? [] },
    "hc-ls-launcher.json": { hidden_finished: 0, terminals: state.launchers ?? [] },
    "hc-ls-session.json": { hidden_finished: 0, terminals: state.sessions ?? [] },
    "hc-wait.json": {
      reason: state.wait === null ? "timeout" : "idle",
      status: state.wait === undefined ? "idle" : state.wait,
      terminal: "t9",
    },
  };
  for (const [name, value] of Object.entries(files)) {
    writeFileSync(join(fake, name), JSON.stringify(value));
  }
  (state.reads ?? []).forEach((text, i) => {
    writeFileSync(
      join(fake, `hc-read-${i + 1}.json`),
      JSON.stringify({ text, complete: true, how: "screen" }),
    );
  });
  writeFileSync(join(fake, "hc-read-count"), "0");
  for (const name of readdirSync(fake).filter((found) => found.startsWith("hc-get-"))) {
    rmSync(join(fake, name));
  }
  for (const [address, detail] of Object.entries(state.details ?? {})) {
    writeFileSync(join(fake, `hc-get-${address}.json`), JSON.stringify(detail));
  }
};

const fakeBin = (name: string, body: readonly string[]): void => {
  writeFileSync(
    join(bin, name),
    [
      "#!/usr/bin/env bash",
      `FAKE='${fake}'`,
      `{ echo "---"; echo ${name}; printf '%s\\n' "$@"; } >>"$FAKE/calls.log"`,
      ...body,
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, name), 0o755);
};

fakeBin("herdr-app", [
  'case "$1 $2" in',
  '  "ls ") cat "$FAKE/app-ls.json" ;;',
  '  "do tab.new")',
  '    if [ -f "$FAKE/tab-new-error.json" ]; then cat "$FAKE/tab-new-error.json"; exit 1; fi',
  '    cat "$FAKE/tab-new.json" ;;',
  '  *) echo \'{"error":"unexpected call"}\'; exit 1 ;;',
  "esac",
]);
fakeBin("hc", [
  'case "$1" in',
  "  ls)",
  '    case " $* " in',
  '      *" remote-launcher.role=launcher "*) cat "$FAKE/hc-ls-launcher.json" ;;',
  '      *" remote-launcher.role=session "*) cat "$FAKE/hc-ls-session.json" ;;',
  '      *) cat "$FAKE/hc-ls.json" ;;',
  "    esac ;;",
  "  label|kill) echo '{}' ;;",
  "  get)",
  '    if [ ! -f "$FAKE/hc-get-$2.json" ]; then echo \'{"error":{"kind":"not_found","message":"no terminal"}}\' >&2; exit 3; fi',
  '    cat "$FAKE/hc-get-$2.json" ;;',
  "  read)",
  '    n=$(( $(cat "$FAKE/hc-read-count") + 1 )); echo "$n" >"$FAKE/hc-read-count"',
  '    cat "$FAKE/hc-read-$n.json" ;;',
  '  keys) echo \'{"status":"idle","turn":2}\' ;;',
  "  wait)",
  '    case " $* " in',
  '      *" --output "*) echo \'{"reason":"timeout","status":"idle","terminal":"t4"}\'; exit 0 ;;',
  "    esac",
  '    if [ -f "$FAKE/hc-wait-error.json" ]; then cat "$FAKE/hc-wait-error.json" >&2; exit 3; fi',
  '    cat "$FAKE/hc-wait.json" ;;',
  '  *) echo \'{"error":{"kind":"usage","message":"unexpected call"}}\' >&2; exit 2 ;;',
  "esac",
]);
fakeBin("claude", ['[ "$*" = "agents --json" ] || exit 1', 'cat "$FAKE/claude-agents.json"']);

type Vars = Readonly<Record<string, string>>;

const env = (self: string | null, vars: Vars = {}): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !key.startsWith("HC_") && key !== "CLAUDE_CONFIG_DIR",
    ),
  ),
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  HOME: home,
  GIT_CEILING_DIRECTORIES: realpathSync(tmp),
  ...(self === null ? {} : { HC_TERMINAL_ID: self }),
  ...vars,
});

const launcher = (
  args: readonly string[],
  self: string | null = "t1",
  vars: Vars = {},
): {
  readonly out: Readonly<Record<string, unknown>>;
  readonly calls: readonly (readonly string[])[];
} => {
  rmSync(calls, { force: true });
  const result = spawnSync(script, args, { cwd: work, env: env(self, vars), encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  let recorded = "";
  try {
    recorded = readFileSync(calls, "utf8");
  } catch {
    recorded = "";
  }
  return {
    out: JSON.parse(result.stdout) as Readonly<Record<string, unknown>>,
    calls: recorded
      .split("---\n")
      .filter((chunk) => chunk !== "")
      .map((chunk) => chunk.split("\n").slice(0, -1)),
  };
};

const made = (ran: { readonly calls: readonly (readonly string[])[] }): readonly string[] =>
  ran.calls
    .filter((call) => call[1] === "do" || ["label", "wait", "kill"].includes(call[1] ?? ""))
    .map((call) => `${call[0]} ${call[1]}`);

const tabNew = (ran: { readonly calls: readonly (readonly string[])[] }): unknown =>
  JSON.parse(ran.calls.find((call) => call[2] === "tab.new")?.[3] ?? "null");

test("launcher.sh outside Herdr.app prints not-in-herdr and runs neither herdr-app nor hc", () => {
  setHerdr({ tabs: { main: ["t1"] } });
  for (const args of [
    ["start"],
    ["list"],
    ["new", "--topic", "x"],
    ["new", "--topic", "x", "--prompt", "y"],
    ["continue", "--session", "abc", "--topic", "x"],
    ["close", "--terminal", "t2"],
    ["remote", "--terminal", "t2", "--topic", "x"],
  ]) {
    for (const self of [null, ""]) {
      const ran = launcher(args, self);
      assert.equal(ran.out["status"], "stop");
      assert.equal(ran.out["reason"], "not-in-herdr");
      assert.deepEqual(ran.calls, []);
    }
    const nowhere = launcher(args, "t77");
    assert.equal(nowhere.out["reason"], "not-in-herdr");
    assert.deepEqual(nowhere.calls, [["herdr-app", "ls"]]);
  }
});

test("launcher.sh start with no launcher opens a launcher tab, marks it and waits for it", () => {
  setHerdr({ tabs: { main: ["t1"] }, core: [terminal("t1", "claude-code", "working")] });
  const ran = launcher(["start"]);
  assert.deepEqual(ran.out, {
    status: "started",
    terminal: "t9",
    tab: "launcher",
    session: "proj: launcher",
  });
  assert.deepEqual(tabNew(ran), {
    space: "s1",
    name: "launcher",
    folder: work,
    argv: launcherArgv("proj", plugin, join(skill, "scripts/launcher.sh")),
    focus: false,
  });
  assert.deepEqual(ran.calls.slice(-2), [
    ["hc", "label", "t9", "remote-launcher.role=launcher", "--json"],
    ["hc", "wait", "t9", "--timeout", "60", "--json"],
  ]);
  assert.deepEqual(made(ran), ["herdr-app do", "hc label", "hc wait"]);
});

test("launcher.sh start with a running launcher changes nothing and prints running", () => {
  setHerdr({
    tabs: { main: ["t1"], launcher: ["t2"] },
    launchers: [terminal("t2", "claude-code", "idle")],
  });
  const ran = launcher(["start"]);
  assert.deepEqual(ran.out, { status: "running", terminal: "t2", session: "proj: launcher" });
  assert.deepEqual(made(ran), []);
  assert.deepEqual(ran.calls.at(-1), [
    "hc",
    "ls",
    "--label",
    "herdr.space=s1",
    "--label",
    "remote-launcher.role=launcher",
    "--json",
  ]);
});

test("launcher.sh start with a dead launcher kills it and opens a new tab: restarted", () => {
  setHerdr({ tabs: { main: ["t1"], launcher: ["t2"] }, launchers: [terminal("t2", "zsh")] });
  const ran = launcher(["start"]);
  assert.deepEqual(ran.out, {
    status: "restarted",
    terminal: "t9",
    tab: "launcher",
    session: "proj: launcher",
  });
  assert.deepEqual(
    ran.calls.find((call) => call[1] === "kill"),
    ["hc", "kill", "t2", "--json"],
  );
  assert.deepEqual(made(ran), ["hc kill", "herdr-app do", "hc label", "hc wait"]);
});

test("launcher.sh list reads the logs under ~/.claude/projects", () => {
  setHerdr({
    tabs: { main: ["t1"], launcher: ["t2"], shell: ["t3"], "Login fix": ["t4"] },
    core: [
      terminal("t1", "claude-code", "working"),
      terminal("t2", "claude-code", "idle"),
      terminal("t3", "zsh"),
      terminal("t4", "claude-code", "idle"),
    ],
    launchers: [terminal("t2", "claude-code", "idle")],
    sessions: [terminal("t4", "claude-code", "idle")],
    details: {
      t1: { pid: 900, foreground: { pid: 101 } },
      t2: { pid: 902, foreground: { pid: 903 } },
      t3: { pid: 904, foreground: null },
      t4: { pid: 202, foreground: null },
    },
  });
  const own = join(projects, encodeProjectDir(work));
  const other = join(projects, `${encodeProjectDir(work)}x`);
  mkdirSync(own, { recursive: true });
  mkdirSync(other, { recursive: true });
  const logs: readonly (readonly [string, string, string, number])[] = [
    [
      own,
      "ended-new",
      logText(work, { titles: ["old title", "Login fix"], content: "fix the\n  login page" }),
      300,
    ],
    [own, "running", logText(work, { content: "add a test" }), 400],
    [own, "sdk", logText(work, { entrypoint: "sdk-cli" }), 350],
    [own, "serve", logText(work, { content: serveContent }), 360],
    [own, "gone", logText(join(work, "gone")), 370],
    [own, "ended-old", logText(work, { content: "[Request interrupted by user]" }), 100],
    [other, "elsewhere", logText(`${work}x`, { content: "work elsewhere" }), 500],
  ];
  for (const [dir, session, text, seconds] of logs) {
    const path = join(dir, `${session}.jsonl`);
    writeFileSync(path, text);
    utimesSync(path, seconds, seconds);
  }
  writeFileSync(
    join(fake, "claude-agents.json"),
    JSON.stringify([
      { sessionId: "elsewhere", pid: 101, cwd: `${work}x`, kind: "interactive" },
      { sessionId: "running", pid: 202, kind: "interactive" },
      { id: "bg" },
    ]),
  );
  const ran = launcher(["list"]);
  assert.equal(ran.out["status"], "listed");
  assert.equal(ran.out["space"], "proj");
  assert.equal(ran.out["dir"], work);
  assert.deepEqual(ran.out["ended"], [
    {
      session: "ended-new",
      title: "Login fix",
      lastUserMessage: "fix the login page",
      cwd: work,
      at: new Date(300_000).toISOString(),
    },
    {
      session: "ended-old",
      title: null,
      lastUserMessage: null,
      cwd: work,
      at: new Date(100_000).toISOString(),
    },
  ]);
  assert.deepEqual(
    (ran.out["terminals"] as readonly Readonly<Record<string, unknown>>[]).map((entry) => [
      entry["terminal"],
      entry["tab"],
      entry["agent"],
      entry["state"],
      entry["launcher"],
      entry["ours"],
      entry["lastUserMessage"],
    ]),
    [
      ["t1", "main", "claude-code", "working", false, false, "work elsewhere"],
      ["t2", "launcher", "claude-code", "idle", true, true, null],
      ["t3", "shell", "zsh", "none", false, false, null],
      ["t4", "Login fix", "claude-code", "idle", false, true, "add a test"],
    ],
  );
  assert.deepEqual(
    ran.calls.filter((call) => call[1] === "get").map((call) => call.slice(0, 4)),
    [
      ["hc", "get", "t1", "--json"],
      ["hc", "get", "t2", "--json"],
      ["hc", "get", "t4", "--json"],
    ],
  );
  assert.equal(ran.calls.filter((call) => call[0] === "claude").length, 1);
  assert.deepEqual(made(ran), []);
});

test("launcher.sh continue resumes an ended session in its cwd, and refuses a running one", () => {
  setHerdr({ tabs: { main: ["t1"] } });
  const own = join(projects, encodeProjectDir(work));
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, "to-resume.jsonl"), logText(work, { content: "resume me" }));
  writeFileSync(join(own, "still-running.jsonl"), logText(work, { content: "busy" }));
  writeFileSync(
    join(fake, "claude-agents.json"),
    JSON.stringify([{ sessionId: "still-running", pid: 303, cwd: work }]),
  );
  const ran = launcher(["continue", "--session", "to-resume", "--topic", "Resume"]);
  assert.deepEqual(ran.out, {
    status: "started",
    terminal: "t9",
    tab: "Resume",
    session: "proj: Resume",
    cwd: work,
    resumed: "to-resume",
  });
  assert.deepEqual(tabNew(ran), {
    space: "s1",
    name: "Resume",
    folder: work,
    argv: continueArgv("proj", "Resume", "to-resume"),
    focus: false,
  });
  assert.deepEqual(
    ran.calls.filter((call) => call[1] === "get"),
    [],
  );
  const refused = launcher(["continue", "--session", "still-running", "--topic", "Busy"]);
  assert.equal(refused.out["reason"], "not-ended");
  assert.deepEqual(made(refused), []);
});

test("launcher.sh list and continue read the logs under CLAUDE_CONFIG_DIR when it is set", () => {
  setHerdr({ tabs: { main: ["t1"] } });
  writeFileSync(join(fake, "claude-agents.json"), "[]");
  const otherHome = join(tmp, "other-home");
  const config = join(tmp, "config");
  for (const [base, session] of [
    [join(otherHome, ".claude"), "under-home"],
    [config, "under-config"],
  ] as const) {
    const dir = join(base, "projects", encodeProjectDir(work));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${session}.jsonl`), logText(work, { content: session }));
  }
  const ended = (vars: Vars): readonly string[] =>
    (
      launcher(["list"], "t1", { HOME: otherHome, ...vars }).out["ended"] as readonly {
        readonly session: string;
      }[]
    ).map((entry) => entry.session);
  assert.deepEqual(ended({ CLAUDE_CONFIG_DIR: config }), ["under-config"]);
  assert.deepEqual(ended({ CLAUDE_CONFIG_DIR: "" }), ["under-home"]);
  assert.deepEqual(ended({}), ["under-home"]);

  const resume = (session: string, vars: Vars): Readonly<Record<string, unknown>> =>
    launcher(["continue", "--session", session, "--topic", "Resume"], "t1", {
      HOME: otherHome,
      ...vars,
    }).out;
  assert.equal(resume("under-config", { CLAUDE_CONFIG_DIR: config })["status"], "started");
  assert.equal(resume("under-home", { CLAUDE_CONFIG_DIR: config })["reason"], "not-ended");
  assert.equal(resume("under-home", { CLAUDE_CONFIG_DIR: "" })["status"], "started");
  assert.equal(resume("under-home", {})["status"], "started");
});

test("launcher.sh new stops with not-ready when the session waits at a dialog, and passes Herdr.app errors on", () => {
  setHerdr({ tabs: { main: ["t1"] }, wait: "blocked" });
  const ran = launcher(["new", "--topic", "Login fix", "--worktree"]);
  assert.deepEqual(ran.out, {
    status: "stop",
    reason: "not-ready",
    message: "the session reports blocked after the wait",
    terminal: "t9",
    tab: "Login fix",
    session: "proj: Login fix",
    state: "blocked",
  });
  assert.deepEqual(tabNew(ran), {
    space: "s1",
    name: "Login fix",
    folder: work,
    argv: newArgv("proj", "Login fix", true, null),
    focus: false,
  });
  assert.ok(
    ran.calls.some((call) => call.join(" ") === "hc label t9 remote-launcher.role=session --json"),
  );

  setHerdr({ tabs: { main: ["t1"] }, wait: null });
  assert.equal(launcher(["new", "--topic", "Login fix"]).out["state"], "none");

  setHerdr({ tabs: { main: ["t1"] } });
  const plain = launcher(["new", "--topic", "Login fix"]);
  assert.deepEqual(plain.out, {
    status: "started",
    terminal: "t9",
    tab: "Login fix",
    session: "proj: Login fix",
    cwd: work,
    worktree: false,
  });
  assert.deepEqual(
    (tabNew(plain) as { readonly argv: unknown }).argv,
    newArgv("proj", "Login fix", false, null),
  );

  const appError = join(fake, "tab-new-error.json");
  writeFileSync(appError, JSON.stringify({ error: "no space s1" }));
  const refused = launcher(["new", "--topic", "Login fix"]);
  assert.deepEqual(refused.out, { status: "stop", reason: "herdr", message: "no space s1" });
  assert.deepEqual(made(refused), ["herdr-app do"]);
  rmSync(appError);

  const coreError = join(fake, "hc-wait-error.json");
  writeFileSync(
    coreError,
    JSON.stringify({ error: { kind: "not_found", message: 'no terminal "t9"', hint: "" } }),
  );
  assert.deepEqual(launcher(["new", "--topic", "Login fix"]).out, {
    status: "stop",
    reason: "herdr",
    message: 'no terminal "t9"',
    code: "not_found",
    terminal: "t9",
    tab: "Login fix",
    session: "proj: Login fix",
  });
  rmSync(coreError);
});

test("launcher.sh new passes the request to tab.new unchanged, with -- before it", () => {
  for (const request of [
    '-Fix the "login" bug; it\'s in `src/a.ts` | see $HOME\nthen run /annetaan:workflow && done',
    "/annetaan:workflow 342",
  ]) {
    setHerdr({ tabs: { main: ["t1"] } });
    const ran = launcher(["new", "--topic", "Login fix", "--prompt", request]);
    assert.equal(ran.out["status"], "started");
    assert.deepEqual(tabNew(ran), {
      space: "s1",
      name: "Login fix",
      folder: work,
      argv: newArgv("proj", "Login fix", false, request),
      focus: false,
    });
    assert.deepEqual((tabNew(ran) as { readonly argv: readonly string[] }).argv.slice(-2), [
      "--",
      request,
    ]);
  }
});

test("launcher.sh new refuses a blank --prompt and runs nothing", () => {
  setHerdr({ tabs: { main: ["t1"] } });
  rmSync(calls, { force: true });
  const result = spawnSync(script, ["new", "--topic", "x", "--prompt", "  \n"], {
    cwd: work,
    env: env("t1"),
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /launcher: --prompt must hold text/u);
  assert.equal(existsSync(calls), false);
});

test("launcher.sh close kills only the terminal, and refuses the launcher, a terminal not ours and a busy one", () => {
  setHerdr({
    tabs: { main: ["t1"], launcher: ["t2"], "Login fix": ["t4"], busy: ["t5"], mine: ["t6"] },
    core: [
      terminal("t1", "claude-code", "working"),
      terminal("t2", "claude-code", "idle"),
      terminal("t4", "claude-code", "idle"),
      terminal("t5", "claude-code", "working"),
      terminal("t6", "claude-code", "idle"),
    ],
    launchers: [terminal("t2", "claude-code", "idle")],
    sessions: [terminal("t4", "claude-code", "idle"), terminal("t5", "claude-code", "working")],
  });
  const closed = launcher(["close", "--terminal", "t4"]);
  assert.deepEqual(closed.out, { status: "closed", terminal: "t4", tab: "Login fix" });
  assert.deepEqual(made(closed), ["hc kill"]);
  assert.deepEqual(closed.calls.at(-1), ["hc", "kill", "t4", "--json"]);
  for (const [address, reason, state] of [
    ["t2", "is-launcher", undefined],
    ["t6", "not-ours", undefined],
    ["t5", "not-idle", "working"],
    ["t9", "no-terminal", undefined],
  ] as const) {
    const ran = launcher(["close", "--terminal", address]);
    assert.equal(ran.out["status"], "stop", address);
    assert.equal(ran.out["reason"], reason, address);
    assert.equal(ran.out["terminal"], address);
    assert.equal(ran.out["state"], state, address);
    assert.deepEqual(made(ran), [], address);
  }
});

const typing = (ran: { readonly calls: readonly (readonly string[])[] }): readonly string[] =>
  ran.calls
    .filter((call) => call[0] === "hc" && call[1] !== "ls")
    .map((call) => (call[1] === "keys" && call.length > 5 ? "hc keys <name>" : call.join(" ")));

const remoteSpace = {
  tabs: { main: ["t1"], launcher: ["t2"], shell: ["t3"], "Login fix": ["t4"], busy: ["t5"] },
  core: [
    terminal("t1", "claude-code", "working"),
    terminal("t2", "claude-code", "idle"),
    terminal("t3", "zsh"),
    terminal("t4", "claude-code", "idle"),
    terminal("t5", "claude-code", "working"),
  ],
  launchers: [terminal("t2", "claude-code", "idle")],
} as const;

const enabledScreen = idleWith(
  echoed("proj-Login fix", [
    `  /remote-control is active · Continue here, on your phone, or at ${URL}`,
  ]),
);

const remote = (topic = "Login fix", address = "t4") =>
  launcher(["remote", "--terminal", address, "--topic", topic]);

test("launcher.sh remote with an empty prompt types /remote-control <space>-<topic> with hc keys, presses enter and prints enabled", () => {
  setHerdr({ ...remoteSpace, reads: [box("❯ "), enabledScreen] });
  const ran = remote();
  assert.deepEqual(ran.out, {
    status: "enabled",
    terminal: "t4",
    tab: "Login fix",
    session: "proj-Login fix",
    url: URL,
  });
  assert.deepEqual(typing(ran), [
    "hc read t4 --json",
    "hc keys <name>",
    "hc keys t4 enter --json",
    "hc read t4 --json",
  ]);
  assert.equal(
    ran.calls.find((call) => call[1] === "keys")?.join(" "),
    "hc keys t4 / r e m o t e - c o n t r o l space p r o j - shift+l o g i n space f i x --json",
  );
  assert.deepEqual(made(ran), []);
});

test("launcher.sh remote when Remote Control is already on presses esc and prints active", () => {
  setHerdr({ ...remoteSpace, reads: [box("❯ "), ["", ...dialog].join("\n")] });
  const ran = remote();
  assert.deepEqual(ran.out, { status: "active", terminal: "t4", tab: "Login fix", url: URL });
  assert.deepEqual(typing(ran), [
    "hc read t4 --json",
    "hc keys <name>",
    "hc keys t4 enter --json",
    "hc read t4 --json",
    "hc keys t4 esc --json",
  ]);
});

test("launcher.sh remote waits when the first read after enter still shows only the earlier echo, then finds the dialog, presses esc and prints active", () => {
  setHerdr({
    ...remoteSpace,
    reads: [enabledScreen, enabledScreen, ["", ...dialog].join("\n")],
  });
  const ran = remote();
  assert.deepEqual(ran.out, { status: "active", terminal: "t4", tab: "Login fix", url: URL });
  assert.deepEqual(typing(ran), [
    "hc read t4 --json",
    "hc keys <name>",
    "hc keys t4 enter --json",
    "hc read t4 --json",
    "hc wait t4 --output code/session_ --timeout 60 --json",
    "hc read t4 --json",
    "hc keys t4 esc --json",
  ]);
});

test("launcher.sh remote waits for the url once when the first read shows nothing, then stops not-active", () => {
  const waited = [
    "hc read t4 --json",
    "hc keys <name>",
    "hc keys t4 enter --json",
    "hc read t4 --json",
    "hc wait t4 --output code/session_ --timeout 60 --json",
    "hc read t4 --json",
  ];
  setHerdr({ ...remoteSpace, reads: [box("❯ "), box("❯ "), box("❯ ")] });
  const silent = remote();
  assert.deepEqual(silent.out, {
    status: "stop",
    reason: "not-active",
    message: "the session showed no Remote Control line after the wait",
    terminal: "t4",
    tab: "Login fix",
  });
  assert.deepEqual(typing(silent), waited);

  setHerdr({ ...remoteSpace, reads: [box("❯ "), box("❯ "), enabledScreen] });
  const late = remote();
  assert.equal(late.out["status"], "enabled");
  assert.deepEqual(typing(late), waited);

  setHerdr({
    ...remoteSpace,
    reads: [box("❯ "), idleWith(echoed("proj-Login fix", ["  Remote Control is not enabled"]))],
  });
  assert.deepEqual(remote().out, {
    status: "stop",
    reason: "not-active",
    message: "Remote Control is not enabled",
    terminal: "t4",
    tab: "Login fix",
  });
});

test("launcher.sh remote refuses a topic it cannot type, a draft, a missing prompt box, a terminal not running Claude Code, a busy one and an unknown one, and types nothing", () => {
  setHerdr({ ...remoteSpace, reads: [box("❯ ")] });
  const untypable = remote("ログイン");
  assert.deepEqual(untypable.out, {
    status: "stop",
    reason: "not-typable",
    message: "the topic holds ログイン, which hc keys cannot type",
    in: "topic",
    characters: "ログイン",
  });
  assert.deepEqual(untypable.calls, [["herdr-app", "ls"]]);

  setHerdr({ ...remoteSpace, reads: [box("❯ hi")] });
  const draft = remote();
  assert.deepEqual(draft.out, {
    status: "stop",
    reason: "draft",
    message: "the prompt line of the session holds text",
    terminal: "t4",
    tab: "Login fix",
    prompt: "hi",
  });
  assert.deepEqual(typing(draft), ["hc read t4 --json"]);

  setHerdr({ ...remoteSpace, reads: [["", ...dialog].join("\n")] });
  const hidden = remote();
  assert.equal(hidden.out["reason"], "no-prompt");
  assert.equal(hidden.out["tab"], "Login fix");
  assert.deepEqual(typing(hidden), ["hc read t4 --json"]);

  for (const [address, reason, field, value] of [
    ["t3", "not-claude", "agent", "zsh"],
    ["t5", "not-idle", "state", "working"],
    ["t9", "no-terminal", "terminal", "t9"],
  ] as const) {
    setHerdr(remoteSpace);
    const ran = remote("Login fix", address);
    assert.equal(ran.out["status"], "stop", address);
    assert.equal(ran.out["reason"], reason, address);
    assert.equal(ran.out[field], value, address);
    assert.deepEqual(typing(ran), [], address);
  }
});
