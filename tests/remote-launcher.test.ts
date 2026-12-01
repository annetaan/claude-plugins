import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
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
  continueArgs,
  launcherArgs,
  launcherName,
  launcherState,
  newArgs,
  paneEntries,
  sessionName,
  type AgentInfo,
  type AgentStatus,
  type PaneInfo,
  type TabInfo,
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

const NAME = /^[a-z][a-z0-9_-]{0,31}$/u;

const tab = (tab_id: string, label: string, pane_count = 1): TabInfo => ({
  tab_id,
  workspace_id: "w1",
  label,
  pane_count,
});

const pane = (
  pane_id: string,
  tab_id: string,
  agent: string | null = null,
  agent_status: AgentStatus = "unknown",
): PaneInfo => ({
  pane_id,
  tab_id,
  workspace_id: "w1",
  ...(agent === null ? {} : { agent }),
  agent_status,
});

const agent = (
  pane_id: string,
  name: string | null,
  agent_status: AgentStatus = "idle",
  workspace_id = "w1",
): AgentInfo => ({
  pane_id,
  ...(name === null ? {} : { name }),
  agent: "claude",
  agent_status,
  workspace_id,
});

test("agent names: a topic becomes rl-<slug>, a Japanese topic rl-session, a live name gets -2, every name matches herdr's pattern", () => {
  assert.equal(sessionName("Fix the Login Bug!", []), "rl-fix-the-login-bug");
  assert.equal(sessionName("ログイン修正", []), "rl-session");
  assert.equal(sessionName("API 設計 v2", []), "rl-api-v2");
  assert.equal(sessionName("fix", [agent("w1:p1", "rl-fix")]), "rl-fix-2");
  assert.equal(
    sessionName("fix", [agent("w1:p1", "rl-fix"), agent("w1:p2", "rl-fix-2")]),
    "rl-fix-3",
  );
  assert.equal(launcherName([]), "rl-launcher");
  assert.equal(launcherName([agent("w2:p1", "rl-launcher", "idle", "w2")]), "rl-launcher-2");
  const long = "a very long topic that keeps going well past the limit";
  const first = sessionName(long, []);
  const second = sessionName(long, [agent("w1:p1", first)]);
  for (const name of [
    first,
    second,
    sessionName("---", []),
    sessionName("x".repeat(40), [agent("w1:p1", `rl-${"x".repeat(29)}`)]),
  ]) {
    assert.match(name, NAME, name);
  }
  assert.ok(second.endsWith("-2"), second);
  assert.notEqual(first, second);
});

test("launcher state: running when the launcher tab's pane holds claude, dead when it holds no agent, none without the tab", () => {
  const tabs = [tab("w1:t1", "main"), tab("w1:t2", "launcher")];
  assert.deepEqual(
    launcherState("w1", tabs, [pane("w1:p1", "w1:t1", "claude"), pane("w1:p2", "w1:t2", "claude")]),
    { kind: "running", tab: "w1:t2", pane: "w1:p2" },
  );
  assert.deepEqual(launcherState("w1", tabs, [pane("w1:p2", "w1:t2")]), {
    kind: "dead",
    tab: "w1:t2",
    pane: "w1:p2",
  });
  assert.deepEqual(
    launcherState("w1", [tab("w1:t1", "main")], [pane("w1:p1", "w1:t1", "claude")]),
    { kind: "none" },
  );
  assert.deepEqual(launcherState("w2", tabs, [pane("w1:p2", "w1:t2", "claude")]), {
    kind: "none",
  });
});

const tail = (argv: readonly string[]): readonly string[] => argv.slice(argv.indexOf("--") + 1);

