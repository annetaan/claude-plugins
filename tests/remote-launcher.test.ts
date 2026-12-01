import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
  spaceOf,
  terminalEntries,
  type AgentState,
  type AppSpace,
  type CoreTerminal,
} from "../plugins/annetaan/skills/remote-launcher/scripts/pure/herdr.ts";
import {
  encodeProjectDir,
  headOf,
  holdsSessionsOf,
  lastTitle,
  newestFirst,
  pickEnded,
  type Candidate,
  type Head,
} from "../plugins/annetaan/skills/remote-launcher/scripts/pure/sessions.ts";

const root = join(import.meta.dirname, "..");
const skill = join(root, "plugins/annetaan/skills/remote-launcher");
const script = join(skill, "scripts/launcher.sh");
const plugin = join(root, "plugins/annetaan");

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
    "/annetaan:remote-launcher serve",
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

test("ready: idle, done and working are ready; blocked, error and no status are not", () => {
  for (const status of ["idle", "done", "working"] as const) {
    assert.equal(ready(status), true, status);
  }
  for (const status of ["blocked", "error", null, undefined] as const) {
    assert.equal(ready(status), false, String(status));
  }
});

test("terminal entries: tab name from the app, state from the core, ours and launcher from the marks", () => {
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
    ),
    [
      {
        terminal: "t1",
        tab: "main",
        agent: "claude-code",
        state: "working",
        ours: false,
        launcher: false,
      },
      {
        terminal: "t2",
        tab: "launcher",
        agent: "claude-code",
        state: "idle",
        ours: true,
        launcher: true,
      },
      {
        terminal: "t4",
        tab: "Login fix",
        agent: "claude-code",
        state: "done",
        ours: true,
        launcher: false,
      },
      {
        terminal: "t6",
        tab: "Login fix",
        agent: "zsh",
        state: "none",
        ours: false,
        launcher: false,
      },
      {
        terminal: "t7",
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
  "<command-message>annetaan:remote-launcher</command-message>\n<command-name>/annetaan:remote-launcher</command-name>\n<command-args>serve</command-args>";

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

const tmp = mkdtempSync(join(tmpdir(), "remote-launcher-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
const projects = join(tmp, "projects");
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
  '      *" annetaan.remote-launcher=launcher "*) cat "$FAKE/hc-ls-launcher.json" ;;',
  '      *" annetaan.remote-launcher=session "*) cat "$FAKE/hc-ls-session.json" ;;',
  '      *) cat "$FAKE/hc-ls.json" ;;',
  "    esac ;;",
  "  label|kill) echo '{}' ;;",
  "  wait)",
  '    if [ -f "$FAKE/hc-wait-error.json" ]; then cat "$FAKE/hc-wait-error.json" >&2; exit 3; fi',
  '    cat "$FAKE/hc-wait.json" ;;',
  '  *) echo \'{"error":{"kind":"usage","message":"unexpected call"}}\' >&2; exit 2 ;;',
  "esac",
]);
fakeBin("claude", ['[ "$*" = "agents --json" ] || exit 1', 'cat "$FAKE/claude-agents.json"']);

const env = (self: string | null): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("HC_"))),
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  REMOTE_LAUNCHER_PROJECTS: projects,
  GIT_CEILING_DIRECTORIES: realpathSync(tmp),
  ...(self === null ? {} : { HC_TERMINAL_ID: self }),
});

const launcher = (
  args: readonly string[],
  self: string | null = "t1",
): {
  readonly out: Readonly<Record<string, unknown>>;
  readonly calls: readonly (readonly string[])[];
} => {
  rmSync(calls, { force: true });
  const result = spawnSync(script, args, { cwd: work, env: env(self), encoding: "utf8" });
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
    ["hc", "label", "t9", "annetaan.remote-launcher=launcher", "--json"],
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
    "annetaan.remote-launcher=launcher",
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

test("launcher.sh list reads the logs under REMOTE_LAUNCHER_PROJECTS", () => {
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
  });
  const own = join(projects, encodeProjectDir(work));
  const other = join(projects, `${encodeProjectDir(work)}x`);
  mkdirSync(own, { recursive: true });
  mkdirSync(other, { recursive: true });
  const logs: readonly (readonly [string, string, string, number])[] = [
    [own, "ended-new", logText(work, { titles: ["old title", "Login fix"] }), 300],
    [own, "running", logText(work), 400],
    [own, "sdk", logText(work, { entrypoint: "sdk-cli" }), 350],
    [own, "serve", logText(work, { content: serveContent }), 360],
    [own, "gone", logText(join(work, "gone")), 370],
    [own, "ended-old", logText(work), 100],
    [other, "elsewhere", logText(`${work}x`), 500],
  ];
  for (const [dir, session, text, seconds] of logs) {
    const path = join(dir, `${session}.jsonl`);
    writeFileSync(path, text);
    utimesSync(path, seconds, seconds);
  }
  writeFileSync(
    join(fake, "claude-agents.json"),
    JSON.stringify([{ sessionId: "running", cwd: work, kind: "interactive" }, { id: "bg" }]),
  );
  const ran = launcher(["list"]);
  assert.equal(ran.out["status"], "listed");
  assert.equal(ran.out["space"], "proj");
  assert.equal(ran.out["dir"], work);
  assert.deepEqual(ran.out["ended"], [
    { session: "ended-new", title: "Login fix", cwd: work, at: new Date(300_000).toISOString() },
    { session: "ended-old", title: null, cwd: work, at: new Date(100_000).toISOString() },
  ]);
  assert.deepEqual(
    (ran.out["terminals"] as readonly Readonly<Record<string, unknown>>[]).map((entry) => [
      entry["terminal"],
      entry["tab"],
      entry["agent"],
      entry["state"],
      entry["launcher"],
      entry["ours"],
    ]),
    [
      ["t1", "main", "claude-code", "working", false, false],
      ["t2", "launcher", "claude-code", "idle", true, true],
      ["t3", "shell", "zsh", "none", false, false],
      ["t4", "Login fix", "claude-code", "idle", false, true],
    ],
  );
  assert.deepEqual(made(ran), []);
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
    ran.calls.some(
      (call) => call.join(" ") === "hc label t9 annetaan.remote-launcher=session --json",
    ),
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