test("launcher argv: restricted, plugin dir, Bash only, dontAsk, the script rule, and -- before the serve prompt", () => {
  const argv = launcherArgs("rl-launcher", "w1:p3", "proj", "/plug", "/plug/s/launcher.sh");
  assert.deepEqual(argv.slice(0, 8), [
    "agent",
    "start",
    "rl-launcher",
    "--kind",
    "claude",
    "--pane",
    "w1:p3",
    "--",
  ]);
  assert.deepEqual(tail(argv), [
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

test("session argv: new adds --worktree only when asked, continue resumes the id, both name <label>: <topic>", () => {
  assert.deepEqual(tail(newArgs("rl-x", "w1:p4", "proj", "ログイン", false)), [
    "--remote-control",
    "proj: ログイン",
  ]);
  assert.deepEqual(tail(newArgs("rl-x", "w1:p4", "proj", "ログイン", true)), [
    "--worktree",
    "--remote-control",
    "proj: ログイン",
  ]);
  const resumed = continueArgs("rl-y", "w1:p5", "proj", "old work", "abc-123");
  assert.deepEqual(resumed.slice(0, 7), [
    "agent",
    "start",
    "rl-y",
    "--kind",
    "claude",
    "--pane",
    "w1:p5",
  ]);
  assert.deepEqual(tail(resumed), ["--resume", "abc-123", "--remote-control", "proj: old work"]);
});

test("close verdict: ok only for our idle or done agent alone in a tab that is not the launcher, each other case its code", () => {
  const tabs = [
    tab("w1:t1", "launcher"),
    tab("w1:t2", "a"),
    tab("w1:t3", "b", 2),
    tab("w1:t4", "c"),
  ];
  const panes = [
    pane("w1:p1", "w1:t1", "claude", "idle"),
    pane("w1:p2", "w1:t2", "claude", "idle"),
    pane("w1:p3", "w1:t3", "claude", "idle"),
    pane("w1:p4", "w1:t3"),
    pane("w1:p5", "w1:t4", "claude", "done"),
  ];
  const agents = (status: AgentStatus, name = "rl-a"): readonly AgentInfo[] => [
    agent("w1:p1", "rl-launcher"),
    agent("w1:p2", name, status),
    agent("w1:p3", "rl-b"),
    agent("w1:p5", "rl-c", "done"),
  ];
  assert.deepEqual(closeVerdict("w1:p2", tabs, panes, agents("idle")), { ok: true, tab: "w1:t2" });
  assert.deepEqual(closeVerdict("w1:p5", tabs, panes, agents("idle")), { ok: true, tab: "w1:t4" });
  assert.deepEqual(closeVerdict("w9:p1", tabs, panes, agents("idle")), {
    ok: false,
    reason: "no-pane",
    extra: { pane: "w9:p1" },
  });
  assert.deepEqual(closeVerdict("w1:p1", tabs, panes, agents("idle")), {
    ok: false,
    reason: "is-launcher",
    extra: { pane: "w1:p1" },
  });
  assert.deepEqual(closeVerdict("w1:p2", tabs, panes, agents("idle", "reviewer")), {
    ok: false,
    reason: "not-ours",
    extra: { pane: "w1:p2" },
  });
  assert.deepEqual(closeVerdict("w1:p4", tabs, panes, agents("idle")), {
    ok: false,
    reason: "not-ours",
    extra: { pane: "w1:p4" },
  });
  for (const state of ["working", "blocked", "unknown"] as const) {
    assert.deepEqual(closeVerdict("w1:p2", tabs, panes, agents(state)), {
      ok: false,
      reason: "not-idle",
      extra: { pane: "w1:p2", state },
    });
  }
  assert.deepEqual(closeVerdict("w1:p3", tabs, panes, agents("idle")), {
    ok: false,
    reason: "other-panes",
    extra: { pane: "w1:p3", tab: "w1:t3" },
  });
  assert.deepEqual(
    paneEntries(tabs, panes.slice(0, 2), agents("working")).map((entry) => [
      entry.pane,
      entry.tabLabel,
      entry.name,
      entry.state,
      entry.ours,
      entry.launcher,
    ]),
    [
      ["w1:p1", "launcher", "rl-launcher", "idle", true, true],
      ["w1:p2", "a", "rl-a", "idle", true, false],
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

const reply = (result: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ id: "cli", result });

const setHerdr = (state: {
  readonly tabs: readonly TabInfo[];
  readonly panes: readonly PaneInfo[];
  readonly agents: readonly AgentInfo[];
}): void => {
  const files: Readonly<Record<string, string>> = {
    "pane-get.json": reply({
      type: "pane_info",
      pane: pane("w1:p1", "w1:t1", "claude", "working"),
    }),
    "workspace-get.json": reply({
      type: "workspace_info",
      workspace: { workspace_id: "w1", label: "proj" },
    }),
    "tab-list.json": reply({ type: "tab_list", tabs: state.tabs }),
    "pane-list.json": reply({ type: "pane_list", panes: state.panes }),
    "agent-list.json": reply({ type: "agent_list", agents: state.agents }),
    "tab-create.json": reply({
      type: "tab_created",
      tab: tab("w1:t9", "launcher"),
      root_pane: pane("w1:p9", "w1:t9"),
    }),
    "agent-start.json": reply({
      type: "agent_started",
      agent: agent("w1:p9", "rl-launcher"),
      argv: [],
    }),
  };
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(fake, name), text);
  }
};

writeFileSync(
  join(bin, "herdr"),
  [
    "#!/usr/bin/env bash",
    `FAKE='${fake}'`,
    '{ echo "---"; printf \'%s\\n\' "$@"; } >>"$FAKE/calls.log"',
    'case "$1 $2" in',
    '  "pane get") cat "$FAKE/pane-get.json" ;;',
    '  "workspace get") cat "$FAKE/workspace-get.json" ;;',
    '  "tab list") cat "$FAKE/tab-list.json" ;;',
    '  "pane list") cat "$FAKE/pane-list.json" ;;',
    '  "agent list") cat "$FAKE/agent-list.json" ;;',
    '  "tab create") cat "$FAKE/tab-create.json" ;;',
    '  "agent start")',
    '    if [ -f "$FAKE/agent-start-error.json" ]; then cat "$FAKE/agent-start-error.json" >&2; exit 1; fi',
    '    cat "$FAKE/agent-start.json" ;;',
    '  *) echo \'{"id":"cli","error":{"code":"unexpected","message":"unexpected call"}}\' >&2; exit 1 ;;',
    "esac",
    "",
  ].join("\n"),
);
writeFileSync(
  join(bin, "claude"),
  [
    "#!/usr/bin/env bash",
    `FAKE='${fake}'`,
    '[ "$*" = "agents --json" ] || exit 1',
    'cat "$FAKE/claude-agents.json"',
    "",
  ].join("\n"),
);
chmodSync(join(bin, "herdr"), 0o755);
chmodSync(join(bin, "claude"), 0o755);

const env = (paneId: string | null): NodeJS.ProcessEnv => {
  const { HERDR_PANE_ID: _, ...rest } = process.env;
  return {
    ...rest,
    PATH: `${bin}:${process.env["PATH"] ?? ""}`,
    REMOTE_LAUNCHER_PROJECTS: projects,
    GIT_CEILING_DIRECTORIES: realpathSync(tmp),
    ...(paneId === null ? {} : { HERDR_PANE_ID: paneId }),
  };
};

const launcher = (
  args: readonly string[],
  paneId: string | null = "w1:p1",
): {
  readonly code: number | null;
  readonly out: Readonly<Record<string, unknown>>;
  readonly calls: readonly (readonly string[])[];
} => {
  rmSync(calls, { force: true });
  const result = spawnSync(script, args, { cwd: work, env: env(paneId), encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  let recorded = "";
  try {
    recorded = readFileSync(calls, "utf8");
  } catch {
    recorded = "";
  }
  return {
    code: result.status,
    out: JSON.parse(result.stdout) as Readonly<Record<string, unknown>>,
    calls: recorded
      .split("---\n")
      .filter((chunk) => chunk !== "")
      .map((chunk) => chunk.split("\n").slice(0, -1)),
  };
};

test("launcher.sh outside herdr prints not-in-herdr and runs no herdr", () => {
  setHerdr({ tabs: [], panes: [], agents: [] });
  for (const args of [["start"], ["list"], ["new", "--topic", "x"], ["close", "--pane", "w1:p2"]]) {
    for (const paneId of [null, ""]) {
      const ran = launcher(args, paneId);
      assert.equal(ran.out["status"], "stop");
      assert.equal(ran.out["reason"], "not-in-herdr");
      assert.deepEqual(ran.calls, []);
    }
  }
});

test("launcher.sh start with no launcher tab creates the tab and starts claude with the launcher argv", () => {
  setHerdr({
    tabs: [tab("w1:t1", "main")],
    panes: [pane("w1:p1", "w1:t1", "claude", "working")],
    agents: [agent("w2:p1", "rl-launcher", "idle", "w2")],
  });
  const ran = launcher(["start"]);
  assert.deepEqual(ran.out, {
    status: "started",
    tab: "w1:t9",
    pane: "w1:p9",
    name: "rl-launcher-2",
    session: "proj: launcher",
  });
  const create = ran.calls.find((call) => call[0] === "tab" && call[1] === "create");
  assert.deepEqual(create, [
    "tab",
    "create",
    "--workspace",
    "w1",
    "--cwd",
    work,
    "--label",
    "launcher",
    "--no-focus",
  ]);
  const start = ran.calls.find((call) => call[0] === "agent" && call[1] === "start");
  assert.deepEqual(
    start,
    launcherArgs("rl-launcher-2", "w1:p9", "proj", plugin, join(skill, "scripts/launcher.sh")),
  );
  assert.equal(ran.calls.at(-1)?.[1], "start");
});

test("launcher.sh start with a live launcher changes nothing and prints running", () => {
  setHerdr({
    tabs: [tab("w1:t1", "main"), tab("w1:t2", "launcher")],
    panes: [pane("w1:p1", "w1:t1", "claude", "working"), pane("w1:p2", "w1:t2", "claude", "idle")],
    agents: [agent("w1:p2", "rl-launcher")],
  });
  const ran = launcher(["start"]);
  assert.deepEqual(ran.out, {
    status: "running",
    tab: "w1:t2",
    pane: "w1:p2",
    name: "rl-launcher",
    session: "proj: launcher",
  });
  assert.ok(
    ran.calls.every(
      (call) => !(call[1] === "create" || call[1] === "start" || call[1] === "close"),
    ),
    JSON.stringify(ran.calls),
  );
});

test("launcher.sh list reads the logs under REMOTE_LAUNCHER_PROJECTS", () => {
  setHerdr({
    tabs: [tab("w1:t1", "main"), tab("w1:t2", "launcher"), tab("w1:t3", "shell")],
    panes: [
      pane("w1:p1", "w1:t1", "claude", "working"),
      pane("w1:p2", "w1:t2", "claude", "idle"),
      pane("w1:p3", "w1:t3"),
    ],
    agents: [agent("w1:p1", null, "working"), agent("w1:p2", "rl-launcher")],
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
  assert.equal(ran.out["label"], "proj");
  assert.equal(ran.out["dir"], work);
  assert.deepEqual(ran.out["ended"], [
    { session: "ended-new", title: "Login fix", cwd: work, at: new Date(300_000).toISOString() },
    { session: "ended-old", title: null, cwd: work, at: new Date(100_000).toISOString() },
  ]);
  assert.deepEqual(
    (ran.out["panes"] as readonly Readonly<Record<string, unknown>>[]).map((entry) => [
      entry["pane"],
      entry["agent"],
      entry["name"],
      entry["launcher"],
      entry["ours"],
    ]),
    [
      ["w1:p1", "claude", null, false, false],
      ["w1:p2", "claude", "rl-launcher", true, true],
      ["w1:p3", null, null, false, false],
    ],
  );
});

test("launcher.sh new keeps the tab and stops with not-ready when the agent waits at a dialog, and passes other herdr errors on", () => {
  setHerdr({ tabs: [tab("w1:t1", "main")], panes: [pane("w1:p1", "w1:t1", "claude")], agents: [] });
  const error = join(fake, "agent-start-error.json");
  writeFileSync(
    error,
    JSON.stringify({ id: "cli", error: { code: "agent_not_ready", message: "blocked" } }),
  );
  const ran = launcher(["new", "--topic", "Login fix", "--worktree"]);
  assert.deepEqual(ran.out, {
    status: "stop",
    reason: "not-ready",
    message: "blocked",
    tab: "w1:t9",
    pane: "w1:p9",
    name: "rl-login-fix",
  });
  assert.deepEqual(
    ran.calls.find((call) => call[1] === "start"),
    newArgs("rl-login-fix", "w1:p9", "proj", "Login fix", true),
  );
  writeFileSync(
    error,
    JSON.stringify({ id: "cli", error: { code: "pane_busy", message: "busy" } }),
  );
  assert.deepEqual(launcher(["new", "--topic", "Login fix"]).out, {
    status: "stop",
    reason: "herdr",
    message: "busy",
    code: "pane_busy",
    tab: "w1:t9",
    pane: "w1:p9",
  });
  rmSync(error);
});
