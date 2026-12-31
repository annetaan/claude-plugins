import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  renderRecord,
  type FileTouch,
} from "../../plugins/drive-issues/scripts/pure/deps-record.ts";
import { fingerprintOf } from "../../plugins/drive-issues/scripts/pure/file-list.ts";
import { DESIGN_COMMENT } from "../../plugins/annetaan/scripts/pure/comment-markers.ts";
import { cutComment } from "../../plugins/annetaan/scripts/pure/cut.ts";
import { designComment } from "../../plugins/annetaan/scripts/pure/design-comment.ts";
import {
  childRun,
  DRIVE_AGENT,
  driveTerminalOf,
  POLL_SECONDS,
  type Start,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/herdr.ts";
import {
  DEFAULT_RUNS,
  labelsOf,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/memory.ts";
import {
  attempted,
  renderDepsDashboard,
  renderDepsLock,
  triesOf,
  withStale,
} from "../../plugins/drive-issues/scripts/pure/deps-dashboard.ts";
import { pause } from "../../plugins/drive-issues/scripts/clock.ts";
import type { MacSleep } from "../../plugins/drive-issues/scripts/pmset.ts";
import { MOVE_RETRY_MS } from "../../plugins/drive-issues/skills/drive/scripts/pure/move.ts";
import {
  heartbeatAt,
  renderHeartbeat,
  type HeartbeatInput,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/dashboard.ts";
import type { LabelEvent } from "../../plugins/drive-issues/skills/drive/scripts/pure/label-repair.ts";
import type { LetGo } from "../../plugins/drive-issues/skills/drive/scripts/pure/let-go.ts";
import type { Weekly } from "../../plugins/drive-issues/skills/drive/scripts/pure/deal.ts";
import { renderAmbiguousComment } from "../../plugins/drive-issues/skills/drive/scripts/pure/skills.ts";
import { LONG_WAIT_MS } from "../../plugins/drive-issues/skills/drive/scripts/pure/pick.ts";
import {
  STOP_MEANINGS,
  stopMessage,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/report.ts";
import {
  callsPath,
  fakes,
  idsPath,
  statePath,
  type AppError,
  type AssignedEvent,
  type ChangeAfter,
  type FakeIssue,
  type FakePlugin,
  type FakeState,
  type HcWait,
  type Note,
  type Relabel,
  type OpenPr,
  type Reply,
  type Terminal,
  type Usage,
} from "./drive-fakes.ts";
import { answerInProcess, fakeCommands } from "../helpers/fake-commands.ts";
import type { RunResult } from "../../plugins/drive-issues/scripts/command.ts";
import { within } from "../helpers/within.ts";
import {
  gitEnvironment,
  gitWith,
  temporaryDirectory,
  type Env,
} from "../helpers/git-repository.ts";

process.env["TZ"] = "UTC";

const root = join(import.meta.dirname, "../..");
const plugin = join(root, "plugins/drive-issues");
const script = join(plugin, "skills/drive/scripts/drive.sh");

const tmp = temporaryDirectory("drive");

const home = join(tmp, "home");
const stateFile = statePath(tmp);
const callsFile = callsPath(tmp);
const idsFile = idsPath(tmp);
const letGoFile = join(tmp, "work/.git/drive-issues-let-go.json");

const commands = fakeCommands(tmp, join(import.meta.dirname, "drive-fakes.ts"), Object.keys(fakes));

const { spawnSync } = process.getBuiltinModule("node:child_process");
const OLD = "0.1.0";
const NEW = "0.2.0";
const copies = join(realpathSync(tmp), "cache/annetaan/drive-issues");
const copyOf = (version: string): string => join(copies, version);
const DRIVE_SCRIPT = "skills/drive/scripts/drive.sh";
for (const version of [OLD, NEW]) {
  cpSync(plugin, copyOf(version), { recursive: true });
  writeFileSync(
    join(copyOf(version), ".claude-plugin/plugin.json"),
    JSON.stringify({ name: "annetaan", version }),
  );
}
type Answers = Readonly<Record<string, RunResult>>;
let brokenNew: Answers = {};
let answeredByNew: readonly (readonly [string, string])[] = [];
answerInProcess(commands.bin, fakes, {
  ...Object.fromEntries(
    [plugin, copyOf(OLD), copyOf(NEW)].flatMap((dir) => [
      [
        join(dir, "scripts/cleanup.sh"),
        (args: readonly string[]): RunResult => {
          appendFileSync(callsFile, `${JSON.stringify(["cleanup.sh", ...args])}\n`);
          return { code: 0, stdout: '{"targets":[]}', stderr: "" };
        },
      ],
      [join(dir, "scripts/room.sh"), (args: readonly string[]) => room(args)],
    ]),
  ),
  [join(copyOf(NEW), DRIVE_SCRIPT)]: (args) => {
    const command = args.join(" ");
    const result = brokenNew[command] ?? newDrive(args);
    answeredByNew = [...answeredByNew, [command, result.stdout]];
    return result;
  },
});
const { room } = await import("../../plugins/drive-issues/scripts/room.ts");
const { addWorktree } = await import("../../plugins/annetaan/scripts/worktrees.ts");
const { drive: runDrive } =
  await import("../../plugins/drive-issues/skills/drive/scripts/drive.ts");
type DriveModule = typeof import("../../plugins/drive-issues/skills/drive/scripts/drive.ts");
const driveAt = async (version: string): Promise<DriveModule["drive"]> => {
  const path = join(copyOf(version), "skills/drive/scripts/drive.ts");
  return ((await import(pathToFileURL(path).href)) as DriveModule).drive;
};
const oldDrive = await driveAt(OLD);
const newDrive = await driveAt(NEW);

const base = {
  ...Object.fromEntries(
    Object.entries(gitEnvironment(home)).filter(([key]) => !key.startsWith("HC_")),
  ),
  GIT_CEILING_DIRECTORIES: realpathSync(tmp),
};
const env: Env = { ...base, ...commands.inProcess };
const executables: Env = { ...base, ...commands.asExecutables };
const drivePath = env["PATH"] ?? "";

const workDir = join(tmp, "work");
const { git, gitResult } = gitWith(env);
git(tmp, "init", "-q", "--bare", "-b", "main", "origin.git");
git(tmp, "init", "-q", "-b", "main", workDir);
const work = realpathSync(workDir);
git(work, "remote", "add", "origin", join(realpathSync(tmp), "origin.git"));
git(work, "commit", "-q", "--allow-empty", "-m", "start");
git(work, "push", "-q", "origin", "main");

const SETTINGS_FILE = ".claude/drive-issues-settings.md";

const WORKFLOW_ENTRY = `skills:
  - label: workflow
    skill: annetaan:workflow
    for: every change
    default: true
`;

const DEFAULT_SETTINGS = `---\n${WORKFLOW_ENTRY}---\n`;

const committed = (path: string, text: string | null, message: string): void => {
  if (text === null) {
    git(work, "rm", "-q", path);
  } else {
    mkdirSync(join(work, ".claude"), { recursive: true });
    writeFileSync(join(work, path), text);
    git(work, "add", path);
  }
  git(work, "commit", "-q", "-m", message);
  git(work, "push", "-q", "origin", "main");
};

const skillPlugin = (dir: string, skills: readonly string[]): string => {
  const home = join(tmp, dir);
  for (const skill of skills) {
    mkdirSync(join(home, "skills", skill), { recursive: true });
    writeFileSync(join(home, "skills", skill, "SKILL.md"), "# a skill\n");
  }
  return home;
};

skillPlugin("home/.claude", ["own-fix"]);

const OWN_SKILL_MAP = `skills:
  - label: any
    skill: own-fix
    for: every change
    default: true
`;

const ANNETAAN = { annetaan: skillPlugin("annetaan", ["workflow"]) };

committed(SETTINGS_FILE, DEFAULT_SETTINGS, "default settings");

const withFile = (path: string, text: string | null, body: () => void): void => {
  const before = existsSync(join(work, path)) ? readFileSync(join(work, path), "utf8") : null;
  committed(path, text, "settings");
  try {
    body();
  } finally {
    committed(path, before, "settings as before");
  }
};

const withSettings = (lines: string, body: () => void): void => {
  const skills = /^skills:/mu.test(lines) ? "" : WORKFLOW_ENTRY;
  withFile(SETTINGS_FILE, `---\n${lines}${skills}---\n`, body);
};

const NO_FRONT_MATTER = `${SETTINGS_FILE}: no front matter between two --- lines`;

const withoutFrontMatter = (body: () => void): void => {
  withFile(SETTINGS_FILE, "runs: 1\n", body);
};

const plain = (number: number, more: Partial<FakeIssue> = {}): FakeIssue => ({
  number,
  title: `Issue ${number}`,
  body: `Body of ${number}.`,
  labels: [],
  assignees: [],
  state: "OPEN",
  closedAt: null,
  blockedBy: [],
  comments: [],
  prs: [],
  ...more,
});

const judged = (
  issues: readonly FakeIssue[],
  filesOf: Readonly<Record<number, readonly string[]>> = {},
): FakeIssue[] =>
  issues.map((i) => {
    const fingerprint = fingerprintOf({ title: i.title, body: i.body });
    return {
      ...i,
      comments: [
        renderRecord({
          fingerprint,
          files: (filesOf[i.number] ?? []).map((path) => ({ path, kind: "wide" })),
          needs: [],
          owned: [],
          keptOff: [],
        }),
      ],
    };
  });

const SPACE = { id: "s1", name: "proj" };
const CREATED = Date.parse("2026-12-01T00:00:00.000Z");

const openedLabels = (runs: number, keep: number, copy: string): readonly string[] =>
  labelsOf({ role: "drive", clone: work, runs, keep, plugin: copy });

const drive = (
  more: Readonly<Record<string, string>> = {},
  keep = 10,
  copy = plugin,
): Terminal => ({
  address: "t1",
  agent: DRIVE_AGENT,
  state: "live",
  status: { state: "working" },
  status_ms: CREATED,
  created_ms: CREATED,
  labels: {
    ...Object.fromEntries(openedLabels(2, keep, copy).map((l) => l.split(/=(.*)/su).slice(0, 2))),
    ...more,
  },
  argv: [],
});

const child = (
  address: string,
  role: "run" | "deps",
  issue: number | null,
  live: boolean,
  status: string | null,
  statusMs = 1000,
  prompt = issue === null ? "/drive-issues:deps" : `/annetaan:workflow https://x/${issue}`,
): Terminal => ({
  address,
  agent: live ? "claude-code" : null,
  state: live ? "live" : "finished",
  status: status === null ? null : { state: status },
  status_ms: statusMs,
  created_ms: 1,
  labels: {
    "drive-issues.role": role,
    "drive-issues.clone": work,
    ...(issue === null
      ? {}
      : {
          "drive-issues.issue": String(issue),
          "drive-issues.skill": "annetaan:workflow",
        }),
    "herdr.space": "s1",
  },
  argv: ["claude", "--remote-control", "x", "--", prompt],
});

const ME = "me";

const ROOM: Usage = { used: 0, resetsIn: 3600, weekUsed: 0, weekResetsIn: 6 * 86_400 };
const FULL: Usage = { used: 95, resetsIn: 3600, weekUsed: 0, weekResetsIn: 6 * 86_400 };

const AWAKE: MacSleep = { sleep: 0, power: "ac" };

const setup = (more: {
  readonly tabs?: Readonly<Record<string, readonly string[]>>;
  readonly terminals?: readonly Terminal[];
  readonly issues?: readonly FakeIssue[];
  readonly merged?: unknown;
  readonly auth?: boolean;
  readonly waits?: Readonly<Record<string, HcWait | readonly HcWait[]>>;
  readonly usage?: Usage | null;
  readonly mac?: MacSleep | null;
  readonly notes?: readonly Note[];
  readonly unlisted?: readonly number[];
  readonly rivalDashboard?: FakeIssue;
  readonly rivals?: Readonly<Record<number, string>>;
  readonly replies?: Readonly<Record<string, Reply>>;
  readonly failsOnce?: string | readonly string[];
  readonly failsAlways?: string | readonly string[];
  readonly releaseApplied?: "assignee" | "driving" | "both";
  readonly hcText?: string;
  readonly rmFailsOnce?: boolean;
  readonly lsErrors?: AppError | null | readonly (AppError | null)[];
  readonly plugin?: FakePlugin;
  readonly skillPlugins?: FakeState["skillPlugins"];
  readonly timeline?: Readonly<Record<number, readonly AssignedEvent[]>>;
  readonly labelEvents?: Readonly<Record<number, readonly LabelEvent[]>>;
  readonly openPrs?: readonly OpenPr[];
  readonly changesAfter?: Readonly<Record<string, ChangeAfter>>;
  readonly relabels?: readonly Relabel[];
  readonly pageSize?: number;
  readonly autoLabel?: boolean;
  readonly permissions?: Readonly<Record<string, string>>;
}): void => {
  const tabs = more.tabs ?? { main: ["t0"], "drive-issues": ["t1"] };
  saveFake({
    spaces: [
      {
        id: "s2",
        name: "other",
        tabs: [{ id: "tbx", name: "x", terminals: [{ terminal: "t8" }] }],
      },
      {
        ...SPACE,
        tabs: Object.entries(tabs).map(([name, held], i) => ({
          id: `tb${i}`,
          name,
          terminals: held.map((terminal) => ({ terminal })),
        })),
      },
    ],
    terminals: [...(more.terminals ?? [])],
    next: 20,
    issues: [...(more.issues ?? [])],
    merged: more.merged ?? [],
    auth: more.auth ?? true,
    waits: more.waits ?? {},
    usage: more.usage === undefined ? ROOM : more.usage,
    mac: more.mac === undefined ? AWAKE : more.mac,
    login: ME,
    notes: [...(more.notes ?? [])],
    nextNote: 1000,
    nextIssue: 100,
    timeline: more.timeline ?? {},
    labelEvents: more.labelEvents ?? {},
    openPrs: [...(more.openPrs ?? [])],
    unlisted: more.unlisted ?? [],
    rivalDashboard: more.rivalDashboard ?? null,
    rivals: more.rivals ?? {},
    replies: more.replies ?? {},
    changesAfter: more.changesAfter ?? {},
    failsOnce: more.failsOnce ?? null,
    failsAlways: more.failsAlways ?? null,
    releaseApplied: more.releaseApplied ?? null,
    hcText: more.hcText ?? null,
    rmFailsOnce: more.rmFailsOnce ?? false,
    pageSize: more.pageSize ?? 50,
    autoLabel: more.autoLabel ?? true,
    permissions: more.permissions ?? {},
    lsErrors: more.lsErrors ?? null,
    relabels: more.relabels ?? [],
    plugin: more.plugin ?? null,
    skillPlugins: more.skillPlugins ?? ANNETAAN,
  });
  rmSync(callsFile, { force: true });
  rmSync(letGoFile, { force: true });
};

const readLog = <T>(file: string): readonly T[] => {
  let recorded = "";
  try {
    recorded = readFileSync(file, "utf8");
  } catch {
    recorded = "";
  }
  return recorded
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as T);
};

type Json = Record<string, unknown>;

type Exited = { readonly status: number | null; readonly stdout: string; readonly stderr: string };
type Way = (args: readonly string[], self: string | null) => Exited;

const asTerminal = (from: Env, self: string | null): Env => ({
  ...from,
  ...(self === null ? {} : { HC_TERMINAL_ID: self }),
});

const calledIn =
  (run: DriveModule["drive"]): Way =>
  (args, self) => {
    const { code, stdout, stderr } = within(work, asTerminal(env, self), () => run(args));
    assert.deepEqual(commands.strays(), [], "these fakes were started as processes");
    return { status: code, stdout, stderr };
  };

const called: Way = calledIn(runDrive);

const started: Way = (args, self) =>
  spawnSync(script, args, { cwd: work, env: asTerminal(executables, self), encoding: "utf8" });

const ran = (
  args: readonly string[],
  self: string | null = "t1",
  way: Way = called,
): {
  readonly out: Json;
  readonly calls: readonly (readonly string[])[];
  readonly ids: readonly (readonly (string | null)[])[];
} => {
  rmSync(callsFile, { force: true });
  rmSync(idsFile, { force: true });
  const result = way(args, self);
  assert.equal(result.status, 0, result.stderr);
  return {
    out: JSON.parse(result.stdout) as Json,
    calls: readLog<readonly string[]>(callsFile),
    ids: readLog<readonly (string | null)[]>(idsFile),
  };
};

const SHOWN = "drive-issues.shown";

const changed = (address: string, change: (terminal: Terminal) => Terminal): void => {
  const state = fakeState();
  saveFake({
    ...state,
    terminals: state.terminals.map((t) => (t.address === address ? change(t) : t)),
  });
};

const serveAsked = (self: string | null = "t1", way: Way = called): ReturnType<typeof ran> => {
  changed(self ?? "", (t) => ({
    ...t,
    labels: Object.fromEntries(Object.entries(t.labels).filter(([label]) => label !== SHOWN)),
  }));
  return ran(["serve"], self, way);
};

const serveAnswered = (self: string | null = "t1", way: Way = called): ReturnType<typeof ran> => {
  changed(self ?? "", (t) => ({
    ...t,
    labels: { [SHOWN]: "none", ...t.labels },
  }));
  return ran(["serve"], self, way);
};

const reportOf = (out: Json): string => {
  assert.equal(typeof out["report"], "string", JSON.stringify(out));
  return out["report"] as string;
};

const KINDS: Readonly<Record<string, string>> = {
  workflow: "run",
  deps: "deps",
};

const ON_ISSUE = String.raw`(?: on https://github\.com/o/r/issues/(?<issue>[0-9]+))?`;

const EVENT_PATTERNS = {
  started: new RegExp(
    String.raw`^- Started /(?:annetaan|drive-issues):(?<kind>\S+)${ON_ISSUE} as `,
    "gmu",
  ),
  closed: new RegExp(
    String.raw`^- /(?:annetaan|drive-issues):(?<kind>\S+)${ON_ISSUE} finished, and its tab is closed\.$`,
    "gmu",
  ),
  returned: new RegExp(
    String.raw`^- Handed back the run${ON_ISSUE} with the label ask: (?<kind>.+)\.$`,
    "gmu",
  ),
  superseded: new RegExp(String.raw`^- Closed the tab${ON_ISSUE} because`, "gmu"),
  cut: new RegExp(String.raw`^- The run${ON_ISSUE} cut the issue into planned issues\.`, "gmu"),
} as const;

const eventsOf = (out: Json): Readonly<Record<keyof typeof EVENT_PATTERNS, readonly string[]>> => {
  const text = reportOf(out);
  const listed = (pattern: RegExp): readonly string[] =>
    [...text.matchAll(pattern)].map((found) => {
      const kind = found.groups?.["kind"] ?? "";
      const issue = found.groups?.["issue"];
      return [
        ...(kind === "" ? [] : [KINDS[kind] ?? kind]),
        ...(issue === undefined ? [] : [issue]),
      ].join(" ");
    });
  return {
    started: listed(EVENT_PATTERNS.started),
    closed: listed(EVENT_PATTERNS.closed),
    returned: listed(EVENT_PATTERNS.returned),
    superseded: listed(EVENT_PATTERNS.superseded),
    cut: listed(EVENT_PATTERNS.cut),
  };
};

const dashboardOf = (out: Json): string | null =>
  /^Dashboard: (?<url>\S+)$/mu.exec(reportOf(out))?.groups?.["url"] ?? null;

const leftOf = (out: Json): readonly string[] =>
  [
    ...reportOf(out).matchAll(
      /^- Left https:\/\/github\.com\/o\/r\/issues\/(?<issue>[0-9]+) to the member (?<to>"[^"]*"), who has more weekly usage to spare\.$/gmu,
    ),
  ].map((found) => `${found.groups?.["issue"]} ${found.groups?.["to"]}`);

const takenOf = (out: Json): readonly string[] =>
  [
    ...reportOf(out).matchAll(
      /^- No drive runs (?<url>\S+) because.*\n(?<prs>(?: {2}Its pull request .*\n)*)/gmu,
    ),
  ].map((found) =>
    [
      found.groups?.["url"] ?? "",
      ...[
        ...(found.groups?.["prs"] ?? "").matchAll(
          /^ {2}Its pull request (?<pr>\S+) is (?<state>\w+)(?<draft>, as a draft)?\.$/gmu,
        ),
      ].map(
        (pr) =>
          `${pr.groups?.["pr"] ?? ""} ${pr.groups?.["state"] ?? ""}${pr.groups?.["draft"] === undefined ? "" : " draft"}`,
      ),
    ].join(" "),
  );

const SESSION = "00000000-0000-4000-8000-000000000000";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

const withFixedSession = (args: readonly string[]): readonly string[] =>
  args.map((arg, i) => (args[i - 1] === "--session-id" && UUID.test(arg) ? SESSION : arg));

const hcCalls = (calls: readonly (readonly string[])[], command: string) =>
  calls
    .filter((call) => call[0] === "hc" && call[1] === command)
    .map((call) => withFixedSession(call.slice(1)));

const withJson = (args: readonly string[]): readonly string[] => [
  args[0] ?? "",
  "--json",
  ...args.slice(1),
];

const runArgs = (start: Start): readonly string[] =>
  withJson(childRun(work, SPACE, start, drivePath, SESSION));

test("childRun passes the drive's PATH to claude", () => {
  const cases: readonly (readonly [Start, string, string])[] = [
    [{ kind: "deps", issue: null, url: null }, "proj: deps", "/drive-issues:deps"],
    [
      {
        kind: "run",
        issue: 5,
        url: "https://github.com/o/r/issues/5",
        skill: "annetaan:workflow",
        args: "",
      },
      "proj: #5",
      "/annetaan:workflow https://github.com/o/r/issues/5",
    ],
  ];
  for (const [start, name, prompt] of cases) {
    const argv = childRun("/w", SPACE, start, "/a:/b", SESSION);
    assert.deepEqual(argv.slice(argv.indexOf("env")), [
      "env",
      "PATH=/a:/b",
      "claude",
      "--remote-control",
      name,
      "--session-id",
      SESSION,
      "--",
      prompt,
    ]);
  }
});

test("childRun gives claude its session id", () => {
  const start: Start = {
    kind: "run",
    issue: 5,
    url: issueUrl(5),
    skill: "annetaan:workflow",
    args: "",
  };
  const argv = childRun("/w", SPACE, start, "/a:/b", SESSION);
  assert.deepEqual(argv.slice(-4), ["--session-id", SESSION, "--", argv.at(-1)]);
  const detail = { address: "t3", created_ms: 1, labels: { "drive-issues.role": "run" } };
  assert.equal(driveTerminalOf({ ...detail, argv })?.session, SESSION);
  assert.equal(
    driveTerminalOf({ ...detail, argv: ["claude", "--", "--session-id", "x"] })?.session,
    null,
  );
  assert.equal(driveTerminalOf(detail)?.session, null);
});

test("a tick gives each run it starts a session id of its own", () => {
  afterDeps({ issues: judged([plain(5), plain(6)]) });
  const got = serveAsked();
  const ids = got.calls
    .filter((call) => call[0] === "hc" && call[1] === "run")
    .map((call) => call[call.indexOf("--session-id") + 1] ?? "");
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2);
  for (const id of ids) {
    assert.match(id, UUID);
  }
});

const fakeState = (): FakeState => JSON.parse(readFileSync(stateFile, "utf8")) as FakeState;

const saveFake = (value: FakeState): void => {
  writeFileSync(stateFile, JSON.stringify(value));
};

const queueIssue = (number: number, more: Partial<FakeIssue> = {}): FakeIssue =>
  plain(number, { title: "drive queue dashboard", labels: ["queue-dashboard"], ...more });

const DEPS_LOCK = "**[deps]** Lock: ";

const lockNotes = (): readonly Note[] =>
  fakeState().notes.filter((n) => n.body.startsWith(DEPS_LOCK) || / lock: /u.test(n.body));

const heartbeatOf = (login: string): Note | undefined =>
  fakeState().notes.find((n) => n.login === login && n.body.startsWith("**[drive]** Machine: "));

const note = (
  id: number,
  issue: number,
  login: string,
  body: string,
  agoMs: number,
  updatedAgoMs = agoMs,
): Note => ({
  id,
  issue,
  login,
  body,
  created_at: new Date(Date.now() - agoMs).toISOString(),
  updated_at: new Date(Date.now() - updatedAgoMs).toISOString(),
});

const dashboardIssue = (number: number, more: Partial<FakeIssue> = {}): FakeIssue =>
  plain(number, { title: "drive dashboard", body: "", labels: ["drive-dashboard"], ...more });

const depsDashboardIssue = (number: number): FakeIssue =>
  plain(number, { title: "deps dashboard", body: "", labels: ["deps-dashboard"] });

const depsLock = (id: number, issue: number, login: string, agoMs: number): Note =>
  note(
    id,
    issue,
    login,
    `${DEPS_LOCK}${login} (updated ${new Date(Date.now() - agoMs).toISOString()})`,
    agoMs,
  );

const goingRun = (issue: number): HeartbeatInput["going"][number] => ({
  kind: "run",
  issue,
  url: `https://github.com/o/r/issues/${issue}`,
});

const heartbeatBody = (
  login: string,
  runs: readonly number[],
  more: Partial<HeartbeatInput> = {},
): string =>
  renderHeartbeat({
    login,
    version: { version: "0.1.0", released: true },
    needs: null,
    stop: null,
    runs: 2,
    free: 2,
    heldUntil: null,
    weekly: null,
    going: runs.map(goingRun),
    passed: new Map(),
    missingSkills: [],
    updatedAtIso: "2026-12-01T00:00:00.000Z",
    ...more,
  });

const ranBetween = (ms: number, beforeMs: number, afterMs: number, offsetMs: number): void => {
  assert.ok(
    ms >= beforeMs + offsetMs - 2_000 && ms <= afterMs + offsetMs + 2_000,
    `${new Date(ms).toISOString()} is not ${offsetMs} ms after a time between ${new Date(beforeMs).toISOString()} and ${new Date(afterMs).toISOString()}`,
  );
};

const issueNow = (n: number): FakeIssue | undefined =>
  fakeState().issues.find((i) => i.number === n);

const ghLines = (calls: readonly (readonly string[])[]): readonly string[] =>
  calls.filter((call) => call[0] === "gh").map((call) => call.slice(1).join(" "));

test("start outside herdr stops not-in-herdr", () => {
  setup({});
  for (const self of [null, "t77"]) {
    const got = ran(["start"], self);
    assert.equal(got.out["status"], "stop");
    assert.equal(got.out["reason"], "not-in-herdr");
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  }
});

test("start with gh logged out stops gh-auth", () => {
  setup({ tabs: { main: ["t0"] }, auth: false });
  assert.equal(ran(["start"], "t0").out["reason"], "gh-auth");
});

const startOpens = (): void => {
  setup({ tabs: { main: ["t0"] } });
  const got = ran(["start"], "t0");
  assert.equal(got.out["status"], "started");
  assert.equal(got.calls.filter((call) => call[2] === "tab.new").length, 1);
};

const tickStarts = (): void => {
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
};

test("start and a tick go on whatever .claude/annetaan-settings.md says", () => {
  for (const lines of [
    "notes: false\nexclude-labels: [idea]\n",
    "level: huge\nnotes: maybe\nskills: x\n",
  ]) {
    withFile(".claude/annetaan-settings.md", `---\n${lines}---\n`, () => {
      startOpens();
      tickStarts();
    });
  }
});

test("start opens the drive tab with drive.sh loop", () => {
  setup({ tabs: { main: ["t0"] } });
  const got = ran(["start"], "t0", started);
  assert.deepEqual(Object.keys(got.out), ["status", "report"]);
  assert.equal(got.out["status"], "started");
  const told = reportOf(got.out);
  assert.match(
    told,
    /^The drive runs in the tab drive-issues, terminal t9, with 2 runs at once\.$/mu,
  );
  assert.match(told, /20% of the 5-hour usage window and 10% of the 7-day one stay unused/u);
  assert.match(told, /^It prints its reports in that tab, in English/mu);
  const tabNew = got.calls.find((call) => call[2] === "tab.new");
  assert.deepEqual(JSON.parse(tabNew?.[3] ?? "null"), {
    space: "s1",
    name: "drive-issues",
    folder: work,
    argv: [script, "loop"],
    focus: false,
  });
  assert.deepEqual(hcCalls(got.calls, "label"), [
    ["label", "--json", "t9", ...openedLabels(2, 10, plugin)],
  ]);
});

const startStopsSettings = (detail: string): void => {
  for (const terminals of [[], [drive()]]) {
    setup({ tabs: { main: ["t0"], "drive-issues": ["t1"] }, terminals });
    const got = ran(["start", "runs=3"], "t0");
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "settings",
      message: stopMessage("settings", "start", detail),
    });
    assert.deepEqual(
      got.calls.filter((call) => call[1] === "do"),
      [],
    );
    assert.deepEqual(hcCalls(got.calls, "label"), []);
  }
};

test("start on a settings file with no front matter stops settings, also while a drive runs", () => {
  withoutFrontMatter(() => {
    startStopsSettings(NO_FRONT_MATTER);
  });
  startOpens();
});

test("start and a tick without a usable skills list stop settings, open no tab and name the file", () => {
  for (const [text, problem] of [
    [null, "the file is missing"],
    ["---\nruns: 1\n---\n", "there is no skills list"],
    ["---\nskills:\n---\n", "skills has no entry"],
    [
      "---\nexclude-labels: idea\n---\n",
      `exclude-labels is not a list of label names, such as [wontfix, idea]; ${SETTINGS_FILE}: there is no skills list`,
    ],
  ] as const) {
    withFile(SETTINGS_FILE, text, () => {
      const detail = `.claude/drive-issues-settings.md: ${problem}`;
      startStopsSettings(detail);
      assert.match(stopMessage("settings", "start", detail), /\/drive-issues:settings /u);
      setup({ terminals: [drive()], issues: judged([plain(5)]) });
      const got = serveAsked();
      assert.deepEqual(got.out, {
        status: "stop",
        reason: "settings",
        message: stopMessage("settings", "serve", detail),
      });
      assert.deepEqual(hcCalls(got.calls, "run"), []);
      assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], []]);
    });
  }
  startOpens();
});

test("start on a malformed exclude-labels stops settings, also while a drive runs", () => {
  withSettings("exclude-labels: idea\n", () => {
    startStopsSettings(
      `${SETTINGS_FILE}: exclude-labels is not a list of label names, such as [wontfix, idea]`,
    );
  });
});

test("a tick on a settings file with no front matter stops settings and starts nothing, and goes on once it is mended", () => {
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  withoutFrontMatter(() => {
    const got = serveAsked();
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "settings",
      message: stopMessage("settings", "serve", NO_FRONT_MATTER),
    });
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
});

test("start takes runs=<n>, then the key runs, then 2", () => {
  const opens = (words: readonly string[], runs: number): void => {
    setup({ tabs: { main: ["t0"] } });
    const got = ran(["start", ...words], "t0");
    assert.equal(got.out["status"], "started");
    assert.deepEqual(hcCalls(got.calls, "label"), [
      ["label", "--json", "t9", ...openedLabels(runs, 10, plugin)],
    ]);
    assert.equal(runsOf(got.out), String(runs));
  };
  withSettings("runs: 1\n", () => {
    opens(["runs=4"], 4);
    opens([], 1);
  });
  opens(["runs=4"], 4);
  opens([], 2);
  assert.equal(DEFAULT_RUNS, 2);
});

test("start with a bad runs or one given twice stops settings and opens no drive", () => {
  const cases = [
    ["runs: x\n", `${SETTINGS_FILE}: runs is not a whole number from 1`],
    ["runs: 1\nruns: 2\n", `${SETTINGS_FILE}: runs is given twice`],
  ] as const;
  for (const [lines, problem] of cases) {
    withSettings(lines, () => {
      for (const words of [[], ["runs=2"]]) {
        setup({
          tabs: { main: ["t0"], "drive-issues": ["t1"] },
          terminals: [
            { ...drive(), agent: null },
            child("t2", "run", 5, false, "done"),
            child("t3", "deps", null, false, "done"),
          ],
        });
        const before = fakeState().terminals;
        const got = ran(["start", ...words], "t0");
        assert.deepEqual(got.out, {
          status: "stop",
          reason: "settings",
          message: stopMessage("settings", "start", problem),
        });
        assert.ok(STOP_MEANINGS.settings.includes("skills or runs cannot be read"));
        assert.deepEqual(fakeState().terminals, before);
        assert.equal(existsSync(letGoFile), false);
        assert.deepEqual(
          got.calls.filter((call) => call[1] === "do"),
          [],
        );
        for (const verb of ["kill", "rm", "label"]) {
          assert.deepEqual(hcCalls(got.calls, verb), [], verb);
        }
      }
    });
  }
});

test("start with a live drive leaves its runs as they are when runs changed or is bad, and runs=<n> sets them", () => {
  for (const lines of ["runs: 1\n", "runs: x\n"]) {
    withSettings(lines, () => {
      setup({ tabs: { main: ["t0"], "drive-issues": ["t1"] }, terminals: [drive()] });
      const same = ran(["start"], "t0");
      assert.deepEqual([same.out["status"], runsOf(same.out)], ["running", "2"]);
      assert.deepEqual(hcCalls(same.calls, "label"), []);
      const set = ran(["start", "runs=3"], "t0");
      assert.deepEqual([set.out["status"], runsOf(set.out)], ["running", "3"]);
      assert.deepEqual(hcCalls(set.calls, "label"), [
        ["label", "--json", "t1", "drive-issues.runs=3"],
      ]);
    });
  }
});

test("a tick of a live drive goes on with a bad runs and keeps its runs", () => {
  withSettings("runs: x\n", () => {
    setup({ terminals: [drive()], issues: judged([plain(5), plain(6), plain(7)]) });
    const got = serveAsked();
    assert.equal(got.out["status"], "going");
    assert.deepEqual(startedIssues(got.out), [5, 6]);
  });
});

test("start takes runs=<n> and keep=<n> in any order", () => {
  for (const words of [
    ["runs=4", "keep=20"],
    ["keep=20", "runs=4"],
  ]) {
    setup({ tabs: { main: ["t0"] } });
    const got = ran(["start", ...words], "t0");
    assert.deepEqual(hcCalls(got.calls, "label"), [
      ["label", "--json", "t9", ...openedLabels(4, 20, plugin)],
    ]);
    assert.deepEqual([runsOf(got.out), keptOf(got.out)], ["4", "20"]);
  }
});

test("start tells how to keep this Mac awake from what pmset prints", () => {
  const cases: readonly (readonly [string, MacSleep, readonly Terminal[], readonly RegExp[]])[] = [
    [
      "started",
      { sleep: 10, power: "ac" },
      [],
      [/^sudo pmset -c sleep 0$/mu, /^sudo pmset -c sleep 10$/mu],
    ],
    ["started", { sleep: 1, power: "battery" }, [], [/Connect the power/u, /sleep 1$/mu]],
    [
      "restarted",
      { sleep: 1, power: "ac" },
      [{ ...drive(), agent: null }],
      [/its program had ended/u, /^sudo pmset -c sleep 1$/mu],
    ],
    ["running", { sleep: 0, power: "ac" }, [drive()], [/keep the machine online/u]],
  ];
  for (const [status, mac, terminals, told] of cases) {
    setup({ tabs: { main: ["t0"], "drive-issues": ["t1"] }, terminals, mac });
    const { out } = ran(["start"], "t0");
    assert.equal(out["status"], status);
    for (const pattern of told) {
      assert.match(reportOf(out), pattern);
    }
    assert.equal(reportOf(out).includes("sudo"), mac.sleep > 0);
  }
});

test("start without pmset opens the drive and gives no sudo", () => {
  setup({ tabs: { main: ["t0"] }, mac: null });
  const got = ran(["start"], "t0");
  assert.equal(got.out["status"], "started");
  assert.match(reportOf(got.out), /Keep this machine awake while the drive runs\./u);
  assert.equal(reportOf(got.out).includes("sudo"), false);
  assert.equal(got.calls.filter((call) => call[2] === "tab.new").length, 1);
});

test("start with a live drive reports running and sets runs", () => {
  setup({ tabs: { main: ["t0"], "drive-issues": ["t1"] }, terminals: [drive()] });
  const plainStart = ran(["start"], "t0");
  assert.deepEqual(Object.keys(plainStart.out), ["status", "report"]);
  assert.equal(plainStart.out["status"], "running");
  assert.match(
    reportOf(plainStart.out),
    /^A drive of this clone already runs in terminal t1 of the space "proj", now with 2 runs at once and 10% of the 7-day usage window kept unused\. Nothing else changed\.$/mu,
  );
  assert.deepEqual(hcCalls(plainStart.calls, "label"), []);
  const more = ran(["start", "runs=3"], "t0");
  assert.equal(more.out["status"], "running");
  assert.match(reportOf(more.out), /now with 3 runs at once and 10% of the 7-day/u);
  assert.deepEqual(hcCalls(more.calls, "label"), [
    ["label", "--json", "t1", "drive-issues.runs=3"],
  ]);
  assert.equal(
    more.calls.some((call) => call[1] === "do"),
    false,
  );
});

const commentWrites = (calls: readonly (readonly string[])[]): readonly string[] =>
  ghLines(calls).filter(
    (line) =>
      /^api repos\/o\/r\/issues\/[0-9]+\/comments -f /u.test(line) ||
      line.startsWith("api -X DELETE repos/o/r/issues/comments/"),
  );

test("a tick starts deps with no lock comment and picks nothing while deps's lock is live, whoever holds it", () => {
  setup({ terminals: [drive()], issues: [plain(5), plain(6)] });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(eventsOf(got.out).started, ["deps"]);
  assert.match(
    reportOf(got.out),
    /^- Started \/drive-issues:deps as "proj: deps" in the Claude app\.$/mu,
  );
  assert.match(reportOf(got.out), /^Dashboard: https:\/\/github\.com\/o\/r\/issues\/100$/mu);
  assert.deepEqual(hcCalls(got.calls, "run"), [runArgs({ kind: "deps", issue: null, url: null })]);
  assert.ok(hcCalls(got.calls, "run")[0]?.includes("--no-notify"));
  assert.deepEqual(
    labelCalls(got.calls),
    depsStartsIn(got.calls).map((label) => ["t1", label]),
  );
  assert.deepEqual(lockNotes(), []);
  assert.ok(
    commentWrites(got.calls).every((line) => /Machine: |Ready: #/u.test(line)),
    commentWrites(got.calls).join("\n"),
  );
  const tab = fakeState();
  tab.issues = [...tab.issues, depsDashboardIssue(60)];
  tab.notes = [...tab.notes, depsLock(500, 60, ME, 60_000)];
  saveFake(tab);
  const held = serveAsked();
  assert.deepEqual(hcCalls(held.calls, "run"), []);
  for (const holder of ["other", ME]) {
    setup({
      terminals: [drive()],
      issues: judged([plain(5), plain(6), dashboardIssue(50), depsDashboardIssue(60)]),
      notes: [depsLock(1, 60, holder, 60_000)],
    });
    const locked = serveAsked();
    assert.deepEqual(hcCalls(locked.calls, "run"), [], holder);
    assert.deepEqual(
      commentWrites(locked.calls).filter((line) => !/Machine: |Ready: #/u.test(line)),
      [],
    );
    assert.deepEqual(
      lockNotes().map((n) => [n.id, n.login]),
      [[1, holder]],
    );
  }
  setup({
    terminals: [drive()],
    issues: judged([plain(5), plain(6), dashboardIssue(50), depsDashboardIssue(60)]),
    notes: [depsLock(1, 60, "other", 10 * 60_000)],
  });
  const lapsed = serveAsked();
  assert.deepEqual(startedIssues(lapsed.out), [5, 6]);
  assert.deepEqual(
    lockNotes().map((n) => n.id),
    [1],
  );
});

test("flow 1: a failed judgement is tried once more, and the drive then goes on picking the other issues and names the one deps gave up", () => {
  const [other] = judged([plain(6)]);
  assert.ok(other !== undefined);
  setup({
    terminals: [drive()],
    issues: [plain(5), other, dashboardIssue(50), depsDashboardIssue(60)],
  });
  const deps = [runArgs({ kind: "deps", issue: null, url: null })];
  const fingerprint = fingerprintOf({ title: "Issue 5", body: "Body of 5." });
  const tick = () => {
    const got = serveAsked();
    assert.deepEqual(
      labelCalls(got.calls),
      depsStartsIn(got.calls).map((label) => ["t1", label]),
    );
    return { out: got.out, runs: hcCalls(got.calls, "run") };
  };
  const depsFails = (): void => {
    const s = fakeState();
    for (const i of s.issues.filter((found) => found.number === 60)) {
      i.body = withStale(i.body, attempted([{ number: 5, fingerprint }], triesOf(i.body)));
    }
    for (const t of s.terminals.filter((found) => found.labels["drive-issues.role"] === "deps")) {
      t.status = { state: "done" };
    }
    saveFake(s);
  };
  assert.deepEqual(tick().runs, deps);
  depsFails();
  const closing = tick();
  assert.deepEqual(eventsOf(closing.out).closed, ["deps"]);
  assert.deepEqual(startedIssues(closing.out), [6]);
  assert.deepEqual(tick().runs, deps);
  depsFails();
  assert.deepEqual(eventsOf(tick().out).closed, ["deps"]);
  assert.deepEqual(tick().runs, []);
  const merged = fakeState();
  for (const i of merged.issues.filter((found) => found.number === 6)) {
    i.state = "CLOSED";
    i.closedAt = "2026-12-01T00:00:00Z";
  }
  for (const t of merged.terminals.filter((found) => found.address !== "t1")) {
    t.state = "finished";
  }
  saveFake(merged);
  const idle = tick();
  assert.equal(idle.out["status"], "idle");
  assert.deepEqual(idle.runs, []);
  assert.ok(
    reportOf(idle.out).includes(
      "- deps tried 2 times to judge each of these and failed: https://github.com/o/r/issues/5\n",
    ),
    reportOf(idle.out),
  );
  const edited = fakeState();
  for (const i of edited.issues.filter((found) => found.number === 5)) {
    i.body = "Rewritten.";
  }
  saveFake(edited);
  assert.deepEqual(tick().runs, deps);
});

const DEPS_STARTS = "drive-issues.deps-starts";

const depsStartsIn = (calls: readonly (readonly string[])[]): readonly string[] =>
  labelCalls(calls).flatMap((call) => call.filter((label) => label.startsWith(`${DEPS_STARTS}=`)));

const recordOf = (fingerprint: string): string =>
  renderRecord({ fingerprint, files: [], needs: [], owned: [], keptOff: [] });

const OTHER_READING = "0".repeat(64);

const OTHER_VERSION = "0.0.1";

const depsRanBy = (version: string): string =>
  renderDepsDashboard({
    login: "other",
    at: "2026-12-01T00:00:00.000Z",
    sha: "abc1234",
    version: { version, released: true },
    needs: [],
    waitsOnYou: [],
    conflicts: [],
    stale: [],
  });

const readDifferently = (terminal: Terminal = drive()): void => {
  setup({
    terminals: [terminal],
    issues: [
      plain(5, { comments: [recordOf(OTHER_READING)] }),
      ...judged([plain(6)]),
      dashboardIssue(50),
      { ...depsDashboardIssue(60), body: depsRanBy(OTHER_VERSION) },
    ],
  });
};

const issueChanged = (number: number, change: (issue: FakeIssue) => FakeIssue): void => {
  const state = fakeState();
  saveFake({
    ...state,
    issues: state.issues.map((found) => (found.number === number ? change(found) : found)),
  });
};

const depsEnds = (): void => {
  const state = fakeState();
  saveFake({
    ...state,
    terminals: state.terminals.map((t) =>
      t.labels["drive-issues.role"] === "deps" ? { ...t, status: { state: "done" } } : t,
    ),
  });
};

const depsStartsOver = (ticks: number, between: (tick: number) => void = depsEnds): number =>
  Array.from({ length: ticks }, (_, index) => {
    const { calls } = serveAsked();
    between(index);
    return hcCalls(calls, "run").filter((call) => call.includes("drive-issues.role=deps")).length;
  }).reduce((sum, starts) => sum + starts, 0);

test("deps is not started without end for a text two versions read differently", () => {
  readDifferently();
  const ticks = Array.from({ length: 8 }, () => {
    const { calls, out } = serveAsked();
    depsEnds();
    return { runs: hcCalls(calls, "run"), out };
  });
  const deps = runArgs({ kind: "deps", issue: null, url: null });
  assert.deepEqual(
    ticks.flatMap(({ runs }) => runs).filter((run) => run.at(-1) === deps.at(-1)),
    [deps, deps],
  );
  assert.deepEqual(
    ticks.flatMap(({ out }) => startedIssues(out)).filter((issue) => issue !== null),
    [6],
  );
  assert.deepEqual([...triesOf(issueNow(60)?.body ?? "")], []);
  assert.equal(issueNow(60)?.body, depsRanBy(OTHER_VERSION));
  issueChanged(6, (found) => ({ ...found, state: "CLOSED", closedAt: "2026-12-01T00:00:00Z" }));
  const merged = fakeState();
  saveFake({
    ...merged,
    terminals: merged.terminals.map((t) => (t.address === "t1" ? t : { ...t, state: "finished" })),
  });
  const idle = serveAsked();
  assert.equal(idle.out["status"], "idle");
  assert.deepEqual(hcCalls(idle.calls, "run"), []);
  const told = reportOf(idle.out);
  assert.match(told, /not judged: https:\/\/github\.com\/o\/r\/issues\/5$/mu);
  assert.ok(told.includes(OWN_VERSION) && told.includes(OTHER_VERSION), told);
  assert.doesNotMatch(told, /deps tried/u);
});

test("a text whose record goes back and forth between two versions starts deps 2 times in all", () => {
  readDifferently();
  issueChanged(5, (found) => ({ ...found, blockedBy: [6] }));
  const own = fingerprintOf({ title: "Issue 5", body: "Body of 5." });
  const flipped = (tick: number): void => {
    depsEnds();
    issueChanged(5, (found) => ({
      ...found,
      comments: [recordOf(tick % 2 === 0 ? own : OTHER_READING)],
    }));
  };
  assert.equal(depsStartsOver(12, flipped), 2);
});

test("an edit of the issue, or a count of another version of the drive, starts deps again", () => {
  readDifferently();
  assert.equal(depsStartsOver(6), 2);
  issueChanged(5, (found) => ({ ...found, body: "Rewritten." }));
  assert.equal(depsStartsOver(6), 2);
  const kept = driveLabelsNow()[DEPS_STARTS] ?? "";
  assert.ok(kept.includes(`"${OWN_VERSION}"`), kept);
  changed("t1", (t) => ({
    ...t,
    labels: { ...t.labels, [DEPS_STARTS]: kept.replace(OWN_VERSION, OTHER_VERSION) },
  }));
  assert.equal(depsStartsOver(6), 2);
});

test("a tick that wants deps and starts none counts no start", () => {
  setup({ terminals: [drive()], issues: [plain(5), plain(6)], usage: FULL });
  const held = serveAsked();
  assert.equal(held.out["status"], "held");
  assert.deepEqual(depsStartsIn(held.calls), []);
  setup({
    terminals: [drive()],
    issues: [plain(5), plain(6), dashboardIssue(50), depsDashboardIssue(60)],
    notes: [depsLock(1, 60, "other", 60_000)],
  });
  const locked = serveAsked();
  assert.deepEqual(hcCalls(locked.calls, "run"), []);
  assert.deepEqual(depsStartsIn(locked.calls), []);
  const freed = fakeState();
  saveFake({ ...freed, notes: freed.notes.filter((n) => n.id !== 1) });
  const starting = serveAsked();
  assert.equal(depsStartsIn(starting.calls).length, 1);
  const orders = starting.calls.filter(
    ([command, verb]) => command === "hc" && (verb === "label" || verb === "run"),
  );
  assert.deepEqual(
    orders
      .map((call) =>
        call[1] === "run" ? "run" : call.some((l) => l.startsWith(DEPS_STARTS)) ? "count" : "other",
      )
      .filter((kind) => kind !== "other"),
    ["count", "run"],
  );
});

test("a tick that closes its deps terminal under another run's live lock starts nothing until the lock is free", () => {
  for (const status of ["done", "blocked"] as const) {
    setup({
      terminals: [drive(), child("t2", "deps", null, true, status)],
      tabs: { "drive-issues": ["t1"], deps: ["t2"] },
      issues: [plain(5), dashboardIssue(50), depsDashboardIssue(60)],
      notes: [depsLock(1, 60, "other", 60_000)],
    });
    const got = serveAsked();
    assert.deepEqual(eventsOf(got.out).closed, ["deps"]);
    assert.deepEqual(eventsOf(got.out).superseded, []);
    assert.deepEqual(labelCalls(got.calls), []);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(
      lockNotes().map((n) => [n.id, n.login]),
      [[1, "other"]],
    );
    const freed = fakeState();
    freed.notes = freed.notes.filter((n) => n.id !== 1);
    saveFake(freed);
    const again = serveAsked();
    assert.deepEqual(hcCalls(again.calls, "run"), [
      runArgs({ kind: "deps", issue: null, url: null }),
    ]);
  }
});

test("a tick edits the dashboard body with no lock comment while another run holds deps's lock", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50), depsDashboardIssue(60)]),
    notes: [depsLock(1, 60, "other", 60_000)],
  });
  const got = serveAsked();
  assert.ok(
    ghLines(got.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/50 ")),
  );
  assert.match(issueNow(50)?.body ?? "", /^- ask: https:\/\/github\.com\/o\/r\/issues\/9 /mu);
  assert.deepEqual(
    commentWrites(got.calls).filter((line) => !line.includes("Machine: ")),
    [],
  );
  assert.equal(issueNow(60)?.body, "");
});

test("a tick after deps claims and starts runs that end with the drive, with the herdr.space label", () => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "drive-issues": ["t1"], deps: ["t2"] },
    issues: judged([plain(5), plain(6), plain(7)]),
  });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  const runs = hcCalls(got.calls, "run");
  assert.deepEqual(runs, [
    runArgs({
      kind: "run",
      issue: 5,
      url: "https://github.com/o/r/issues/5",
      skill: "annetaan:workflow",
      args: "",
    }),
    runArgs({
      kind: "run",
      issue: 6,
      url: "https://github.com/o/r/issues/6",
      skill: "annetaan:workflow",
      args: "",
    }),
  ]);
  for (const args of runs) {
    assert.deepEqual(args.slice(0, 4), ["run", "--json", "--bg", "--no-notify"]);
    assert.ok(args.includes("herdr.space=s1"));
  }
  assert.deepEqual(runs[0]?.slice(-7, -1), [
    "claude",
    "--remote-control",
    "proj: #5",
    "--session-id",
    SESSION,
    "--",
  ]);
  assert.equal(runs[0]?.at(-1), "/annetaan:workflow https://github.com/o/r/issues/5");
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t2"]]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t2"]]);
  const issues = fakeState().issues;
  for (const n of [5, 6]) {
    const found = issues.find((i) => i.number === n);
    assert.deepEqual([found?.assignees, found?.labels.includes("driving")], [[ME], true]);
  }
  assert.deepEqual(issues.find((i) => i.number === 7)?.assignees, []);
  assert.match(heartbeatOf(ME)?.body ?? "", /^Issues: #5, #6$/mu);
});
test("a tick kills and removes a finished run", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "done", Date.parse("2026-12-02T00:00:10Z"))],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" }), plain(6)]),
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).closed, ["run 5"]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t3"]]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.deepEqual(eventsOf(got.out).started, ["run 6"]);
  assert.match(
    reportOf(got.out),
    /^- Started \/annetaan:workflow on https:\/\/github\.com\/o\/r\/issues\/6 as "proj: #6" in the Claude app\.$/mu,
  );
});

const giveBackCalls = (calls: readonly (readonly string[])[]): readonly number[] => {
  const announcedAt = calls.findIndex((call) => call.join(" ").includes("\nGiving back: #5\n"));
  const commentsAt = calls.findIndex(
    (call, i) => i > announcedAt && call.join(" ").startsWith(`gh ${commentReads}`),
  );
  return [
    announcedAt,
    commentsAt,
    callAt(calls, "gh api repos/o/r/issues/5"),
    callAt(calls, "gh issue edit 5 --remove-assignee me --remove-label driving"),
  ];
};

test("a tick releases a run tab closed by hand with one edit that takes the login and driving off, and drops it from the heartbeat", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, false, null),
    ],
    tabs: { "drive-issues": ["t1"], deps: ["t2"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), 60_000)],
  });
  const got = serveAsked();
  assert.deepEqual(hcCalls(got.calls, "rm"), [
    ["rm", "--json", "t2"],
    ["rm", "--json", "t3"],
  ]);
  assert.deepEqual(eventsOf(got.out).closed, ["deps"]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  inOrder(giveBackCalls(got.calls));
  const five = issueNow(5);
  assert.deepEqual([five?.assignees, five?.labels], [[], []]);
  assert.match(ownComment(), /^Issues: none$/mu);
  assert.doesNotMatch(ownComment(), /^Giving back: /mu);
  assert.equal(heartbeatOf(ME)?.id, 1);
});
test("a tick starts workflow on a planned issue, labels it driving and never reads its body", () => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    issues: judged([plain(7, { labels: ["planned"] })]),
    tabs: { "drive-issues": ["t1"] },
  });
  const got = serveAsked();
  assert.deepEqual(hcCalls(got.calls, "run"), [
    runArgs({ kind: "run", issue: 7, url: issueUrl(7), skill: "annetaan:workflow", args: "" }),
  ]);
  assert.equal(hcCalls(got.calls, "run")[0]?.at(-1), `/annetaan:workflow ${issueUrl(7)}`);
  assert.deepEqual([issueNow(7)?.assignees, issueNow(7)?.labels], [[ME], ["planned", "driving"]]);
  assert.ok(!ghLines(got.calls).some((line) => /updatedAt body/u.test(line)));
});

test("a tick with a malformed exclude-labels stops settings and starts nothing", () => {
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  withSettings("exclude-labels: idea\nmerge-resolver: bash resolve.sh\n", () => {
    const got = serveAsked();
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "settings",
      message: stopMessage(
        "settings",
        "serve",
        ".claude/drive-issues-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]",
      ),
    });
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  });
});

const recordedAs = (found: FakeIssue, ...files: readonly FileTouch[]): FakeIssue => ({
  ...found,
  comments: [
    ...found.comments,
    renderRecord({ fingerprint: fingerprintOf(found), files, needs: [], owned: [], keptOff: [] }),
  ],
});

test("a running issue's design comment decides which issue a tick starts, until its body is edited, and again once the design is posted for the new text, and a comment of another skill does the same", () => {
  const design = "# Design\n\n## Files\n\n- `README.md`: section One\n- `src/queue.ts`: wide\n";
  const startedBeside = (
    body: string,
    designedFor: string | null,
    marker = DESIGN_COMMENT,
  ): readonly string[] => {
    const running = plain(4, { labels: ["driving"], assignees: [ME], body });
    const posted =
      designedFor === null
        ? []
        : [
            designComment(
              design,
              fingerprintOf({ title: running.title, body: designedFor }),
            ).replace(DESIGN_COMMENT, marker),
          ];
    setup({
      terminals: [drive(), child("t3", "run", 4, true, "working")],
      issues: [
        recordedAs({ ...running, comments: posted }, { path: "README.md", kind: "wide" }),
        recordedAs(plain(5), { path: "README.md", kind: "section", section: "Two" }),
        recordedAs(plain(6), { path: "src/queue.ts", kind: "wide" }),
      ],
      tabs: { "drive-issues": ["t1"] },
    });
    return eventsOf(serveAsked().out).started;
  };
  assert.deepEqual(startedBeside("Body.", null), ["run 6"]);
  assert.deepEqual(startedBeside("Body.", "Body."), ["run 5"]);
  assert.deepEqual(startedBeside("Body, edited.", "Body."), ["run 6"]);
  assert.deepEqual(startedBeside("Body, edited.", "Body, edited."), ["run 5"]);
  const other = "**[plan-x]** Touches";
  assert.deepEqual(startedBeside("Body.", "Body.", other), ["run 5"]);
  assert.deepEqual(startedBeside("Body, edited.", "Body.", other), ["run 6"]);
});

test("a tick starts an issue that shares only a file settled-files settles with a running one, and not one that shares another file too", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 4, true, "working"),
    ],
    issues: judged([plain(4, { labels: ["driving"], assignees: [ME] }), plain(5), plain(6)], {
      4: ["plugins/a/plugin.json", "src/a.ts"],
      5: ["plugins/a/plugin.json", "src/a.ts"],
      6: ["plugins/a/plugin.json"],
    }),
    tabs: { "drive-issues": ["t1"] },
  });
  withSettings("settled-files: [plugins/*/plugin.json]\n", () => {
    const got = serveAsked();
    assert.deepEqual(hcCalls(got.calls, "run"), [
      runArgs({
        kind: "run",
        issue: 6,
        url: "https://github.com/o/r/issues/6",
        skill: "annetaan:workflow",
        args: "",
      }),
    ]);
  });
});

test("a tick with a malformed settled-files stops settings and starts nothing", () => {
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  withSettings("settled-files: plugins/a/plugin.json\n", () => {
    const got = serveAsked();
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "settings",
      message: stopMessage(
        "settings",
        "serve",
        ".claude/drive-issues-settings.md: settled-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]",
      ),
    });
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  });
});

test("an idle tick prints the digest without decisions or cleanup targets", () => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "drive-issues": ["t1"], deps: ["t2"] },
    issues: judged([
      plain(5, {
        labels: ["doing"],
        prs: [{ url: "https://github.com/o/r/pull/50", isDraft: true, state: "OPEN" }],
      }),
      plain(6, { blockedBy: [9] }),
      plain(9, { labels: ["ask"] }),
    ]),
    merged: [
      {
        number: 40,
        title: "Done",
        url: "https://github.com/o/r/pull/40",
        closingIssuesReferences: [{ url: "https://github.com/o/r/issues/4" }],
      },
      {
        number: 42,
        title: "Reported",
        url: "https://github.com/o/r/pull/42",
        closingIssuesReferences: [],
      },
    ],
  });
  const before = Date.now();
  const got = serveAsked();
  assert.deepEqual(Object.keys(got.out), ["status", "report"]);
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(eventsOf(got.out), {
    started: [],
    closed: ["deps"],
    returned: [],
    superseded: [],
    cut: [],
  });
  assert.equal(
    reportOf(got.out),
    [
      "Nothing works and nothing can start.",
      "- /drive-issues:deps finished, and its tab is closed.",
      "Merged in the last 24 hours:",
      '- https://github.com/o/r/pull/40 "Done"',
      "  It closes https://github.com/o/r/issues/4",
      '- https://github.com/o/r/pull/42 "Reported"',
      "Waits on you:",
      "- https://github.com/o/r/issues/9 holds back https://github.com/o/r/issues/6",
      "  Answer it and close it.",
      "- No drive runs https://github.com/o/r/issues/5 because it is labelled doing and unassigned, assigned to you, or announced by another machine.",
      "  Its pull request https://github.com/o/r/pull/50 is open, as a draft.",
      "  Finish or close the work, or take yourself and doing off the issue to give it to the drives. When a Machine: comment on the dashboard says Taking over: with its number, another machine is taking it over: leave it, or delete that comment when its machine is gone for good.",
      "The drive goes on with a tick every 2 minutes.",
      "Dashboard: https://github.com/o/r/issues/100",
    ].join("\n"),
  );
  assert.deepEqual(
    got.calls.filter(
      ([command, noun, verb]) =>
        command === "cleanup.sh" || (command === "gh" && noun === "issue" && verb === "list"),
    ),
    [],
  );
  const merged = got.calls.filter((call) => call[0] === "gh" && call[1] === "pr");
  assert.ok(merged.length > 0);
  for (const call of merged) {
    const since = call.find((arg) => arg.startsWith("merged:>="))?.slice("merged:>=".length) ?? "";
    ranBetween(Date.parse(since), before, Date.now(), -24 * 3_600_000);
    assert.ok(call.includes("main"));
  }
  const body = issueNow(100)?.body ?? "";
  assert.match(body, /^- hold: https:\/\/github\.com\/o\/r\/issues\/9 holds back/mu);
  assert.match(body, /^- #40 Done https:\/\/github\.com\/o\/r\/pull\/40$/mu);
});
const waitsOf = (ids: readonly (readonly (string | null)[])[]) =>
  ids
    .filter((call) => call[1] === "wait")
    .map(([id, , , , parent, , timeout]) => [id, parent, timeout]);

const ENDINGS = [
  {
    ending: "ok",
    args: ["start"],
    self: "t0",
    reachable: true,
    status: 0,
    stdout: /^\{"status":"started"/u,
    stderr: /^$/u,
  },
  {
    ending: "stop",
    args: ["serve"],
    self: "t3",
    reachable: true,
    status: 0,
    stdout: /^\{"status":"stop"/u,
    stderr: /^$/u,
  },
  {
    ending: "usage error",
    args: ["start", "keep=x"],
    self: "t0",
    reachable: true,
    status: 1,
    stdout: /^$/u,
    stderr: /^usage: drive\.sh [^]*\ndrive: .+\n$/u,
  },
  {
    ending: "failure",
    args: ["start"],
    self: "t0",
    reachable: false,
    status: 1,
    stdout: /^$/u,
    stderr: /^drive: cannot tell origin's default branch: /u,
  },
] as const;

for (const { ending, args, self, reachable, status, stdout, stderr } of ENDINGS) {
  test(`drive.sh and the drive the tests call end alike: ${ending}`, () => {
    const given = (): void => {
      setup({ tabs: { main: ["t0"] }, terminals: [child("t3", "run", 5, true, "working")] });
    };
    const origin = git(work, "remote", "get-url", "origin").trim();
    if (!reachable) {
      git(work, "remote", "set-url", "origin", join(tmp, "missing.git"));
    }
    try {
      given();
      const script = started(args, self);
      assert.equal(script.status, status, script.stderr);
      assert.match(script.stdout, stdout);
      assert.match(script.stderr, stderr);
      given();
      assert.deepEqual(called(args, self), {
        status: script.status,
        stdout: script.stdout,
        stderr: script.stderr,
      });
    } finally {
      git(work, "remote", "set-url", "origin", origin);
    }
  });
}

test("serve outside the drive terminal stops not-drive", () => {
  setup({ terminals: [drive(), child("t3", "run", 5, true, "working")] });
  for (const self of [null, "t3"]) {
    const got = serveAnswered(self);
    assert.equal(got.out["status"], "stop");
    assert.equal(got.out["reason"], "not-drive");
    assert.deepEqual(hcCalls(got.calls, "wait"), []);
  }
});

const commentPatches = (calls: readonly (readonly string[])[]): number =>
  ghLines(calls).filter((line) => line.startsWith("api -X PATCH repos/o/r/issues/comments/"))
    .length;

const idleDrive = (): void => {
  setup({
    terminals: [drive()],
    issues: judged([plain(9, { labels: ["ask"] })]),
  });
};

const shownNow = (): string | undefined => driveLabelsNow()[SHOWN];

const waitingWith = (waits: HcWait | readonly HcWait[], more: Partial<FakeState> = {}): void => {
  saveFake({ ...fakeState(), waits: { t1: waits }, ...more });
};

test("serve on news runs one tick as the drive and prints a report that states what the last one stated as empty", () => {
  setup({
    terminals: [drive(), child("t3", "run", 6, true, "working")],
    tabs: { "drive-issues": ["t1"], "#6": ["t3"] },
    issues: judged([plain(6, { labels: ["driving"], assignees: [ME] })]),
  });
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  assert.match(reportOf(first.out), /^1 of 2 runs are going\.$/mu);
  waitingWith("news");
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "going", report: "" });
  assert.deepEqual(hcCalls(got.calls, "wait"), [
    ["wait", "--json", "--children", "any", "t1", "--timeout", String(POLL_SECONDS)],
  ]);
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "120"]]);
  assert.equal(commentPatches(got.calls) >= 1, true);
});

test("serve runs silent ticks while the report stays the same, each with its heartbeat", () => {
  idleDrive();
  serveAsked();
  const shown = shownNow();
  assert.ok(shown !== undefined);
  waitingWith(["timeout", "timeout", "news"]);
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "idle", report: "" });
  assert.deepEqual(waitsOf(got.ids), [
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
  ]);
  assert.equal(commentPatches(got.calls), 6);
  assert.deepEqual(usageCalls(got.calls), []);
  assert.equal(shownNow(), shown);
});

test("serve after a stop runs at once and tells a full report", () => {
  idleDrive();
  ran(["serve"]);
  waitingWith("timeout");
  withoutFrontMatter(() => {
    assert.equal(ran(["serve"]).out["reason"], "settings");
  });
  assert.equal(shownNow(), undefined);
  const got = ran(["serve"]);
  assert.equal(got.out["status"], "idle");
  assert.match(reportOf(got.out), /^Nothing works and nothing can start\.$/mu);
  assert.equal(dashboardOf(got.out), issueUrl(100));
  assert.deepEqual(hcCalls(got.calls, "wait"), []);
});

test("serve ticks at once and tells it with the dashboard while nothing was shown, and waits first after it", () => {
  idleDrive();
  const first = ran(["serve"]);
  assert.deepEqual(hcCalls(first.calls, "wait"), []);
  assert.match(reportOf(first.out), /^Nothing works and nothing can start\.$/mu);
  assert.equal(dashboardOf(first.out), issueUrl(100));
  assert.notEqual(shownNow(), undefined);
  waitingWith("news");
  const second = ran(["serve"]);
  assert.equal(hcCalls(second.calls, "wait").length, 1);
  assert.deepEqual(second.out, { status: "idle", report: "" });
});

test("a line sent to a working drive ends no wait and runs no tick", () => {
  idleDrive();
  ran(["serve"]);
  const held = Date.now() + 3_000;
  changed("t1", (t) => ({
    ...t,
    labels: { ...t.labels, [HELD]: heldLabel(held, Date.now()) },
  }));
  waitingWith("message");
  const got = ran(["serve"]);
  assert.ok(Date.now() >= held, "the line ended the wait");
  assert.deepEqual(got.out, { status: "idle", report: "" });
  assert.equal(hcCalls(got.calls, "wait").length, 1);
  assert.equal(commentPatches(got.calls), 2);
});

test("serve prints a tick with a closed entry after a timeout as that one line", () => {
  idleDrive();
  serveAsked();
  const state = fakeState();
  waitingWith("timeout", {
    terminals: [...state.terminals, child("t2", "deps", null, true, "done")],
  });
  const got = serveAnswered();
  assert.deepEqual(got.out, {
    status: "idle",
    report: "- /drive-issues:deps finished, and its tab is closed.",
  });
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "120"]]);
});

test("the first tick of a drive terminal names the dashboard, the next tick does not, and a serve with one closed run tells that line", () => {
  const working = [
    drive(),
    child("t3", "run", 6, true, "working"),
    child("t4", "run", 7, true, "working"),
  ];
  setup({
    terminals: working,
    tabs: { "drive-issues": ["t1"], "#6": ["t3"], "#7": ["t4"] },
    issues: judged([
      plain(6, { labels: ["driving"], assignees: [ME] }),
      plain(7, { labels: ["driving"], assignees: [ME] }),
    ]),
  });
  assert.equal(shownNow(), undefined);
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  assert.match(reportOf(first.out), /^Dashboard: https:\/\/github\.com\/o\/r\/issues\/100$/mu);
  changed("t1", (t) => ({ ...t, labels: { ...t.labels, [SHOWN]: "another state" } }));
  waitingWith("timeout");
  const second = serveAnswered();
  assert.equal(second.out["status"], "going");
  assert.match(reportOf(second.out), /^2 of 2 runs are going\.$/mu);
  assert.doesNotMatch(reportOf(second.out), /issues\/100/u);
  const closing = fakeState();
  saveFake({
    ...closing,
    issues: closing.issues.map((found) =>
      found.number === 6 ? { ...found, state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" } : found,
    ),
    terminals: closing.terminals.map((t) =>
      t.address === "t3"
        ? child("t3", "run", 6, true, "done", Date.parse("2026-12-02T00:00:10Z"))
        : t,
    ),
  });
  waitingWith("news");
  const got = serveAnswered();
  assert.equal(got.out["status"], "going");
  assert.equal(
    reportOf(got.out),
    "- /annetaan:workflow on https://github.com/o/r/issues/6 finished, and its tab is closed.",
  );
});

test("serve prints a tick whose digest changed in full and keeps its key", () => {
  idleDrive();
  serveAsked();
  const before = shownNow();
  waitingWith("timeout", {
    merged: [
      {
        number: 41,
        title: "New",
        url: "https://github.com/o/r/pull/41",
        closingIssuesReferences: [],
        body: "",
      },
    ],
  });
  const got = serveAnswered();
  assert.equal(got.out["status"], "idle");
  assert.match(
    reportOf(got.out),
    /^Merged in the last 24 hours:\n- https:\/\/github\.com\/o\/r\/pull\/41 "New"\n/mu,
  );
  assert.match(reportOf(got.out), /^Dashboard: https:\/\/github\.com\/o\/r\/issues\/100$/mu);
  const after = shownNow();
  assert.ok(after !== undefined && after !== before);
  assert.deepEqual(
    labelCalls(got.calls, true).filter((call) => call.some((l) => l.startsWith(`${SHOWN}=`))),
    [["t1", `${SHOWN}=${after}`]],
  );
  waitingWith("news");
  const again = serveAnswered();
  assert.deepEqual(
    labelCalls(again.calls, true).filter((call) => call.some((l) => l.startsWith(`${SHOWN}=`))),
    [],
  );
  assert.equal(shownNow(), after);
});

test("serve reads its own terminal without an identity before each wait", () => {
  idleDrive();
  waitingWith("news");
  const got = serveAnswered("t1", started);
  const at = (command: string): number => got.ids.findIndex((call) => call[1] === command);
  assert.ok(at("get") < at("wait"));
  const reads = got.ids.filter(([, command]) => command === "ls" || command === "get");
  assert.deepEqual(reads[0], [null, "get", "t1"]);
  assert.deepEqual(reads[1], ["t1", "get", "t1"]);
});

test("serve stops herdr when the drive's terminal is gone for hc wait", () => {
  setup({ terminals: [drive()], waits: { t1: "not_found" } });
  const got = serveAnswered();
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "herdr"]);
});

test("the Stops part of drive.sh --help names each stop reason once and nothing else", () => {
  const result = started(["--help"], null);
  assert.deepEqual([result.status, result.stderr], [0, ""]);
  const help = result.stdout;
  const stops = help
    .slice(help.indexOf("\nStops: ") + 1)
    .split("\n")
    .slice(1);
  const named = stops
    .filter((line) => line.trim() !== "")
    .map((line) => /^ {2}(?<reason>\S+) +(?<meaning>.+)$/u.exec(line)?.groups);
  assert.deepEqual(
    named.map((found) => found?.["reason"]),
    Object.keys(STOP_MEANINGS),
  );
  assert.deepEqual(
    named.map((found) => found?.["meaning"]),
    Object.values(STOP_MEANINGS),
  );
});

test("start and serve print only status and report", () => {
  setup({ tabs: { main: ["t0"] } });
  assert.deepEqual(Object.keys(ran(["start"], "t0").out), ["status", "report"]);
  afterDeps();
  assert.deepEqual(Object.keys(serveAsked().out), ["status", "report"]);
  waitingWith("news");
  assert.deepEqual(Object.keys(serveAnswered().out), ["status", "report"]);
});

const HELD = "drive-issues.held";
const LOCAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/u;

const usageCalls = (calls: readonly (readonly string[])[]) =>
  calls.filter((call) => call[0] === "claude" && call[1] !== "plugin");

const labelCalls = (calls: readonly (readonly string[])[], withShown = false) =>
  hcCalls(calls, "label")
    .map((call) => call.slice(2))
    .map(([address = "", ...labels]) => [
      address,
      ...labels.filter((l) => withShown || !l.startsWith(`${SHOWN}=`)),
    ])
    .filter((call) => call.length > 1);

const driveLabelsNow = (): Readonly<Record<string, string>> =>
  fakeState().terminals.find((t) => t.address === "t1")?.labels ?? {};

const afterDeps = (more: Partial<Parameters<typeof setup>[0]> = {}): void => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "drive-issues": ["t1"], deps: ["t2"] },
    issues: judged([plain(5), plain(6)]),
    ...more,
  });
};

test("a tick with room starts the planned runs after one room check with the drive's keep", () => {
  const roomAtKeep5: Usage = { used: 10, resetsIn: 3600, weekUsed: 86, weekResetsIn: 86_400 };
  afterDeps({
    terminals: [drive({}, 5), child("t2", "deps", null, true, "done")],
    usage: roomAtKeep5,
  });
  const got = serveAsked("t1", started);
  assert.equal(got.out["status"], "going");
  assert.equal(hcCalls(got.calls, "run").length, 2);
  const claude = usageCalls(got.calls);
  assert.equal(claude.length, 1);
  assert.ok(claude[0]?.join(" ").includes("--model haiku"));
  afterDeps({ usage: roomAtKeep5 });
  const atDefault = serveAsked("t1", started);
  assert.equal(atDefault.out["status"], "held");
  assert.match(reportOf(atDefault.out), /and 10% of the 7-day one unused\.$/mu);
});

const untilLine = (until: string): string =>
  `No run starts until ${until.slice(0, 10)} ${until.slice(11, 16)}.`;

test("a tick without room starts nothing and reports held with the reason and until", () => {
  afterDeps({ usage: FULL });
  const before = Date.now();
  const got = serveAsked();
  assert.deepEqual(Object.keys(got.out), ["status", "report"]);
  assert.equal(got.out["status"], "held");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  const kept = JSON.parse(driveLabelsNow()[HELD] ?? "null") as Json;
  assert.deepEqual(labelCalls(got.calls), [["t1", `${HELD}=${JSON.stringify(kept)}`]]);
  const until = String(kept["until"]);
  assert.match(until, LOCAL_ISO);
  ranBetween(Date.parse(until), before, Date.now(), (3600 + 60) * 1000);
  assert.deepEqual(
    [
      kept["reason"],
      kept["keep"],
      (kept["fiveHour"] as Json)["usedPercent"],
      (kept["sevenDay"] as Json)["usedPercent"],
    ],
    ["usage", 10, 95, 0],
  );
  assert.equal(
    reportOf(got.out),
    [
      untilLine(until),
      "The 5-hour usage window is at 95% used and the 7-day one at 0%, and the drive keeps 20% of the 5-hour window and 10% of the 7-day one unused.",
      "- /drive-issues:deps finished, and its tab is closed.",
      "Dashboard: https://github.com/o/r/issues/100",
    ].join("\n"),
  );
  assert.ok(Math.abs(Date.parse(String(kept["readAt"])) - Date.now()) < 60_000);
});

test("a tick on a plan with no 5-hour limit goes by the 7-day window alone", () => {
  const noFiveHour: Usage = { ...ROOM, used: null, weekResetsIn: 86_400 };
  afterDeps({ usage: { ...noFiveHour, weekUsed: 84 } });
  const withRoom = serveAsked();
  assert.equal(withRoom.out["status"], "going");
  assert.equal(hcCalls(withRoom.calls, "run").length, 2);
  afterDeps({ usage: { ...noFiveHour, weekUsed: 85 } });
  const over = serveAsked();
  assert.equal(over.out["status"], "held");
  assert.match(
    reportOf(over.out),
    /^The 7-day usage window is at 85% used, and the drive keeps 10% of it unused\.$/mu,
  );
  assert.doesNotMatch(reportOf(over.out), /5-hour/u);
  assert.deepEqual(hcCalls(over.calls, "run"), []);
});

test("a tick holds the deps start too when there is no room", () => {
  setup({ terminals: [drive()], issues: [plain(5), plain(6)], usage: FULL });
  const got = serveAsked();
  assert.equal(got.out["status"], "held");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(lockNotes(), []);
});

test("a tick with unreadable usage reports held unread", () => {
  afterDeps({ usage: null });
  const before = Date.now();
  const got = serveAsked();
  const after = Date.now();
  assert.equal(got.out["status"], "held");
  assert.match(reportOf(got.out), /^The usage could not be read\.$/mu);
  assert.doesNotMatch(reportOf(got.out), /%/u);
  const kept = JSON.parse(driveLabelsNow()[HELD] ?? "null") as Json;
  assert.equal(kept["reason"], "unread");
  const until = Date.parse(String(kept["until"]));
  assert.ok(
    until >= before + 600_000 - 1000 && until <= after + 600_000 + 1000,
    String(kept["until"]),
  );
  assert.match(reportOf(got.out), new RegExp(`^${untilLine(String(kept["until"]))}$`, "mu"));
  assert.deepEqual(hcCalls(got.calls, "run"), []);
});

test("a tick with room removes the held label", () => {
  afterDeps({
    terminals: [
      drive({ [HELD]: heldLabel(Date.now() - 60_000, Date.now() - 60_000) }),
      child("t2", "deps", null, true, "done"),
    ],
  });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(labelCalls(got.calls), [["t1", `${HELD}=`]]);
  assert.equal(driveLabelsNow()[HELD], undefined);
  assert.equal(hcCalls(got.calls, "run").length, 2);
});

const heldLabel = (untilMs: number, readAtMs: number): string =>
  JSON.stringify({
    reason: "usage",
    keep: 10,
    until: new Date(untilMs).toISOString(),
    readAt: new Date(readAtMs).toISOString(),
    fiveHour: { usedPercent: 95, resetsAt: "2026-12-18T05:00:00.000Z" },
    sevenDay: { usedPercent: 40, resetsAt: "2026-12-20T00:00:00.000Z" },
  });

test("a tick reports a held line younger than 10 minutes as kept, and reads the usage again once it is 10 minutes old", () => {
  const until = Date.now() + 3_600_000;
  const label = heldLabel(until, Date.now() - 60_000);
  afterDeps({
    terminals: [drive({ [HELD]: label }), child("t2", "deps", null, true, "done")],
    usage: FULL,
  });
  const kept = serveAsked();
  assert.deepEqual(usageCalls(kept.calls), []);
  assert.deepEqual(hcCalls(kept.calls, "run"), []);
  const line = JSON.parse(label) as Json;
  assert.equal(kept.out["status"], "held");
  assert.match(reportOf(kept.out), new RegExp(`^${untilLine(String(line["until"]))}$`, "mu"));
  assert.match(
    reportOf(kept.out),
    /^The 5-hour usage window is at 95% used and the 7-day one at 40%, and the drive keeps 20% of the 5-hour window and 10% of the 7-day one unused\.$/mu,
  );
  assert.deepEqual(labelCalls(kept.calls), []);
  assert.equal(driveLabelsNow()[HELD], label);
  afterDeps({
    terminals: [
      drive({ [HELD]: heldLabel(until, Date.now() - 10 * 60_000) }),
      child("t2", "deps", null, true, "done"),
    ],
    usage: FULL,
  });
  const read = serveAsked();
  assert.equal(usageCalls(read.calls).length, 1);
  assert.equal(read.out["status"], "held");
  const readAt = Date.parse(
    String((JSON.parse(driveLabelsNow()[HELD] ?? "null") as Json)["readAt"]),
  );
  assert.ok(Math.abs(readAt - Date.now()) < 60_000, `readAt ${readAt}`);
});

test("start keep=<n> on a live held drive removes the held label", () => {
  setup({
    tabs: { main: ["t0"], "drive-issues": ["t1"] },
    terminals: [drive({ [HELD]: heldLabel(Date.now() + 3_600_000, Date.now()) })],
  });
  ran(["start", "keep=20"], "t0");
  assert.equal(driveLabelsNow()[HELD], undefined);
  assert.equal(driveLabelsNow()["drive-issues.keep"], "20");
});

const nothingToStart = (more: Readonly<Record<string, string>> = {}): void => {
  setup({
    terminals: [drive(more), child("t2", "deps", null, true, "done")],
    tabs: { "drive-issues": ["t1"], deps: ["t2"] },
    issues: judged([plain(9, { labels: ["ask"] })]),
  });
};

test("an idle tick removes a held label with a future time", () => {
  nothingToStart({ [HELD]: heldLabel(Date.now() + 3_600_000, Date.now()) });
  const got = serveAsked();
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(labelCalls(got.calls), [["t1", `${HELD}=`]]);
  assert.equal(driveLabelsNow()[HELD], undefined);
  waitingWith(["timeout", "news"]);
  const waited = serveAnswered();
  assert.deepEqual(waited.out, { status: "idle", report: "" });
  assert.deepEqual(waitsOf(waited.ids), [
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
  ]);
});

test("a held tick still closes finished runs and lists going ones", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "done", Date.parse("2026-12-02T00:00:10Z")),
      child("t4", "run", 6, true, "working"),
    ],
    tabs: { "drive-issues": ["t1"], deps: ["t2"], "#5": ["t3"], "#6": ["t4"] },
    issues: judged([
      plain(5, { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" }),
      plain(6, { labels: ["driving"], assignees: [ME] }),
      plain(7),
    ]),
    usage: FULL,
  });
  const got = serveAsked();
  assert.equal(got.out["status"], "held");
  assert.deepEqual(eventsOf(got.out).closed, ["deps", "run 5"]);
  assert.match(reportOf(got.out), /^The runs going go on\.$/mu);
  assert.deepEqual(hcCalls(got.calls, "kill"), [
    ["kill", "--json", "t2"],
    ["kill", "--json", "t3"],
  ]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
});

test("a tick with nothing to start checks no usage and goes idle with the digest", () => {
  nothingToStart();
  const got = serveAsked();
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(Object.keys(got.out), ["status", "report"]);
  assert.match(reportOf(got.out), /^Nothing waits on you\.$/mu);
  assert.deepEqual(usageCalls(got.calls), []);
  assert.deepEqual(labelCalls(got.calls), []);
});

const keptOf = (out: Json): string =>
  /(?<keep>[0-9]+)% of the 7-day/u.exec(reportOf(out))?.groups?.["keep"] ?? "";

const runsOf = (out: Json): string =>
  /with (?<runs>[0-9]+) runs at once/u.exec(reportOf(out))?.groups?.["runs"] ?? "";

test("start keep=<n> labels the new drive and prints keep", () => {
  setup({ tabs: { main: ["t0"] } });
  const got = ran(["start", "keep=5"], "t0");
  assert.equal(keptOf(got.out), "5");
  assert.deepEqual(hcCalls(got.calls, "label"), [
    ["label", "--json", "t9", ...openedLabels(2, 5, plugin)],
  ]);
  assert.ok(openedLabels(2, 5, plugin).includes("drive-issues.keep=5"));
  setup({ tabs: { main: ["t0"] } });
  const both = ran(["start", "keep=0", "runs=3"], "t0");
  assert.deepEqual([runsOf(both.out), keptOf(both.out)], ["3", "0"]);
  setup({ tabs: { main: ["t0"] } });
  assert.equal(keptOf(ran(["start"], "t0").out), "10");
});

test("start keep=<n> on a running drive relabels its keep", () => {
  setup({
    tabs: { main: ["t0"], "drive-issues": ["t1"] },
    terminals: [drive()],
    issues: judged([plain(5), plain(6)]),
    usage: FULL,
  });
  const got = ran(["start", "keep=20"], "t0");
  assert.equal(got.out["status"], "running");
  assert.deepEqual([runsOf(got.out), keptOf(got.out)], ["2", "20"]);
  assert.match(reportOf(got.out), /in terminal t1 of the space "proj"/u);
  assert.deepEqual(labelCalls(got.calls), [["t1", "drive-issues.keep=20", `${HELD}=`]]);
  assert.equal(keptOf(ran(["start"], "t0").out), "20");
  const tick = serveAsked();
  assert.equal(tick.out["status"], "held");
  assert.match(reportOf(tick.out), /and 20% of the 7-day one unused\.$/mu);
});

test("start rejects a value out of range, a repeated argument and any other word", () => {
  setup({ tabs: { main: ["t0"] } });
  for (const args of [
    ["keep=101"],
    ["keep=-1"],
    ["keep=x"],
    ["keep="],
    ["keep=5", "keep=6"],
    ["runs=0"],
    ["runs=2", "runs=3"],
    ["runs=2", "keep"],
    ["3"],
  ]) {
    const result = started(["start", ...args], "t0");
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /^drive: .*runs=<n>.*keep=<n>/mu, args.join(" "));
  }
});

test("serve with a held time a few seconds ahead and no runs prints the tick at that time", () => {
  const held = Date.now() + 3_000;
  setup({ terminals: [drive({ [HELD]: heldLabel(held, Date.now()) })] });
  serveAsked();
  saveFake({
    ...fakeState(),
    terminals: [drive({ [HELD]: heldLabel(held, Date.now()), [SHOWN]: shownNow() ?? "" })],
    waits: { t1: "empty" },
  });
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "idle", report: "" });
  assert.ok(Date.now() >= held, "wait returned before the held time");
});

test("serve with a held time already past runs the tick at once", () => {
  setup({
    terminals: [
      drive({ [HELD]: heldLabel(Date.now() - 60_000, Date.now() - 120_000) }),
      child("t3", "run", 6, true, "working"),
    ],
    tabs: { "drive-issues": ["t1"], "#6": ["t3"] },
    issues: judged([plain(6, { labels: ["driving"], assignees: [ME] })]),
    waits: { t1: "timeout" },
  });
  const got = serveAnswered();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(hcCalls(got.calls, "wait"), []);
});

test("serve stays silent at the retry time of an unread hold whose report is unchanged", () => {
  afterDeps({ usage: null });
  const first = serveAsked();
  assert.equal(first.out["status"], "held");
  assert.match(reportOf(first.out), /^The usage could not be read\.$/mu);
  const line = JSON.parse(driveLabelsNow()[HELD] ?? "null") as Json;
  const retry = JSON.stringify({
    ...line,
    until: new Date(Date.now() - 1_000).toISOString(),
    readAt: new Date(Date.now() - 600_000).toISOString(),
  });
  const state = fakeState();
  saveFake({
    ...state,
    terminals: state.terminals.map((t) =>
      t.address === "t1" ? { ...t, labels: { ...t.labels, [HELD]: retry } } : t,
    ),
    waits: { t1: ["timeout", "news"] },
  });
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "held", report: "" });
  assert.equal(usageCalls(got.calls).length >= 1, true);
});

const writesTo = (calls: readonly (readonly string[])[], n: number): readonly string[] =>
  ghLines(calls).filter(
    (line) =>
      line.startsWith(`issue edit ${n} `) ||
      line.startsWith(`api repos/o/r/issues/${n}/comments -f`) ||
      line.startsWith("label create ask "),
  );

const callAt = (calls: readonly (readonly string[])[], line: string, from = 0): number =>
  calls.findIndex((call, i) => i >= from && call.join(" ") === line);

const inOrder = (at: readonly number[]): void => {
  assert.ok(!at.includes(-1), at.join(", "));
  assert.deepEqual(
    at,
    at.toSorted((a, b) => a - b),
  );
};

test("a tick claims before opening a tab, ends the claim with driving, and opens no tab when another login wins the claim", () => {
  afterDeps({ rivals: { 5: "rival" } });
  const got = serveAsked();
  assert.deepEqual(hcCalls(got.calls, "run"), [
    runArgs({
      kind: "run",
      issue: 6,
      url: "https://github.com/o/r/issues/6",
      skill: "annetaan:workflow",
      args: "",
    }),
  ]);
  const lines = ghLines(got.calls);
  const assigned = callAt(got.calls, "gh issue edit 6 --add-assignee me");
  inOrder([
    callAt(got.calls, "gh api repos/o/r/issues/6"),
    assigned,
    callAt(got.calls, "gh api repos/o/r/issues/6", assigned),
    callAt(got.calls, "gh issue edit 6 --add-label driving"),
    got.calls.findIndex((call) => call[0] === "hc" && call[1] === "run"),
  ]);
  assert.deepEqual(writesTo(got.calls, 5), [
    "issue edit 5 --add-assignee me",
    "issue edit 5 --remove-assignee me",
  ]);
  assert.ok(lines.some((line) => line.startsWith("api --paginate repos/o/r/issues/5/timeline")));
  assert.deepEqual(startedIssues(got.out), [6]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["rival"], []]);
  assert.match(heartbeatOf(ME)?.body ?? "", /^Issues: #6$/mu);
});

const STALE_AGO = 20 * 60_000;

test("a tick takes over an issue of a stale heartbeat by removing the dead assignee", () => {
  afterDeps({
    issues: judged([
      plain(5, { assignees: ["dead"], labels: ["driving"] }),
      plain(6, { assignees: ["alive"], labels: ["driving"] }),
      dashboardIssue(50),
    ]),
    notes: [
      note(1, 50, "dead", heartbeatBody("dead", [5]), STALE_AGO),
      note(2, 50, "alive", heartbeatBody("alive", [6], { free: 0 }), 60_000),
    ],
  });
  const got = serveAsked();
  const lines = ghLines(got.calls);
  assert.ok(lines.indexOf("issue edit 5 --remove-assignee dead") !== -1);
  assert.ok(
    lines.indexOf("issue edit 5 --remove-assignee dead") <
      lines.indexOf("issue edit 5 --add-assignee me"),
  );
  assert.deepEqual(hcCalls(got.calls, "run"), [
    runArgs({
      kind: "run",
      issue: 5,
      url: "https://github.com/o/r/issues/5",
      skill: "annetaan:workflow",
      args: "",
    }),
  ]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
  assert.deepEqual(writesTo(got.calls, 6), []);
});

test("a tick starts an issue labelled driving, assigned to the own login, that the own machine comment does not list", () => {
  afterDeps({
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, []), STALE_AGO)],
  });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.deepEqual(takenOf(got.out), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
  assert.match(ownComment(), /^Issues: #5$/mu);
});

test("a tick takes over an issue labelled driving that its silent machine's comment does not list", () => {
  afterDeps({
    issues: judged([plain(5, { assignees: ["dead"], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(2, 50, "dead", heartbeatBody("dead", []), STALE_AGO)],
  });
  const got = serveAsked();
  const lines = ghLines(got.calls);
  inOrder([
    lines.findIndex((line) => line.includes("\nTaking over: #5 from dead\n")),
    lines.indexOf("issue edit 5 --remove-assignee dead"),
    lines.indexOf("issue edit 5 --add-assignee me"),
  ]);
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
});

test("a tick writes nothing on an orphan the fresh read no longer shows, and opens no tab", () => {
  const changes: readonly Partial<FakeIssue>[] = [
    { assignees: [] },
    { labels: [] },
    { labels: ["driving", "ask"] },
    { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" },
  ];
  for (const change of changes) {
    const held = { assignees: [ME], labels: ["driving"] };
    setup({
      terminals: [drive(), child("t3", "run", 6, false, null)],
      issues: judged([plain(5, held), plain(6, held), dashboardIssue(50)]),
      notes: [note(1, 50, ME, heartbeatBody(ME, [5, 6]), STALE_AGO)],
      replies: {
        "Giving back: #6": { login: ME, wakes: false, issue: { number: 5, ...change } },
      },
    });
    const got = serveAsked();
    const what = JSON.stringify(change);
    assert.notEqual(callAt(got.calls, "gh api repos/o/r/issues/5"), -1, what);
    assert.deepEqual(writesTo(got.calls, 5), [], what);
    assert.deepEqual(hcCalls(got.calls, "run"), [], what);
    assert.deepEqual(eventsOf(got.out).started, [], what);
  }
});

test("a tick leaves an own orphan waiting in a held tick and starts it in the next one with room", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO)],
    usage: FULL,
  });
  const got = serveAsked();
  assert.equal(got.out["status"], "held");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  const body = heartbeatOf(ME)?.body ?? "";
  assert.match(body, /^Issues: none$/mu);
  assert.match(body, /^Runs: 0 going, held until /mu);
  assert.ok(
    ghLines(got.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/comments/1 ")),
  );
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO)],
  });
  const going = serveAsked();
  assert.deepEqual(hcCalls(going.calls, "run"), [
    runArgs({
      kind: "run",
      issue: 5,
      url: "https://github.com/o/r/issues/5",
      skill: "annetaan:workflow",
      args: "",
    }),
  ]);
});

test("a tick returns a stopped run with a comment, ask, and no assignee or driving, then removes its tab", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      {
        ...child("t3", "run", 5, true, "blocked"),
        screen: "\u001b[1mDo you want to proceed?\u001b[0m\n",
      },
    ],
    tabs: { "drive-issues": ["t1"], deps: ["t2"], "#5": ["t3"] },
    issues: judged([
      plain(5, {
        assignees: [ME],
        labels: ["driving"],
        prs: [{ url: "https://github.com/o/r/pull/50", isDraft: true, state: "OPEN" }],
      }),
      dashboardIssue(50),
    ]),
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).returned, ["the run asked a question 5"]);
  const posted = fakeState().notes.filter((n) => n.issue === 5);
  assert.equal(posted.length, 1);
  const body = posted[0]?.body ?? "";
  assert.ok(body.startsWith("**[drive]** Returned: the run stopped."));
  assert.match(body, /^- https:\/\/github\.com\/o\/r\/pull\/50 \(draft\)$/mu);
  assert.doesNotMatch(body, /Do you want to proceed/u);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["ask"]]);
  const [announcedAt = -1, commentsAt = -1, issueAt = -1, editAt = -1] = giveBackCalls(got.calls);
  inOrder([
    announcedAt,
    commentsAt,
    issueAt,
    got.calls.findIndex((call) =>
      call.join(" ").startsWith("gh api repos/o/r/issues/5/comments -f"),
    ),
    callAt(got.calls, "gh issue edit 5 --add-label ask"),
    editAt,
  ]);
  assert.equal(
    got.calls.filter((call) => call.join(" ") === "gh api repos/o/r/issues/5").length,
    1,
  );
  assert.deepEqual(hcCalls(got.calls, "read"), []);
  assert.deepEqual(hcCalls(got.calls, "kill"), [
    ["kill", "--json", "t2"],
    ["kill", "--json", "t3"],
  ]);
  assert.ok(hcCalls(got.calls, "rm").some((call) => call[2] === "t3"));
  assert.match(ownComment(), /^Issues: none$/mu);
  assert.doesNotMatch(ownComment(), /^Giving back: /mu);
});

const returnedBody = (
  stopped: Terminal,
  notes: readonly Note[] = [],
): { readonly body: string; readonly reads: number } => {
  setup({
    terminals: [drive(), stopped],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes,
  });
  const got = serveAsked();
  const posted = fakeState().notes.filter((n) => n.issue === 5 && n.body.startsWith(RETURN));
  assert.equal(posted.length, 1);
  return { body: posted[0]?.body ?? "", reads: hcCalls(got.calls, "read").length };
};

const STATES = {
  asks: { state: "blocked", kind: "permission" },
  error: { state: "error" },
  ended: { state: "done" },
  exited: null,
} as const;

test("a return comment holds nothing of the terminal", () => {
  const seen = "answer: どうしますか /Users/someone/private";
  const sentences = {
    asks: "It waits on a permission for a command or a tool.",
    error: "It hit an error.",
    ended: "It ended without merging.",
    exited: "Claude Code exited while the issue was still open.",
  };
  for (const outcome of ["asks", "error", "ended", "exited"] as const) {
    const status = STATES[outcome];
    const { body, reads } = returnedBody({
      ...child("t3", "run", 5, status !== null, null),
      status: status === null ? null : { ...status, msg: seen },
      screen: `\u001b[1m${seen}\u001b[0m\n`,
      argv: ["claude", "--session-id", SESSION, "--", "/annetaan:workflow https://x/5"],
    });
    assert.deepEqual(body.split("\n\n").slice(0, 3), [
      "**[drive]** Returned: the run stopped.",
      sentences[outcome],
      `To open the run's session, run \`claude --resume ${SESSION}\` in this repository's clone on the machine that ran it.`,
    ]);
    assert.doesNotMatch(body, /どうしますか|\/Users\/someone\/private/u, outcome);
    assert.equal(reads, 0, outcome);
  }
});

const stopNote = (id: number, agoMs: number, login = ME, before = ""): Note =>
  note(id, 5, login, `${before}**[stopped]**\n\n### Which store?\n\n- Redis\n`, agoMs);

const askedRun = (): Terminal => ({
  ...stoppedAgo("t3", 5),
  status: { state: "blocked", kind: "question" },
});

test("a return comment links the stopped comment newer than the run", () => {
  assert.equal(existsSync(join(work, ".claude/worktrees")), false);
  for (const status of [
    { state: "blocked", kind: "question" },
    { state: "done" },
    { state: "error" },
  ]) {
    const { body } = returnedBody({ ...askedRun(), status }, [
      stopNote(7, 120_000),
      stopNote(8, 60_000),
      note(9, 5, ME, "Fine.", 30_000),
    ]);
    assert.match(body, /^Details: https:\/\/github\.com\/o\/r\/issues\/5#issuecomment-8$/mu);
    assert.doesNotMatch(body, /issuecomment-7|Which store|posted no question/u);
  }
});

test("a return with no stopped comment links none", () => {
  const cases: readonly (readonly [string, readonly Note[]])[] = [
    ["none", []],
    ["older than the run", [stopNote(7, 3_600_000)]],
    ["of another login", [stopNote(7, 60_000, "rival")]],
    ["quoted further down", [stopNote(7, 60_000, ME, "I saw this:\n\n")]],
  ];
  for (const [name, notes] of cases) {
    const { body } = returnedBody(askedRun(), notes);
    assert.doesNotMatch(body, /Details:|issuecomment/u, name);
    assert.match(body, /The run posted no question on the issue: ask the session/u, name);
  }
});

test("a tick reports a stopped run as superseded and writes nothing when another login won its issue first", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "blocked"),
    ],
    tabs: { "drive-issues": ["t1"], deps: ["t2"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: ["rival", ME], labels: ["driving"] })]),
    timeline: {
      5: [
        { id: 1, created_at: "2026-12-01T00:00:00Z", login: "rival" },
        { id: 2, created_at: "2026-12-01T00:00:01Z", login: ME },
      ],
    },
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).returned, []);
  assert.deepEqual(eventsOf(got.out).superseded, ["5"]);
  assert.deepEqual(writesTo(got.calls, 5), ["issue edit 5 --remove-assignee me"]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["rival"], ["driving"]]);
  assert.deepEqual(
    fakeState().notes.filter((n) => n.issue === 5),
    [],
  );
  assert.ok(hcCalls(got.calls, "rm").some((call) => call[2] === "t3"));
});

test("a tick shows an issue whose claim was cut short after its assignment, with its pull requests", () => {
  const url = "https://github.com/o/r/pull/9";
  for (const labels of [[], ["planned"]]) {
    setup({
      terminals: [drive()],
      issues: judged([plain(5, { labels, prs: [{ url, isDraft: true, state: "OPEN" }] })]),
      failsOnce: ["issue edit 5 --add-label driving", "issue edit 5 --remove-assignee me"],
    });
    assert.match(
      reportOf(serveAsked().out),
      /^- Could not start a run on \S+\/5 this time, .*HTTP 502.*; taking the claim back failed too: .*HTTP 502/mu,
    );
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], labels]);
    const got = serveAsked();
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(takenOf(got.out), [`${issueUrl(5)} ${url} open draft`]);
  }
});

test("a tick leaves an interrupted return alone and starts it once ask is gone", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving", "ask"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO)],
  });
  const waiting = serveAsked();
  assert.deepEqual(hcCalls(waiting.calls, "run"), []);
  assert.deepEqual(writesTo(waiting.calls, 5), []);
  assert.match(ownComment(), /^Issues: none$/mu);
  const answered = fakeState();
  saveFake({
    ...answered,
    issues: answered.issues.map((i) => (i.number === 5 ? { ...i, labels: ["driving"] } : i)),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.match(ownComment(), /^Issues: #5$/mu);
});

test("a tick kills a superseded run and writes nothing to GitHub", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "working"),
    ],
    tabs: { "drive-issues": ["t1"], deps: ["t2"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: ["rival"], labels: ["driving"] })]),
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).superseded, ["5"]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [
    ["kill", "--json", "t2"],
    ["kill", "--json", "t3"],
  ]);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.ok(!ghLines(got.calls).includes("api repos/o/r/issues/5"));
  assert.deepEqual(hcCalls(got.calls, "run"), []);
});

test("a tick writes the dashboard body while no slot is free", () => {
  setup({
    terminals: [
      drive(),
      child("t3", "run", 5, true, "working"),
      child("t4", "run", 6, true, "working"),
    ],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"], "#6": ["t4"] },
    issues: judged([
      plain(5, { assignees: [ME], labels: ["driving"] }),
      plain(6, { assignees: [ME], labels: ["driving"] }),
      plain(7, { labels: ["planned"] }),
      dashboardIssue(50),
    ]),
  });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  const body = issueNow(50)?.body ?? "";
  assert.doesNotMatch(body, /planned|issues\/7/u);
  assert.match(body, /^- #5 Issue 5 \(`me`\)$/mu);
  assert.deepEqual(lockNotes(), []);
  assert.match(heartbeatOf(ME)?.body ?? "", /^Runs: 2 going, 0 of 2 free$/mu);
});

const OWN_VERSION = `${
  (
    JSON.parse(readFileSync(join(plugin, ".claude-plugin/plugin.json"), "utf8")) as {
      readonly version: string;
    }
  ).version
} (working tree)`;

const versionsIn = (dashboard: number): readonly string[] => {
  const body = issueNow(dashboard)?.body ?? "";
  return body
    .slice(body.indexOf("## Drives"))
    .split("\n")
    .filter((line) => line.startsWith("- "));
};

test("the first tick writes its plugin version into the heartbeat it creates and into the dashboard, and the next tick edits no body", () => {
  afterDeps({ issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50)]) });
  serveAsked();
  assert.ok(ownComment().split("\n").includes(`Version: ${OWN_VERSION}`), ownComment());
  assert.deepEqual(versionsIn(50), [`- \`${ME}\`: ${OWN_VERSION}`]);
  const second = serveAsked();
  assert.ok(
    !ghLines(second.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/50 ")),
  );
});

test("the dashboard shows the version each heartbeat names, unknown without one, and its own in place of an older one", () => {
  const older = heartbeatBody("older", []).replace("Version: 0.1.0\n", "");
  afterDeps({
    issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50)]),
    notes: [
      note(1, 50, "gone", heartbeatBody("gone", []), 60 * 60_000),
      note(2, 50, ME, heartbeatBody(ME, []), 60_000),
      note(3, 50, "older", older, 60_000),
    ],
  });
  serveAsked();
  assert.deepEqual(versionsIn(50), [
    "- `gone`: 0.1.0, silent",
    `- \`${ME}\`: ${OWN_VERSION}`,
    "- `older`: unknown",
  ]);
  assert.ok(ownComment().split("\n").includes(`Version: ${OWN_VERSION}`), ownComment());
});

test("a tick edits the dashboard body only when it changed", () => {
  afterDeps({ issues: judged([plain(9, { labels: ["ask"] })]) });
  const first = serveAsked();
  assert.ok(
    ghLines(first.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/100 ")),
  );
  const second = serveAsked();
  assert.equal(second.out["status"], "idle");
  assert.ok(
    !ghLines(second.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/100 ")),
  );
  assert.deepEqual(lockNotes(), []);
});

test("a tick goes on with the dashboard it just created while the issue list does not show it yet", () => {
  afterDeps({ unlisted: [100] });
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  assert.equal(dashboardOf(first.out), issueUrl(100));
  saveFake({ ...fakeState(), unlisted: [] });
  const second = serveAsked();
  assert.equal(dashboardOf(second.out), issueUrl(100));
  assert.ok(
    ghLines(second.calls).some((line) =>
      line.startsWith("api --paginate repos/o/r/issues/100/comments"),
    ),
  );
  const created = ghLines([...first.calls, ...second.calls]).filter(
    (line) => line.startsWith("issue create") && line.includes("--label drive-dashboard"),
  );
  assert.equal(created.length, 1);
});

test("a tick closes the dashboard it just created when another machine created a lower one meanwhile", () => {
  afterDeps({ unlisted: [100], rivalDashboard: dashboardIssue(99) });
  const got = serveAsked();
  assert.equal(dashboardOf(got.out), issueUrl(99));
  assert.equal(issueNow(99)?.state, "OPEN");
  assert.equal(issueNow(100)?.state, "CLOSED");
});

test("a tick reopens a closed dashboard and closes a duplicate", () => {
  afterDeps({
    issues: judged([
      plain(9, { labels: ["ask"] }),
      dashboardIssue(52, { state: "CLOSED" }),
      dashboardIssue(51, { state: "CLOSED" }),
      queueIssue(70),
    ]),
  });
  const reopened = serveAsked();
  assert.ok(ghLines(reopened.calls).includes("issue reopen 51"));
  assert.ok(!ghLines(reopened.calls).some((line) => line.startsWith("issue create")));
  assert.equal(dashboardOf(reopened.out), issueUrl(51));
  afterDeps({
    issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(61), dashboardIssue(60)]),
  });
  const closed = serveAsked();
  assert.ok(
    ghLines(closed.calls).includes(
      "issue close 61 --reason not planned --comment **[drive]** Closed as a duplicate of #60.",
    ),
  );
  assert.equal(issueNow(61)?.state, "CLOSED");
  assert.equal(issueNow(60)?.state, "OPEN");
  assert.equal(dashboardOf(closed.out), issueUrl(60));
});

test("start removes the ended run terminals of an earlier drive", () => {
  setup({
    tabs: { main: ["t0"] },
    terminals: [
      { ...drive(), agent: null },
      child("t2", "deps", null, false, null),
      child("t3", "run", 5, false, null),
      child("t4", "run", 6, true, "working"),
      {
        ...child("t5", "run", 7, false, null),
        labels: {
          ...child("t5", "run", 7, false, null).labels,
          "drive-issues.clone": "/elsewhere",
        },
      },
    ],
  });
  const got = ran(["start"], "t0");
  assert.equal(got.out["status"], "restarted");
  assert.deepEqual(hcCalls(got.calls, "rm"), [
    ["rm", "--json", "t3"],
    ["rm", "--json", "t2"],
  ]);
  const killAt = got.calls.findIndex((call) => call.join(" ") === "hc kill --json t1");
  const rmAt = got.calls.findIndex((call) => call[0] === "hc" && call[1] === "rm");
  const tabAt = got.calls.findIndex((call) => call[2] === "tab.new");
  assert.ok(killAt < rmAt && rmAt < tabAt);
  assert.deepEqual(
    fakeState()
      .terminals.map((t) => t.address)
      .toSorted(),
    ["t1", "t4", "t5", "t9"],
  );
});

const SIXTY_USED: Usage = { used: 10, resetsIn: 3600, weekUsed: 60, weekResetsIn: 86_400 };

const usedNow = (usedPercent: number, agoMs = 60_000): Weekly => ({
  usedPercent,
  resetsAtMs: Date.now() + 86_400_000,
  keep: 10,
  readAtMs: Date.now() - agoMs,
});

const withMembers = (
  notes: readonly Note[],
  more: Partial<Parameters<typeof setup>[0]> = {},
): void => {
  afterDeps({
    issues: judged([plain(5), plain(6), dashboardIssue(50)]),
    usage: SIXTY_USED,
    notes,
    ...more,
  });
};

const member = (login: string, more: Partial<HeartbeatInput> = {}): Note =>
  note(2, 50, login, heartbeatBody(login, [], more), 60_000);

const ownNote = (runs: readonly number[], more: Partial<HeartbeatInput> = {}): Note =>
  note(1, 50, ME, heartbeatBody(ME, runs, more), 60_000);

const issueUrl = (n: number): string => `https://github.com/o/r/issues/${n}`;

const startedIssues = (out: Json): readonly (number | null)[] =>
  eventsOf(out).started.map((s) => {
    const issue = s.split(" ")[1];
    return issue === undefined ? null : Number(issue);
  });

const ownComment = (): string => heartbeatOf(ME)?.body ?? "";

const READ_SIXTY = /^Weekly: spare \d+\.\d{2}%\/h, used 60%, resets \S+Z, keep 10 \(read \S+Z\)$/mu;

test("a tick leaves every issue to the member with more to spare, writes its reading and reports waiting without a digest", () => {
  withMembers([member("rival", { weekly: usedNow(30) })]);
  const got = serveAsked();
  assert.deepEqual(got.out, {
    status: "waiting",
    report: [
      "This drive has room for a run but started nothing: every issue it could start is left to another member.",
      "- /drive-issues:deps finished, and its tab is closed.",
      `- Left ${issueUrl(5)} to the member "rival", who has more weekly usage to spare.`,
      `- Left ${issueUrl(6)} to the member "rival", who has more weekly usage to spare.`,
      `Dashboard: ${issueUrl(50)}`,
    ].join("\n"),
  });
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.equal(usageCalls(got.calls).length, 1);
  assert.ok(!ghLines(got.calls).some((line) => line.includes("--label decision")));
  assert.match(ownComment(), READ_SIXTY);
  assert.match(ownComment(), /^Left to others: #5 \(since [^)]+\), #6 \(since [^)]+\)$/mu);
  assert.match(ownComment(), /^Runs: 0 going, 2 of 2 free$/mu);
  const first = /^Left to others: .*$/mu.exec(ownComment())?.[0];
  serveAsked();
  assert.equal(/^Left to others: .*$/mu.exec(ownComment())?.[0], first);
});

test("a tick starts the issues dealt to it and leaves the rest to the other member", () => {
  withMembers([member("rival", { weekly: usedNow(80) })], {
    issues: judged([plain(5), plain(6), plain(7), dashboardIssue(50)]),
  });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(startedIssues(got.out), [5, 6]);
  assert.deepEqual(leftOf(got.out), ['7 "rival"']);
  assert.match(ownComment(), /^Issues: #5, #6$/mu);
  assert.match(ownComment(), /^Left to others: #7 \(since [^)]+\)$/mu);
  assert.deepEqual(issueNow(7)?.assignees, []);
});

test("a tick refreshes its reading while another machine runs deps", () => {
  const depsElsewhere = (own: Partial<HeartbeatInput>, usage: Usage): void => {
    setup({
      terminals: [drive()],
      issues: [plain(5), dashboardIssue(50), depsDashboardIssue(60)],
      notes: [depsLock(3, 60, "rival", 60_000), ownNote([], own)],
      usage,
    });
  };
  depsElsewhere({ weekly: usedNow(20, 11 * 60_000) }, SIXTY_USED);
  const refreshed = serveAsked();
  assert.equal(refreshed.out["status"], "idle");
  assert.equal(usageCalls(refreshed.calls).length, 1);
  assert.match(ownComment(), READ_SIXTY);
  const again = serveAsked();
  assert.deepEqual(usageCalls(again.calls), []);
  assert.match(ownComment(), READ_SIXTY);
  depsElsewhere({}, FULL);
  const over = serveAsked();
  assert.equal(over.out["status"], "idle");
  assert.deepEqual(labelCalls(over.calls), []);
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
  assert.match(ownComment(), /^Weekly: spare \d+\.\d{2}%\/h, used 0%, /mu);
  const held = serveAsked();
  assert.deepEqual(usageCalls(held.calls), []);
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
});

test("an idle tick keeps the held time that is still ahead in the machine comment", () => {
  const heldAt = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/u, "+00:00");
  const idleWith = (heldUntil: string): string => {
    withMembers([ownNote([], { heldUntil, weekly: usedNow(95) })], {
      issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50)]),
    });
    const got = serveAsked();
    assert.equal(got.out["status"], "idle");
    assert.deepEqual(usageCalls(got.calls), []);
    assert.match(ownComment(), /^Weekly: spare -\d+\.\d{2}%\/h, used 95%, /mu);
    return ownComment();
  };
  const ahead = heldAt(Date.now() + 3_600_000);
  assert.ok(idleWith(ahead).split("\n").includes(`Runs: 0 going, held until ${ahead}`));
  assert.match(idleWith(heldAt(Date.now() - 60_000)), /^Runs: 0 going, 2 of 2 free$/mu);
});

const HUB_FILES = { 5: ["a", "b"], 6: ["a"], 7: ["b"] };

const hubIssues = (): FakeIssue[] =>
  judged([plain(5), plain(6), plain(7), dashboardIssue(50)], HUB_FILES);

const readyOn = (id: number, issue: number, agoMs: number, login = ME): Note =>
  note(id, 70, login, `**[drive]** Ready: #${issue}`, agoMs);

const readyNotes = (queue = 70): readonly (readonly [number, string])[] =>
  fakeState()
    .notes.filter((n) => n.issue === queue)
    .map((n) => [n.id, n.body] as const);

const readyIssues = (queue = 70): readonly string[] =>
  readyNotes(queue).map(([, body]) => body.replace("**[drive]** Ready: ", ""));

const queueRows = (queue = 70): readonly string[] =>
  (issueNow(queue)?.body ?? "").split("\n").filter((line) => line.startsWith("- "));

const countLine = (): string | undefined =>
  /^Ready, not started: .*$/mu.exec(issueNow(50)?.body ?? "")?.[0];

const queued = (
  waits: readonly Note[],
  more: Parameters<typeof withMembers>[1] = {},
  issues: readonly FakeIssue[] = hubIssues(),
): void => {
  withMembers(waits, { issues: [...issues, queueIssue(70)], ...more });
};

test("a tick posts a Ready comment for an issue it could start and did not, and deletes it once the issue starts", () => {
  withMembers([], { issues: hubIssues() });
  const before = Date.now();
  assert.deepEqual(startedIssues(serveAsked().out), [6, 7]);
  assert.deepEqual(issueNow(100)?.labels, ["queue-dashboard"]);
  assert.deepEqual(readyIssues(100), ["#5"]);
  const since = /^- #5 Issue 5 \(since (\S+)\)$/u.exec(queueRows(100)[0] ?? "")?.[1] ?? "";
  ranBetween(Date.parse(since), before, Date.now(), 0);
  assert.equal(countLine(), "Ready, not started: 1 (#100)");
  const kept = readyNotes(100);
  serveAsked();
  assert.deepEqual(readyNotes(100), kept);
  const state = fakeState();
  saveFake({
    ...state,
    issues: state.issues.map((i) =>
      i.number === 6 || i.number === 7 ? { ...i, state: "CLOSED" as const } : i,
    ),
    terminals: state.terminals.filter((t) => t.labels["drive-issues.role"] !== "run"),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.deepEqual(readyIssues(100), []);
  assert.deepEqual(queueRows(100), []);
  assert.equal(countLine(), "Ready, not started: 0 (#100)");
});

test("a tick starts first the issue whose Ready comment is 12 hours old, whoever wrote it", () => {
  queued([readyOn(5, 5, LONG_WAIT_MS, "rival")]);
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.deepEqual(readyIssues(), ["#6", "#7"]);
  queued([readyOn(5, 5, LONG_WAIT_MS - 60_000, "rival")]);
  assert.deepEqual(startedIssues(serveAsked().out), [6, 7]);
  assert.deepEqual(readyIssues(), ["#5"]);
});

test("a wait ends when an open issue blocks its issue, and a new one begins once that is gone", () => {
  const issues = judged([
    plain(5, { blockedBy: [9] }),
    plain(9, { labels: ["ask"] }),
    dashboardIssue(50),
  ]);
  queued([readyOn(5, 5, 3_600_000)], { usage: FULL }, issues);
  serveAsked();
  assert.deepEqual(readyNotes(), []);
  queued([], { usage: FULL }, judged([plain(5), dashboardIssue(50)]));
  const before = Date.now();
  serveAsked();
  assert.deepEqual(readyIssues(), ["#5"]);
  const since = /since (\S+)\)$/u.exec(queueRows()[0] ?? "")?.[1] ?? "";
  ranBetween(Date.parse(since), before, Date.now(), 0);
});

test("an issue whose text changed keeps its Ready comment and its row until deps judged it", () => {
  const issues = hubIssues().map((i) => (i.number === 5 ? { ...i, body: "Other text." } : i));
  queued([readyOn(5, 5, 3_600_000), depsLock(3, 60, "rival", 60_000)], {}, [
    ...issues,
    depsDashboardIssue(60),
  ]);
  serveAsked();
  assert.deepEqual(readyNotes()[0], [5, "**[drive]** Ready: #5"]);
  assert.match(queueRows()[0] ?? "", /^- #5 Issue 5 /u);
});

test("a tick keeps the oldest of the Ready comments two drives posted for one issue", () => {
  queued([readyOn(6, 5, 60_000), readyOn(5, 5, 120_000, "rival")]);
  serveAsked();
  assert.deepEqual(readyNotes(), [[5, "**[drive]** Ready: #5"]]);
});

test("a drive that goes on after another one stopped keeps its Ready comment", () => {
  queued([
    note(2, 50, "rival", heartbeatBody("rival", []), STALE_AGO),
    readyOn(5, 5, 3 * 3_600_000, "rival"),
  ]);
  assert.deepEqual(startedIssues(serveAsked().out), [6, 7]);
  assert.deepEqual(readyNotes(), [[5, "**[drive]** Ready: #5"]]);
});

test("a Ready comment that cannot be written does not fail the tick", () => {
  queued([], { failsAlways: "api *repos/o/r/issues/70/comments*Ready: #5*" });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [6, 7]);
  assert.match(
    reportOf(got.out),
    /^- Could not keep the wait of https:\/\/github\.com\/o\/r\/issues\/5\b/mu,
  );
  assert.deepEqual(readyNotes(), []);
  assert.equal(countLine(), "Ready, not started: 0 (#70)");
  queued([readyOn(5, 6, 60_000)], { failsAlways: "api -X DELETE repos/o/r/issues/comments/5*" });
  const kept = serveAsked();
  assert.deepEqual(startedIssues(kept.out), [6, 7]);
  assert.match(reportOf(kept.out), /^- Could not keep the wait of \S+\/issues\/6\b/mu);
  assert.deepEqual(readyIssues(), ["#6", "#5"]);
  assert.equal(countLine(), "Ready, not started: 1 (#70)");
});

test("a tick held for usage and a tick while deps runs still keep the waits", () => {
  const waits = [readyOn(5, 5, 3_600_000), readyOn(6, 99, 3_600_000)];
  queued(waits, { usage: FULL });
  assert.equal(serveAsked().out["status"], "held");
  assert.deepEqual(readyIssues(), ["#5", "#6", "#7"]);
  assert.equal(readyNotes()[0]?.[0], 5);
  queued([...waits, depsLock(3, 60, "rival", 60_000)], {}, [
    ...hubIssues(),
    depsDashboardIssue(60),
  ]);
  assert.deepEqual(startedIssues(serveAsked().out), []);
  assert.deepEqual(readyIssues(), ["#5", "#6", "#7"]);
  assert.equal(readyNotes()[0]?.[0], 5);
});

test("the queue dashboard lists the longest wait first, and the drive dashboard counts the waits", () => {
  queued([readyOn(5, 5, 60_000), readyOn(6, 7, 180_000), readyOn(7, 6, 120_000)], { usage: FULL });
  const first = serveAsked();
  assert.deepEqual(
    queueRows().map((row) => row.replace(/ \(since \S+Z\)$/u, "")),
    ["- #7 Issue 7", "- #6 Issue 6", "- #5 Issue 5"],
  );
  assert.equal(countLine(), "Ready, not started: 3 (#70)");
  const edits = (calls: readonly (readonly string[])[]): readonly string[] =>
    ghLines(calls)
      .map((line) => /^api -X PATCH repos\/o\/r\/issues\/(\d+) /u.exec(line)?.[1] ?? "")
      .filter((n) => n !== "");
  assert.deepEqual(edits(first.calls), ["70", "50"]);
  assert.deepEqual(edits(serveAsked().calls), []);
});

test("a tick opens a closed queue dashboard again with its Ready comments", () => {
  withMembers([readyOn(5, 5, 3_600_000)], {
    issues: [...hubIssues(), queueIssue(70, { state: "CLOSED" })],
  });
  serveAsked();
  assert.equal(issueNow(70)?.state, "OPEN");
  assert.deepEqual(readyNotes(), [[5, "**[drive]** Ready: #5"]]);
  assert.match(queueRows()[0] ?? "", /^- #5 Issue 5 /u);
});

test("a tick starts no run on an open queue dashboard and posts no Ready comment for it", () => {
  queued([], {}, judged([dashboardIssue(50)]));
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), []);
  assert.deepEqual(readyNotes(), []);
});

test("a tick reads the comments of the queue dashboard before the issues", () => {
  queued([]);
  const lines = ghLines(serveAsked().calls);
  const comments = lines.findIndex((line) =>
    line.startsWith("api --paginate repos/o/r/issues/70/comments"),
  );
  const issues = lines.findIndex(
    (line) => line.startsWith("api graphql") && line.includes("blockedBy"),
  );
  assert.ok(comments >= 0 && issues > comments, `${comments} ${issues}`);
});

const taking = (body: string, issue: number, from: string): string =>
  heartbeatAt(body, "2026-12-01T00:00:00.000Z", { kind: "taking-over", issue, from: [from] });

const givingBack = (body: string, issue: number): string =>
  heartbeatAt(body, "2026-12-01T00:00:00.000Z", { kind: "giving-back", issue });

const deadHolder = (): { readonly issues: FakeIssue[]; readonly notes: readonly Note[] } => ({
  issues: judged([plain(5, { assignees: ["dead"], labels: ["driving"] }), dashboardIssue(50)]),
  notes: [
    note(1, 50, ME, heartbeatBody(ME, []), 60_000),
    note(2, 50, "dead", heartbeatBody("dead", [5]), STALE_AGO),
  ],
});

const commentReads = "api --paginate repos/o/r/issues/50/comments ";

test("a tick drops a takeover when the silent machine came back after the announcement and writes nothing on the issue", () => {
  afterDeps({
    ...deadHolder(),
    replies: { "Taking over: #5 from dead": { login: "dead", wakes: true } },
  });
  const got = serveAsked();
  assert.ok(ghLines(got.calls).some((line) => line.includes("\nTaking over: #5 from dead\n")));
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["dead"], ["driving"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
  assert.doesNotMatch(ownComment(), /^Taking over: /mu);
});

test("a tick undoes a claim on an issue another drive returns as the claim lands, and opens no tab", () => {
  const claim = "issue edit 5 --add-assignee me";
  const free = { issues: judged([plain(5), dashboardIssue(50)]), notes: [] };
  for (const [from, labels] of [
    [deadHolder(), ["driving", "ask"]],
    [free, ["ask"]],
  ] as const) {
    afterDeps({ ...from, changesAfter: { [claim]: { issue: { labels: [...labels] } } } });
    const got = serveAsked();
    assert.deepEqual(writesTo(got.calls, 5).slice(-2), [
      claim,
      "issue edit 5 --remove-assignee me",
    ]);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(eventsOf(got.out).started, []);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], labels]);
    assert.match(ownComment(), /^Issues: none$/mu);
  }
});

test("a tick leaves an issue a person takes by hand during the claim to that person, and opens no tab", () => {
  const claim = "issue edit 5 --add-assignee me";
  afterDeps({
    issues: judged([plain(5), dashboardIssue(50)]),
    changesAfter: { [claim]: { issue: { labels: ["doing"] } } },
  });
  const got = serveAsked();
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(eventsOf(got.out).started, []);
  assert.deepEqual(writesTo(got.calls, 5), [claim]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["doing"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
});

test("a tick drops a takeover when a person takes the issue by hand after the tick read it, and leaves them the assignee", () => {
  afterDeps({
    ...deadHolder(),
    replies: {
      "Taking over: #5 from dead": {
        login: "dead",
        wakes: false,
        issue: { number: 5, labels: ["driving", "doing"] },
      },
    },
  });
  const got = serveAsked();
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(eventsOf(got.out).started, []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual(issueNow(5)?.assignees, ["dead"]);
  assert.doesNotMatch(ownComment(), /^Taking over: /mu);
  assert.deepEqual(writesTo(serveAsked().calls, 5), ["issue edit 5 --remove-label driving"]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["dead"], ["doing"]]);
});

test("a tick assigns itself to no free issue a person labels doing by hand after the tick read it", () => {
  const { issues, notes } = deadHolder();
  afterDeps({
    issues: judged([...issues, plain(6)]),
    notes,
    replies: {
      "Taking over: #5 from dead": {
        login: "dead",
        wakes: false,
        issue: { number: 6, labels: ["doing"] },
      },
    },
  });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.deepEqual(writesTo(got.calls, 6), []);
  assert.deepEqual([issueNow(6)?.assignees, issueNow(6)?.labels], [[], ["doing"]]);
});

test("a tick writes nothing on a free issue that another login took, that waits for a person or that closed after the tick read it, and starts the others", () => {
  const changes: readonly Partial<FakeIssue>[] = [
    { assignees: ["rival"] },
    { labels: ["ask"] },
    { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" },
  ];
  for (const change of changes) {
    const { issues, notes } = deadHolder();
    afterDeps({
      issues: judged([...issues, plain(6)]),
      notes,
      replies: {
        "Taking over: #5 from dead": {
          login: "dead",
          wakes: false,
          issue: { number: 6, ...change },
        },
      },
    });
    const got = serveAsked();
    const what = JSON.stringify(change);
    assert.notEqual(callAt(got.calls, "gh api repos/o/r/issues/6"), -1, what);
    assert.deepEqual(writesTo(got.calls, 6), [], what);
    assert.deepEqual(startedIssues(got.out), [5], what);
  }
});

test("a tick leaves a claim that finds itself unassigned as it is, and opens no tab", () => {
  const claim = "issue edit 5 --add-assignee me";
  for (const assignees of [[], ["rival"]]) {
    afterDeps({
      issues: judged([plain(5), dashboardIssue(50)]),
      changesAfter: { [claim]: { issue: { assignees } } },
    });
    const got = serveAsked();
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(writesTo(got.calls, 5), [claim]);
    assert.ok(!ghLines(got.calls).some((line) => line.includes("--remove-assignee")));
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [assignees, []]);
  }
});

test("a tick closes the tab when a person takes the issue of a working run, and leaves them the assignee and doing", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([
      plain(5, { assignees: [ME], labels: ["driving", "doing"] }),
      dashboardIssue(50),
    ]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), 60_000)],
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).superseded, ["5"]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t3"]]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.deepEqual(writesTo(got.calls, 5), ["issue edit 5 --remove-label driving"]);
  assert.match(ownComment(), /^Issues: none$/mu);
  const next = serveAsked();
  assert.deepEqual(hcCalls(next.calls, "run"), []);
  assert.deepEqual(writesTo(next.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["doing"]]);
});

test("a tick closes the tab when a person takes the planned issue its run works on, and leaves them the assignee and doing", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(7, { labels: ["planned"] }), dashboardIssue(50)]),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [7]);
  const taken = fakeState();
  saveFake({
    ...taken,
    issues: taken.issues.map((i) =>
      i.number === 7 ? { ...i, labels: [...i.labels, "doing"] } : i,
    ),
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).superseded, ["7"]);
  assert.equal(hcCalls(got.calls, "rm").length, 1);
  assert.deepEqual(writesTo(got.calls, 7), ["issue edit 7 --remove-label driving"]);
  assert.deepEqual([issueNow(7)?.assignees, issueNow(7)?.labels], [[ME], ["planned", "doing"]]);
  assert.deepEqual(hcCalls(serveAsked().calls, "run"), []);
});

test("a tick returns a stopped run on a planned issue with ask, and starts it again once the label is off", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(7, { labels: ["planned"] }), dashboardIssue(50)]),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [7]);
  const blocked = fakeState();
  saveFake({
    ...blocked,
    terminals: blocked.terminals.map((t) =>
      t.address === "t1" ? t : { ...t, status: { state: "blocked" } },
    ),
  });
  const back = serveAsked();
  assert.deepEqual(eventsOf(back.out).returned, ["the run asked a question 7"]);
  assert.deepEqual([issueNow(7)?.assignees, issueNow(7)?.labels], [[], ["planned", "ask"]]);
  assert.deepEqual(hcCalls(serveAsked().calls, "run"), []);
  const answered = fakeState();
  saveFake({
    ...answered,
    issues: answered.issues.map((i) => (i.number === 7 ? { ...i, labels: ["planned"] } : i)),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [7]);
});

test("a tick writes nothing on an issue a person takes as its give-back starts, and the next tick takes driving off", () => {
  for (const terminal of [
    child("t3", "run", 5, true, "blocked"),
    child("t3", "run", 5, false, null),
  ]) {
    setup({
      terminals: [drive(), terminal],
      tabs: { "drive-issues": ["t1"], ...(terminal.state === "live" ? { "#5": ["t3"] } : {}) },
      issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
      notes: [note(1, 50, ME, heartbeatBody(ME, [5]), 60_000)],
      replies: {
        "Giving back: #5": {
          login: ME,
          wakes: false,
          issue: { number: 5, labels: ["driving", "doing"] },
        },
      },
    });
    const got = serveAsked();
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.deepEqual(eventsOf(got.out).returned, []);
    assert.deepEqual(eventsOf(got.out).superseded, ["5"]);
    assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
    assert.match(ownComment(), /^Issues: none$/mu);
    const next = serveAsked();
    assert.deepEqual(hcCalls(next.calls, "run"), []);
    assert.deepEqual(writesTo(next.calls, 5), ["issue edit 5 --remove-label driving"]);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["doing"]]);
  }
});

test("a tick closes a run on an issue another machine announced and writes nothing on it, and starts it again once the announcement is gone", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [
      note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO),
      note(2, 50, "rival", taking(heartbeatBody("rival", []), 5, ME), 1_000),
    ],
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).superseded, ["5"]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t3"]]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
  assert.match(ownComment(), /^Issues: none$/mu);
  const dropped = fakeState();
  saveFake({
    ...dropped,
    notes: dropped.notes.map((n) =>
      n.login === "rival" ? { ...n, body: heartbeatBody("rival", []) } : n,
    ),
  });
  const next = serveAsked();
  assert.deepEqual(startedIssues(next.out), [5]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
});

test("a tick starts no orphan another machine announced, silent or not", () => {
  for (const agoMs of [1_000, STALE_AGO]) {
    setup({
      terminals: [drive()],
      issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
      notes: [
        note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO),
        note(2, 50, "rival", taking(heartbeatBody("rival", []), 5, ME), agoMs),
      ],
    });
    const got = serveAsked();
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.match(ownComment(), /^Issues: none$/mu);
    assert.deepEqual(takenOf(got.out), [issueUrl(5)]);
  }
});

test("a tick announces a takeover before it removes the dead assignee, and its last heartbeat drops the line", () => {
  afterDeps(deadHolder());
  const got = serveAsked();
  const lines = ghLines(got.calls);
  const announced = lines.findIndex((line) => line.includes("\nTaking over: #5 from dead\n"));
  const removed = lines.indexOf("issue edit 5 --remove-assignee dead");
  assert.ok(announced !== -1 && announced < removed, "the takeover is announced first");
  assert.ok(
    lines.slice(announced, removed).some((line) => line.startsWith(commentReads)),
    "the comments are read between the announcement and the removal",
  );
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.match(ownComment(), /^Issues: #5$/mu);
  assert.doesNotMatch(ownComment(), /^Taking over: /mu);
});

test("a tick edits its machine comment before it reads the comments and then the assignees it decides from", () => {
  const issuesRead = (line: string): boolean => line.includes("issues(states:OPEN");
  const endsRead = (line: string): boolean => line.includes("closedByPullRequestsReferences");
  const orderOf = (lines: readonly string[], wrote: string): readonly number[] => {
    const written = lines.findIndex((line) => line.startsWith(wrote));
    const read = lines.findIndex((line, i) => i > written && line.startsWith(commentReads));
    return [written, read, lines.findIndex(issuesRead), lines.findIndex(endsRead)];
  };
  const issues = judged([
    plain(5, { assignees: ["dead"], labels: ["driving"] }),
    plain(6, { assignees: [ME], labels: ["driving"] }),
    dashboardIssue(50),
  ]);
  const edit = "api -X PATCH repos/o/r/issues/comments/";
  afterDeps({ issues, notes: [note(1, 50, ME, taking(heartbeatBody(ME, []), 9, "dead"), 60_000)] });
  const known = ghLines(serveAsked().calls);
  inOrder(orderOf(known, `${edit}1 `));
  assert.ok(!known.some((line) => line.includes("\nTaking over: ")));
  afterDeps({ issues });
  const first = ghLines(serveAsked().calls);
  const post = "api repos/o/r/issues/50/comments -f body=**[drive]** Machine: me";
  inOrder(orderOf(first, post));
  assert.equal(first.filter((line) => line.startsWith(post)).length, 1);
  assert.ok(first.some((line) => line.startsWith(`${edit}${heartbeatOf(ME)?.id} `)));
});

test("a tick keeps an announced issue whose tab was closed and starts it only once the announcement is gone", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, false, null)],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [
      note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO),
      note(2, 50, "paused", taking(heartbeatBody("paused", []), 5, ME), STALE_AGO),
    ],
  });
  const first = serveAsked();
  assert.deepEqual(writesTo(first.calls, 5), []);
  assert.deepEqual(hcCalls(first.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
  const waiting = serveAsked();
  assert.deepEqual(hcCalls(waiting.calls, "run"), []);
  assert.deepEqual(writesTo(waiting.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
  assert.deepEqual(takenOf(waiting.out), [issueUrl(5)]);
  const gone = fakeState();
  saveFake({ ...gone, notes: gone.notes.filter((n) => n.login !== "paused") });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
});

test("a tick writes nothing on an issue another machine announces as its give-back starts, and starts it again once the announcement is gone", () => {
  for (const terminal of [
    child("t3", "run", 5, true, "blocked"),
    child("t3", "run", 5, false, null),
  ]) {
    setup({
      terminals: [drive(), terminal],
      tabs: { "drive-issues": ["t1"], ...(terminal.state === "live" ? { "#5": ["t3"] } : {}) },
      issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
      notes: [
        note(1, 50, ME, heartbeatBody(ME, [5]), 60_000),
        note(2, 50, "rival", heartbeatBody("rival", []), 60_000),
      ],
      replies: {
        "Giving back: #5": {
          login: "rival",
          body: taking(heartbeatBody("rival", []), 5, ME),
          wakes: true,
        },
      },
    });
    const got = serveAsked();
    assert.ok(ghLines(got.calls).some((line) => line.includes("\nGiving back: #5\n")));
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
    assert.deepEqual(eventsOf(got.out).returned, []);
    assert.deepEqual(eventsOf(got.out).superseded, ["5"]);
    assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
    assert.match(ownComment(), /^Issues: none$/mu);
    assert.doesNotMatch(ownComment(), /^Giving back: /mu);
    const dropped = fakeState();
    saveFake({
      ...dropped,
      replies: {},
      notes: dropped.notes.map((n) =>
        n.login === "rival" ? { ...n, body: heartbeatBody("rival", []) } : n,
      ),
    });
    assert.deepEqual(startedIssues(serveAsked().out), [5]);
  }
});

test("a tick takes over no issue a silent machine's comment gives back, until that line is gone", () => {
  const { issues, notes } = deadHolder();
  const silent = heartbeatBody("dead", [5]);
  afterDeps({
    issues,
    notes: notes.map((n) => (n.login === "dead" ? { ...n, body: givingBack(silent, 5) } : n)),
  });
  const got = serveAsked();
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.ok(!ghLines(got.calls).some((line) => line.includes("\nTaking over: ")));
  const cleared = fakeState();
  saveFake({
    ...cleared,
    notes: cleared.notes.map((n) => (n.login === "dead" ? { ...n, body: silent } : n)),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
});

test("a tick of a drive that stopped in the middle of a give-back clears its line and starts the issue again", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, givingBack(heartbeatBody(ME, [5]), 5), STALE_AGO)],
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.match(ownComment(), /^Issues: #5$/mu);
  assert.doesNotMatch(ownComment(), /^Giving back: /mu);
});

test("a tick drops a takeover when the silent machine gives the issue back after the announcement", () => {
  afterDeps({
    ...deadHolder(),
    replies: {
      "Taking over: #5 from dead": {
        login: "dead",
        body: givingBack(heartbeatBody("dead", [5]), 5),
        wakes: false,
      },
    },
  });
  const got = serveAsked();
  assert.ok(ghLines(got.calls).some((line) => line.includes("\nTaking over: #5 from dead\n")));
  assert.match(heartbeatOf("dead")?.body ?? "", /^Giving back: #5$/mu);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["dead"], ["driving"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
});

test("a tick reads the pull requests of an issue another machine announced", () => {
  const url = "https://github.com/o/r/pull/9";
  setup({
    terminals: [drive()],
    issues: judged([
      plain(5, { prs: [{ url, isDraft: false, state: "OPEN" }] }),
      dashboardIssue(50),
    ]),
    notes: [
      note(1, 50, ME, heartbeatBody(ME, []), 60_000),
      note(2, 50, "paused", taking(heartbeatBody("paused", []), 5, "dead"), STALE_AGO),
    ],
  });
  assert.deepEqual(takenOf(serveAsked().out), [`${issueUrl(5)} ${url} open`]);
});

const FAILING = "drive-issues.failing";
const SILENT: AppError = { json: "the window did not answer" };
const HUNG_UP: AppError = { stderr: "herdr-app: the window hung up" };
const WINDOW_SILENCES = [
  ["does not answer", SILENT, "the window did not answer"],
  ["hung up", HUNG_UP, "the window hung up"],
] as const;
const LOGIN_CALL = "api user --jq .login";
const FIRST_ERROR = "gh api user: HTTP 500";

const ghWrites = (calls: readonly (readonly string[])[]): readonly string[] =>
  ghLines(calls).filter((line) =>
    /^(?:issue (?:edit|create|reopen|close) |label create |api -X (?:PATCH|DELETE) |api repos\/\S+ -f )/u.test(
      line,
    ),
  );

const windowReads = (calls: readonly (readonly string[])[]): number =>
  calls.filter((call) => call[0] === "herdr-app" && call[1] === "ls").length;

const MERGED_LIST = "pr list --state merged *";

const agoIso = (agoMs: number): string => new Date(Date.now() - agoMs).toISOString();

const failingSince = (agoMs: number, lastAgoMs = 60_000): Readonly<Record<string, string>> => ({
  [FAILING]: JSON.stringify({
    since: agoIso(agoMs),
    last: agoIso(lastAgoMs),
    error: FIRST_ERROR,
  }),
});

const failingNow = (): Json | null => {
  const text = driveLabelsNow()[FAILING];
  return text === undefined ? null : (JSON.parse(text) as Json);
};

const utcTimeAfter = (iso: string, ms = 0): string =>
  new Date(Date.parse(iso) + ms).toISOString().slice(0, 16).replace("T", " ");

test("serve goes on after a tick whose gh call failed once", () => {
  idleDrive();
  serveAsked();
  const shown = shownNow();
  waitingWith(["timeout", "timeout", "news"], { failsOnce: LOGIN_CALL });
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "idle", report: "" });
  assert.deepEqual(waitsOf(got.ids), [
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
  ]);
  const [written, removed, ...more] = labelCalls(got.calls);
  assert.match(written?.[1] ?? "", /^drive-issues\.failing=\{.*HTTP 502/u);
  assert.deepEqual(removed, ["t1", `${FAILING}=`]);
  assert.deepEqual(more, []);
  assert.equal(failingNow(), null);
  assert.equal(shownNow(), shown);
});

test("serve stops failing once the ticks have failed for 30 minutes", () => {
  const long = failingSince(31 * 60_000);
  setup({ terminals: [drive(long)], waits: { t1: "timeout" }, failsAlways: LOGIN_CALL });
  const stopped = serveAnswered();
  assert.deepEqual([stopped.out["status"], stopped.out["reason"]], ["stop", "failing"]);
  const message = String(stopped.out["message"]);
  assert.match(message, /its ticks have failed for 30 minutes/u);
  const { since } = JSON.parse(long[FAILING] ?? "null") as { readonly since: string };
  assert.ok(message.includes(`${FIRST_ERROR} (since ${utcTimeAfter(since)})`), message);
  assert.equal(failingNow(), null);
  setup({ terminals: [drive(failingSince(29 * 60_000))], failsAlways: LOGIN_CALL });
  assert.equal(serveAsked().out["status"], "failing");
  assert.equal(failingNow()?.["error"], FIRST_ERROR);
});

test("a stop failing tells the run its last tick started", () => {
  afterDeps({
    terminals: [drive(failingSince(31 * 60_000))],
    failsOnce: MERGED_LIST,
  });
  const got = serveAsked();
  assert.equal(got.out["reason"], "failing");
  assert.match(String(got.out["message"]), /^- Started \/annetaan:workflow on \S+\/5 as /mu);
});

test("a tick told while ticks fail says since when, the first error and when the drive stops, and the next good tick is told in full with the dashboard", () => {
  idleDrive();
  serveAsked();
  const label = failingSince(5 * 60_000);
  changed("t1", (t) => ({ ...t, labels: { ...t.labels, ...label } }));
  waitingWith("timeout", { failsAlways: LOGIN_CALL });
  const got = serveAsked();
  const { since } = JSON.parse(label[FAILING] ?? "null") as { readonly since: string };
  assert.deepEqual(got.out, {
    status: "failing",
    report: [
      `The drive's ticks have failed since ${utcTimeAfter(since)}. The first error: "${FIRST_ERROR}"`,
      `The drive tries again every 2 minutes, and stops at ${utcTimeAfter(since, 30 * 60_000)} when they still fail.`,
      "The runs going go on.",
    ].join("\n"),
  });
  assert.equal(failingNow()?.["since"], since);
  assert.equal(shownNow(), "none");
  waitingWith("timeout", { failsAlways: null });
  const good = serveAnswered();
  assert.equal(good.out["status"], "idle");
  assert.match(reportOf(good.out), /^Nothing works and nothing can start\.$/mu);
  assert.equal(dashboardOf(good.out), issueUrl(100));
  assert.equal(failingNow(), null);
});

test("a first tick that fails is told once, and each next tick waits", () => {
  const failedFirst = (): void => {
    idleDrive();
    saveFake({ ...fakeState(), failsAlways: LOGIN_CALL });
    const first = ran(["serve"]);
    assert.equal(first.out["status"], "failing");
    assert.match(reportOf(first.out), /^The drive's ticks have failed since /u);
    assert.deepEqual(hcCalls(first.calls, "wait"), []);
    assert.equal(shownNow(), "none");
  };
  failedFirst();
  waitingWith(["timeout", "timeout", "not_found"]);
  const silent = ran(["serve"]);
  assert.equal(silent.out["reason"], "herdr");
  assert.doesNotMatch(String(silent.out["message"]), /have failed since/u);
  assert.equal(
    silent.calls.filter((call) => call.join(" ") === `gh ${LOGIN_CALL}`).length,
    2,
    "one tick after each timeout",
  );
  failedFirst();
  waitingWith("timeout", { failsAlways: null });
  const good = ran(["serve"]);
  assert.equal(hcCalls(good.calls, "wait").length, 1);
  assert.match(reportOf(good.out), /^Nothing works and nothing can start\.$/mu);
  assert.equal(dashboardOf(good.out), issueUrl(100));
});

for (const [how, lsErrors, silence] of WINDOW_SILENCES) {
  test(`a tick whose window ${how} fails, refreshes only its heartbeat and starts, closes and reads nothing else`, () => {
    afterDeps({
      issues: judged([plain(5), plain(6), dashboardIssue(50)]),
      notes: [note(1, 50, ME, heartbeatBody(ME, []), 60_000)],
      lsErrors,
    });
    const before = Date.now();
    const got = serveAsked();
    const after = Date.now();
    assert.equal(got.out["status"], "failing");
    const [first = ""] = reportOf(got.out).split("\n");
    assert.ok(first.endsWith(`The first error: "herdr-app ls: ${silence}"`), first);
    ranBetween(Date.parse(String(failingNow()?.["since"])), before, after, 0);
    assert.deepEqual(
      ghWrites(got.calls).map((line) => line.split(" -f ")[0]),
      ["api -X PATCH repos/o/r/issues/comments/1"],
    );
    for (const command of ["run", "kill", "rm"]) {
      assert.deepEqual(hcCalls(got.calls, command), []);
    }
    assert.deepEqual(usageCalls(got.calls), []);
    assert.ok(!ghLines(got.calls).some((line) => line.includes("issues(states:OPEN")));
  });
}

test("serve goes on after a tick whose window hung up once", () => {
  idleDrive();
  serveAsked();
  const shown = shownNow();
  waitingWith(["timeout", "timeout", "news"], { lsErrors: [HUNG_UP] });
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "idle", report: "" });
  assert.equal(windowReads(got.calls), 3);
  const [written, removed, ...more] = labelCalls(got.calls);
  assert.match(
    written?.[1] ?? "",
    /^drive-issues\.failing=\{.*"herdr-app ls: the window hung up"/u,
  );
  assert.deepEqual(removed, ["t1", `${FAILING}=`]);
  assert.deepEqual(more, []);
  assert.equal(failingNow(), null);
  assert.equal(shownNow(), shown);
});

test("serve stops failing once the window has hung up for 30 minutes", () => {
  const error = "herdr-app ls: the window hung up";
  const label = JSON.stringify({ since: agoIso(31 * 60_000), last: agoIso(60_000), error });
  setup({ terminals: [drive({ [FAILING]: label })], lsErrors: HUNG_UP });
  const got = serveAsked();
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "failing"]);
  assert.ok(String(got.out["message"]).includes(error), String(got.out["message"]));
  assert.equal(failingNow(), null);
});

test("serve with an origin that does not answer fails the tick, refreshes its heartbeat and does not stop", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, []), 60_000)],
  });
  const origin = git(work, "remote", "get-url", "origin").trim();
  git(work, "remote", "set-url", "origin", "https://127.0.0.1:1/x.git");
  try {
    const got = serveAsked();
    assert.equal(got.out["status"], "failing");
    assert.match(reportOf(got.out), /The first error: "cannot tell origin's default branch: /u);
    assert.deepEqual(
      ghWrites(got.calls).map((line) => line.split(" -f ")[0]),
      ["api -X PATCH repos/o/r/issues/comments/1"],
    );
    const start = started(["start"], "t0");
    assert.equal(start.status, 1, start.stdout);
    assert.match(start.stderr, /^drive: cannot tell origin's default branch: /mu);
  } finally {
    git(work, "remote", "set-url", "origin", origin);
  }
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
});

test("a tick that fails after it started a run tells the start, and the next tick tells nothing twice", () => {
  afterDeps({
    terminals: [drive()],
    waits: { t1: ["timeout", "timeout"] },
    failsOnce: MERGED_LIST,
  });
  const failed = serveAnswered();
  assert.deepEqual(failed.out, {
    status: "failing",
    report: [5, 6]
      .map(
        (n) => `- Started /annetaan:workflow on ${issueUrl(n)} as "proj: #${n}" in the Claude app.`,
      )
      .join("\n"),
  });
  const next = serveAnswered();
  assert.equal(next.out["status"], "going");
  assert.deepEqual(eventsOf(next.out).started, []);
  assert.deepEqual(hcCalls(next.calls, "run"), []);
  assert.match(ownComment(), /^Issues: #5, #6$/mu);
});

const ASK_EDIT = "issue edit 5 --add-label ask";

const couldNot = (out: Json): readonly string[] =>
  [
    ...reportOf(out).matchAll(
      /^- Could not (?<what>.+) https:\/\/github\.com\/o\/r\/issues\/(?<issue>[0-9]+) this time, and the drive tries again (?:at every tick|whenever it can start a run): ".*HTTP 502/gmu,
    ),
  ].map((found) => `${found.groups?.["what"]} ${found.groups?.["issue"]}`);

const stoppedRun = (more: Partial<Parameters<typeof setup>[0]> = {}): void => {
  setup({
    terminals: [
      drive(),
      { ...child("t3", "run", 5, true, "blocked"), created_ms: Date.now() - 600_000 },
    ],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    failsOnce: ASK_EDIT,
    ...more,
  });
};

const RETURN = "**[drive]** Returned: the run stopped.";

test("a return whose ask edit failed once keeps its tab, goes on, and posts its comment once", () => {
  stoppedRun({ notes: [note(7, 5, ME, RETURN, 3_600_000), note(8, 5, "rival", RETURN, 1_000)] });
  const failed = serveAsked();
  assert.notEqual(failed.out["status"], "failing");
  assert.deepEqual(couldNot(failed.out), ["hand back the run on 5"]);
  assert.deepEqual(hcCalls(failed.calls, "kill"), []);
  assert.deepEqual(hcCalls(failed.calls, "rm"), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).returned, ["the run asked a question 5"]);
  const posted = fakeState().notes.filter((n) => n.issue === 5 && ![7, 8].includes(n.id));
  assert.deepEqual(
    posted.map((n) => [n.login, n.body.startsWith(RETURN)]),
    [[ME, true]],
  );
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["ask"]]);
});

test("a return whose release edit was applied only in part is finished and told in the next tick", () => {
  for (const releaseApplied of ["assignee", "driving", "both"] as const) {
    stoppedRun({ failsOnce: "", releaseApplied });
    const failed = serveAsked();
    assert.deepEqual(couldNot(failed.out), ["hand back the run on 5"]);
    assert.deepEqual(eventsOf(failed.out).returned, []);
    assert.deepEqual(issueNow(5)?.assignees, releaseApplied === "driving" ? [ME] : []);
    const got = serveAsked();
    assert.deepEqual(eventsOf(got.out).returned, ["the run asked a question 5"]);
    assert.deepEqual(eventsOf(got.out).superseded, []);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["ask"]]);
    assert.equal(fakeState().notes.filter((n) => n.issue === 5).length, 1);
    assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
    assert.deepEqual(letGoes(), []);
    const next = serveAsked();
    assert.deepEqual(eventsOf(next.out).returned, []);
    assert.deepEqual(hcCalls(next.calls, "run"), []);
  }
});

test("a half-done return another login took meanwhile, or with no return comment of this run, is told as lost", () => {
  const own = note(7, 5, ME, RETURN, 1_000);
  const old = note(7, 5, ME, RETURN, 3_600_000);
  for (const [assignees, notes] of [
    [["rival"], [own]],
    [[], [old]],
    [[], []],
  ] as const) {
    stoppedRun({
      failsOnce: "",
      issues: judged([
        plain(5, { assignees: [...assignees], labels: ["driving", "ask"] }),
        dashboardIssue(50),
      ]),
      notes,
    });
    const got = serveAsked();
    assert.deepEqual(eventsOf(got.out).returned, []);
    assert.deepEqual(eventsOf(got.out).superseded, ["5"]);
    assert.deepEqual(writesTo(got.calls, 5), []);
  }
});

const stoppedAgo = (address: string, issue: number): Terminal => ({
  ...child(address, "run", issue, true, "blocked"),
  created_ms: Date.now() - 600_000,
});

test("a tick goes on with the next issue when one return fails: another is returned and a third starts", () => {
  stoppedRun({
    terminals: [drive(), stoppedAgo("t3", 5), stoppedAgo("t4", 6)],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"], "#6": ["t4"] },
    issues: judged([
      plain(5, { assignees: [ME], labels: ["driving"] }),
      plain(6, { assignees: [ME], labels: ["driving"] }),
      plain(7),
      dashboardIssue(50),
    ]),
  });
  const before = Date.now();
  const got = serveAsked();
  const after = Date.now();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(couldNot(got.out), ["hand back the run on 5"]);
  assert.deepEqual(eventsOf(got.out).returned, ["the run asked a question 6"]);
  assert.deepEqual(startedIssues(got.out), [7]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t4"]]);
  assert.ok(fakeState().terminals.some((t) => t.address === "t3" && t.state === "live"));
  const updated = /^Updated: (?<at>\S+)$/mu.exec(ownComment())?.groups?.["at"] ?? "";
  ranBetween(Date.parse(updated), before, after, 0);
  assert.match(ownComment(), /^Issues: #7$/mu);
  const next = serveAsked();
  assert.deepEqual(couldNot(next.out), []);
  assert.deepEqual(eventsOf(next.out).returned, ["the run asked a question 5"]);
  assert.deepEqual(startedIssues(next.out), []);
});

test("an issue that keeps failing is told once, again when nothing is shown, and once more when it is over", () => {
  const unasked = (failsAlways: readonly string[] = [ASK_EDIT]): Json => {
    waitingWith(["timeout", "timeout", "news"], { failsAlways });
    return serveAnswered().out;
  };
  stoppedRun({ failsOnce: [] });
  const told = unasked();
  assert.notEqual(told["status"], "failing");
  assert.deepEqual(couldNot(told), ["hand back the run on 5"]);
  assert.equal(unasked()["report"], "");
  assert.deepEqual(couldNot(serveAsked().out), ["hand back the run on 5"]);
  assert.equal(unasked()["report"], "");
  const over = unasked([]);
  assert.deepEqual(couldNot(over), []);
  assert.deepEqual(eventsOf(over).returned, ["the run asked a question 5"]);
  assert.match(reportOf(over), /^Nothing works and nothing can start\.$/mu);
  assert.equal(unasked([])["report"], "");
});

const RELEASE_EDIT = "issue edit 5 --remove-assignee me --remove-label driving";

test("a release whose edit failed keeps its terminal and is finished in the next tick", () => {
  for (const releaseApplied of [undefined, "assignee", "driving", "both"] as const) {
    stoppedRun({
      terminals: [drive(), child("t3", "run", 5, false, null)],
      tabs: { "drive-issues": ["t1"] },
      ...(releaseApplied === undefined
        ? { failsOnce: RELEASE_EDIT }
        : { failsOnce: [], releaseApplied }),
    });
    const failed = serveAsked();
    assert.notEqual(failed.out["status"], "failing");
    assert.deepEqual(couldNot(failed.out), ["give back 5"]);
    assert.deepEqual(startedIssues(failed.out), []);
    assert.deepEqual(hcCalls(failed.calls, "rm"), []);
    const next = serveAsked();
    assert.deepEqual(hcCalls(next.calls, "rm"), [["rm", "--json", "t3"]]);
    const later = serveAsked();
    const ticks = [failed, next, later].map((tick) => eventsOf(tick.out));
    assert.deepEqual(
      ticks.flatMap((events) => [...events.superseded, ...events.returned]),
      [],
      releaseApplied,
    );
    assert.deepEqual([...startedIssues(next.out), ...startedIssues(later.out)], [5]);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
  }
});

const CUT = cutComment({ state: "complete", issues: [6, 7] }, 2);

const partOf = (
  parent: number,
  number: number,
  agoMs: number,
  more: Partial<FakeIssue> = {},
): FakeIssue =>
  plain(number, {
    labels: ["planned"],
    parent,
    createdAt: new Date(Date.now() - agoMs).toISOString(),
    ...more,
  });

const CUT_FILES = { 5: ["src/a.ts", "src/b.ts"], 6: ["src/a.ts"], 7: ["src/b.ts"] };

const cutRun = (more: Partial<Parameters<typeof setup>[0]> = {}): void => {
  stoppedRun({
    terminals: [drive(), { ...stoppedAgo("t3", 5), status: { state: "done" } }],
    issues: judged(
      [
        plain(5, { assignees: [ME], labels: ["driving"], blockedBy: [6, 7] }),
        partOf(5, 6, 60_000),
        partOf(5, 7, 60_000),
        dashboardIssue(50),
      ],
      CUT_FILES,
    ),
    failsOnce: [],
    ...more,
  });
};

const CUT_TOLD = { closed: [], returned: [], superseded: [], cut: ["5"] };

const endsOf = (out: Json): Omit<ReturnType<typeof eventsOf>, "started"> => {
  const { started: _, ...ended } = eventsOf(out);
  return ended;
};

test("a run whose issue has a planned sub-issue of its login newer than its terminal is released as cut, with no Returned comment and no ask", () => {
  cutRun();
  const got = serveAsked();
  assert.deepEqual(endsOf(got.out), CUT_TOLD);
  assert.deepEqual(writesTo(got.calls, 5), [RELEASE_EDIT]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], []]);
  assert.deepEqual(
    fakeState()
      .notes.filter((n) => n.issue === 5)
      .map((n) => n.id),
    [],
  );
  assert.deepEqual(startedIssues(got.out), [6, 7]);
  assert.deepEqual(endsOf(serveAsked().out), { ...CUT_TOLD, cut: [] });
});

test("a run that cut its issue is released as cut when an older planned sub-issue is there, also once a part is closed", () => {
  const older = partOf(5, 4, 3_600_000);
  const closed = partOf(5, 6, 60_000, { state: "CLOSED", closedAt: new Date().toISOString() });
  for (const parts of [
    [older, partOf(5, 6, 60_000)],
    [partOf(5, 6, 60_000), older],
    [older, closed],
  ]) {
    cutRun({
      issues: judged([
        plain(5, { assignees: [ME], labels: ["driving"], blockedBy: [4, 6] }),
        ...parts,
        dashboardIssue(50),
      ]),
    });
    const got = serveAsked();
    assert.deepEqual(endsOf(got.out), CUT_TOLD);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], []]);
    assert.deepEqual(
      fakeState().notes.filter((n) => n.issue === 5),
      [],
    );
  }
});

test("the tab of a run that cut its issue, closed by hand, is released with no line", () => {
  cutRun({
    terminals: [drive(), { ...stoppedAgo("t3", 5), state: "finished", status: null }],
    tabs: { "drive-issues": ["t1"] },
  });
  const got = serveAsked();
  assert.deepEqual(endsOf(got.out), { ...CUT_TOLD, cut: [] });
  assert.deepEqual(writesTo(got.calls, 5), [RELEASE_EDIT]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
});

test("a run that asked a question before the cut is returned with ask and a link to the question", () => {
  cutRun({
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] })]),
    notes: [stopNote(7, 60_000)],
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).returned, ["the run ended with its issue still open 5"]);
  assert.deepEqual(eventsOf(got.out).cut, []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["ask"]]);
  const posted = fakeState().notes.filter((n) => n.issue === 5 && n.body.startsWith(RETURN));
  assert.equal(posted.length, 1);
  assert.match(posted[0]?.body ?? "", /^Details: \S+\/5#issuecomment-7$/mu);
});

const comesBackWithAsk = (issues: readonly FakeIssue[], notes: readonly Note[] = []): void => {
  cutRun({
    issues: judged([
      plain(5, {
        assignees: [ME],
        labels: ["driving"],
        blockedBy: issues.map((found) => found.number),
      }),
      ...issues,
      dashboardIssue(50),
    ]),
    notes,
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).returned, ["the run ended with its issue still open 5"]);
  assert.deepEqual(eventsOf(got.out).cut, []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["ask"]]);
  assert.ok(fakeState().notes.some((n) => n.issue === 5 && n.body.startsWith(RETURN)));
};

test("a run whose sub-issues all carry ask, or are of another login, is returned with ask, also with a complete Cut comment", () => {
  const asking = { labels: ["planned", "ask"] };
  for (const issues of [
    [partOf(5, 6, 60_000, asking), partOf(5, 7, 60_000, asking)],
    [partOf(5, 6, 60_000, { author: "rival" }), partOf(5, 7, 60_000, { author: "rival" })],
  ]) {
    comesBackWithAsk(issues);
    comesBackWithAsk(issues, [note(7, 5, ME, CUT, 60_000)]);
  }
});

test("a planned issue of another person that only blocks the issue is no cut", () => {
  comesBackWithAsk([
    plain(6, {
      labels: ["planned"],
      author: "rival",
      createdAt: new Date(Date.now() - 60_000).toISOString(),
    }),
  ]);
});

test("a cut whose issue and planned issues are on different pages of the open issues is seen, and its orphan holds back none of them", () => {
  const orphan = { terminals: [drive()], tabs: { drive: ["t1"] }, pageSize: 1 };
  cutRun(orphan);
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [6, 7]);
  assert.ok(got.calls.some((call) => call.includes("after=1")));
  cutRun({
    ...orphan,
    issues: judged(
      [
        plain(5, { assignees: [ME], labels: ["driving"], blockedBy: [6, 7] }),
        plain(6, { labels: ["planned"] }),
        plain(7, { labels: ["planned"] }),
        dashboardIssue(50),
      ],
      CUT_FILES,
    ),
  });
  assert.deepEqual(startedIssues(serveAsked().out), []);
});

test("a release after a cut whose terminal could not be removed ends in the next tick, told as cut", () => {
  cutRun({ rmFailsOnce: true });
  const failed = serveAsked();
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], []]);
  assert.ok(fakeState().terminals.some((t) => t.address === "t3"));
  assert.doesNotMatch(JSON.stringify(failed.out), /cut the issue/u);
  const next = serveAsked();
  assert.deepEqual(endsOf(next.out), CUT_TOLD);
  assert.deepEqual(writesTo(next.calls, 5), []);
  assert.ok(!fakeState().terminals.some((t) => t.address === "t3"));
  assert.deepEqual(startedIssues(next.out), [6, 7]);
});

test("a release after a cut whose edit was applied only in part ends in the next tick, told as cut", () => {
  for (const releaseApplied of ["assignee", "driving", "both"] as const) {
    cutRun({ releaseApplied });
    const failed = serveAsked();
    assert.deepEqual(couldNot(failed.out), ["give back 5"]);
    assert.deepEqual(eventsOf(failed.out).cut, []);
    const next = serveAsked();
    assert.deepEqual(endsOf(next.out), CUT_TOLD, releaseApplied);
    assert.deepEqual(hcCalls(next.calls, "rm"), [["rm", "--json", "t3"]]);
    assert.ok(!issueNow(5)?.labels.includes("ask"));
  }
});

test("after a drive died between the cut and the release, the planned issues start first and the issue once none is open", () => {
  cutRun({ terminals: [drive()], tabs: { drive: ["t1"] } });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [6, 7]);
  assert.deepEqual(writesTo(got.calls, 5), []);
  const merged = fakeState();
  saveFake({
    ...merged,
    terminals: merged.terminals.filter((t) => t.address === "t1"),
    issues: merged.issues.map((i) =>
      [6, 7].includes(i.number) ? { ...i, state: "CLOSED", closedAt: new Date().toISOString() } : i,
    ),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
});

test("a run started again on an issue that was cut comes back with ask when it stops, and is not started again", () => {
  const closed = {
    state: "CLOSED",
    closedAt: new Date(Date.now() - 1_800_000).toISOString(),
  } as const;
  cutRun({
    issues: judged([
      plain(5, { assignees: [ME], labels: ["driving"], blockedBy: [6, 7] }),
      partOf(5, 6, 3_600_000, closed),
      partOf(5, 7, 3_600_000, closed),
      dashboardIssue(50),
    ]),
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).returned, ["the run ended with its issue still open 5"]);
  assert.deepEqual(eventsOf(got.out).cut, []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["ask"]]);
  assert.deepEqual(startedIssues(serveAsked().out), []);
});

test("a closed tab on an issue labelled ask, whose half release took the login off, is told as nothing", () => {
  for (const releaseApplied of ["assignee", "both"] as const) {
    stoppedRun({
      terminals: [drive(), child("t3", "run", 5, false, null)],
      tabs: { "drive-issues": ["t1"] },
      issues: judged([
        plain(5, { assignees: [ME], labels: ["driving", "ask"] }),
        dashboardIssue(50),
      ]),
      failsOnce: [],
      releaseApplied,
    });
    assert.deepEqual(couldNot(serveAsked().out), ["give back 5"]);
    const next = serveAsked();
    assert.deepEqual(hcCalls(next.calls, "rm"), [["rm", "--json", "t3"]]);
    assert.deepEqual(eventsOf(next.out).superseded, [], releaseApplied);
    assert.deepEqual(eventsOf(next.out).returned, [], releaseApplied);
  }
});

test("a return whose last edit took only the login off is finished after its tab was closed", () => {
  stoppedRun({ failsOnce: "", releaseApplied: "assignee" });
  assert.deepEqual(couldNot(serveAsked().out), ["hand back the run on 5"]);
  assert.deepEqual(issueNow(5)?.labels.toSorted(), ["ask", "driving"]);
  changed("t3", (t) => ({ ...t, state: "finished" }));
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).returned, ["the run's Claude Code exited 5"]);
  assert.deepEqual(eventsOf(got.out).superseded, []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["ask"]]);
});

const UNSTARTED = "drive-issues.unstarted";
const DRIVING_EDIT = "issue edit 5 --add-label driving";

test("a claim that fails after its assignment takes the login off and starts in the next tick", () => {
  afterDeps({ failsOnce: DRIVING_EDIT });
  const failed = serveAsked();
  assert.equal(failed.out["status"], "going");
  assert.deepEqual(couldNot(failed.out), ["start a run on 5"]);
  assert.deepEqual(startedIssues(failed.out), [6]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], []]);
  assert.match(driveLabelsNow()[UNSTARTED] ?? "", /^\{"5":".*HTTP 502/u);
  const next = serveAsked();
  assert.deepEqual(couldNot(next.out), []);
  assert.deepEqual(startedIssues(next.out), [5]);
  assert.equal(driveLabelsNow()[UNSTARTED], undefined);
});

test("a takeover that fails after it took the dead login off is taken up in the next tick", () => {
  afterDeps({ ...deadHolder(), failsOnce: "issue edit 5 --add-assignee me" });
  const failed = serveAsked();
  assert.equal(failed.out["status"], "going");
  assert.deepEqual(couldNot(failed.out), ["start a run on 5"]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["driving"]]);
  assert.doesNotMatch(ownComment(), /^Taking over: /mu);
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
});

test("with one slot, an issue whose claim always fails lets the next one start in the second tick", () => {
  afterDeps({
    terminals: [drive({ "drive-issues.runs": "1" })],
    failsAlways: DRIVING_EDIT,
  });
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  assert.deepEqual(couldNot(first.out), ["start a run on 5"]);
  assert.deepEqual(startedIssues(first.out), []);
  assert.match(ownComment(), /^Runs: 0 going, 1 of 1 free$/mu);
  const second = serveAsked();
  assert.deepEqual(couldNot(second.out), ["start a run on 5"]);
  assert.deepEqual(startedIssues(second.out), [6]);
  assert.deepEqual(issueNow(5)?.assignees, []);
  const third = serveAsked();
  assert.deepEqual(couldNot(third.out), ["start a run on 5"]);
  assert.deepEqual(writesTo(third.calls, 5), []);
  assert.deepEqual(hcCalls(third.calls, "run"), []);
  waitingWith(["timeout", "news"]);
  assert.equal(serveAnswered().out["report"], "");
  const taken = fakeState();
  saveFake({
    ...taken,
    issues: taken.issues.map((i) => (i.number === 5 ? { ...i, assignees: ["rival"] } : i)),
  });
  assert.deepEqual(couldNot(serveAsked().out), []);
  assert.equal(driveLabelsNow()[UNSTARTED], undefined);
});

test("a lost run whose tab could not be closed gets no second run on its issue, and the next tick closes it", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { labels: ["driving"] }), plain(6), dashboardIssue(50)]),
  });
  mkdirSync(`${letGoFile}.new`);
  try {
    const failed = serveAsked();
    assert.match(
      reportOf(failed.out),
      /^- Could not close the tab on \S+\/5 this time, .*EISDIR/mu,
    );
    assert.deepEqual(startedIssues(failed.out), [6]);
    assert.deepEqual(writesTo(failed.calls, 5), []);
  } finally {
    rmSync(`${letGoFile}.new`, { recursive: true });
  }
  const next = serveAsked();
  assert.deepEqual(eventsOf(next.out).superseded, ["5"]);
  assert.deepEqual(hcCalls(next.calls, "rm"), [["rm", "--json", "t3"]]);
});

test("a failed claim that works again takes the one slot, and the issue planned beside it waits", () => {
  afterDeps({
    terminals: [drive({ "drive-issues.runs": "1" })],
    failsOnce: DRIVING_EDIT,
  });
  serveAsked();
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.deepEqual(writesTo(got.calls, 6), []);
});

test("a failed label repair, a failed driving removal and a failed clean-up each leave the tick going", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([
      plain(5, { assignees: [ME] }),
      plain(6, { labels: ["doing", "driving"] }),
      plain(7, { state: "CLOSED", closedAt: "2026-12-01T00:00:00Z" }),
      plain(8),
      dashboardIssue(50),
    ]),
    failsOnce: [DRIVING_EDIT, "issue edit 6 --remove-label driving"],
  });
  const entry: LetGo = {
    terminal: "t4",
    issue: 7,
    createdMs: 1,
    error: null,
  };
  writeFileSync(letGoFile, JSON.stringify([entry]));
  mkdirSync(`${letGoFile}.new`);
  try {
    const got = serveAsked();
    assert.equal(got.out["status"], "going");
    assert.deepEqual(couldNot(got.out), ["take driving off 6", "repair the labels of 5"]);
    assert.match(
      reportOf(got.out),
      /^- Could not clean up after the lost run on \S+\/7 this time, .*EISDIR/mu,
    );
    assert.deepEqual(startedIssues(got.out), [8]);
    assert.equal(letGoes().length, 1);
  } finally {
    rmSync(`${letGoFile}.new`, { recursive: true });
  }
  assert.doesNotMatch(reportOf(serveAsked().out), /Could not/u);
  assert.deepEqual(letGoes(), []);
  assert.deepEqual(issueNow(5)?.labels, ["driving"]);
  assert.deepEqual(issueNow(6)?.labels, ["doing"]);
});

test("a tick whose last heartbeat fails after an issue failed is failing and names both", () => {
  const lastHeartbeat = "api -X PATCH repos/o/r/issues/comments/1 *\nIssues: none\n";
  const failingTwice = (labels: Readonly<Record<string, string>> = {}): void => {
    stoppedRun({
      terminals: [drive(labels), stoppedAgo("t3", 5)],
      notes: [note(1, 50, ME, heartbeatBody(ME, [5]), 60_000)],
      failsOnce: [ASK_EDIT, lastHeartbeat],
    });
  };
  failingTwice();
  const asked = serveAsked();
  assert.equal(asked.out["status"], "failing");
  assert.match(reportOf(asked.out), /The first error: ".*HTTP 502/u);
  assert.match(String(failingNow()?.["error"]), /^gh api -X: HTTP 502/u);
  assert.deepEqual(couldNot(asked.out), ["hand back the run on 5"]);
  failingTwice(failingSince(31 * 60_000));
  assert.equal(serveAsked().out["reason"], "failing");
});

test("serve waits a full poll after a failed tick while a held time is past", () => {
  const past = { [HELD]: heldLabel(Date.now() - 60_000, Date.now() - 120_000) };
  setup({ terminals: [drive(past)], waits: { t1: "timeout" }, lsErrors: [SILENT] });
  const got = serveAnswered();
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "120"]]);
  assert.equal(windowReads(got.calls), 2);
  setup({
    terminals: [drive({ ...past, ...failingSince(5 * 60_000) })],
    waits: { t1: "timeout" },
  });
  assert.deepEqual(waitsOf(serveAnswered().ids), [["t1", "t1", "120"]]);
});

test("serve stops herdr when hc prints no JSON", () => {
  setup({ terminals: [drive()], hcText: "not json" });
  const got = ran(["serve"]);
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "herdr"]);
  assert.match(String(got.out["message"]), /hc get t1 did not print JSON: not json/u);
  assert.deepEqual(ghLines(got.calls), []);
});

test("serve stops herdr at once on any other herdr-app error", () => {
  const notRunning =
    "herdr-app: no Herdr window at /tmp/herdr-app.sock: No such file or directory (os error 2)";
  setup({ terminals: [drive()], lsErrors: { stderr: notRunning } });
  const got = serveAsked();
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "herdr"]);
  assert.ok(String(got.out["message"]).includes(notRunning), String(got.out["message"]));
  assert.equal(failingNow(), null);
  assert.deepEqual(ghWrites(got.calls), []);
});

for (const [how, lsErrors] of WINDOW_SILENCES) {
  test(`start stops herdr when the window ${how}`, () => {
    setup({ tabs: { main: ["t0"] }, lsErrors });
    const got = ran(["start"], "t0");
    assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "herdr"]);
    assert.deepEqual(
      got.calls.filter(([command]) => command === "herdr-app"),
      [["herdr-app", "ls"]],
    );
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(hcCalls(got.calls, "label"), []);
  });
}

test("a second drive takes over nothing from a drive whose ticks have failed for 20 minutes", () => {
  setup({
    terminals: [drive(failingSince(20 * 60_000))],
    issues: judged([plain(6, { labels: ["driving"], assignees: [ME] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [6]), 20 * 60_000)],
    lsErrors: SILENT,
  });
  const before = Date.now();
  assert.equal(serveAsked().out["status"], "failing");
  const updated = /^Updated: (?<at>\S+)$/mu.exec(heartbeatOf(ME)?.body ?? "")?.groups?.["at"];
  ranBetween(Date.parse(updated ?? ""), before, Date.now(), 0);
  saveFake({ ...fakeState(), login: "rival", terminals: [drive()], lsErrors: null });
  const rival = serveAsked();
  assert.notEqual(rival.out["status"], "stop");
  assert.deepEqual(writesTo(rival.calls, 6), []);
  assert.deepEqual(issueNow(6)?.assignees, [ME]);
});

test("every stop of serve but not-drive ends the failing streak", () => {
  setup({ terminals: [drive(failingSince(29 * 60_000))] });
  withoutFrontMatter(() => {
    assert.equal(serveAsked().out["reason"], "settings");
  });
  assert.equal(failingNow(), null);
  saveFake({ ...fakeState(), lsErrors: SILENT });
  assert.equal(serveAsked().out["status"], "failing");
  waitingWith("not_found");
  assert.equal(serveAnswered().out["reason"], "herdr");
  assert.equal(failingNow(), null);
});

writeFileSync(join(work, ".git/info/exclude"), "work-reports/\n.claude/worktrees/\n");

const onOrigin = (branch: string): string =>
  git(work, "ls-remote", "--heads", "origin", `refs/heads/${branch}`).trim().split("\t")[0] ?? "";

const hasLocal = (branch: string): boolean => git(work, "branch", "--list", branch).trim() !== "";

type Made = { readonly name: string; readonly path: string; readonly tip: string };

const madeRun = (branch: string | null): Made => {
  const { name, path } = addWorktree(work, "run", "refs/remotes/origin/main");
  if (branch !== null) {
    git(path, "switch", "-q", "-c", branch);
    writeFileSync(join(path, "change"), `${branch}\n`);
    git(path, "add", "change");
    git(path, "commit", "-q", "-m", branch);
    git(path, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);
  }
  mkdirSync(join(path, "work-reports", `report-${name}`), { recursive: true });
  writeFileSync(join(path, "work-reports", `report-${name}`, "log.md"), "log\n");
  writeFileSync(join(path, "uncommitted"), "x\n");
  return { name, path, tip: git(path, "rev-parse", "HEAD").trim() };
};

const prFrom = (
  number: number,
  branch: string,
  oid: string,
  more: Partial<OpenPr> = {},
): OpenPr => ({
  number,
  url: `https://github.com/o/r/pull/${number}`,
  headRefName: branch,
  headRefOid: oid,
  isCrossRepository: false,
  author: { login: ME },
  createdAt: new Date().toISOString(),
  closingIssuesReferences: [{ url: issueUrl(5) }],
  state: "OPEN",
  ...more,
});

const openNow = (): readonly number[] =>
  fakeState()
    .openPrs.filter((pr) => pr.state === "OPEN")
    .map((pr) => pr.number);

const letGoes = (): readonly LetGo[] =>
  existsSync(letGoFile) ? (JSON.parse(readFileSync(letGoFile, "utf8")) as readonly LetGo[]) : [];

const CLEANED = /^- Cleaned up the run on (\S+) that another machine took over\./mu;
const NOT_CLEANED = /^- Could not finish cleaning up the run on (\S+) that/mu;

const letGoRun = (more: {
  readonly issue?: Partial<FakeIssue>;
  readonly terminal?: Terminal;
  readonly openPrs: readonly OpenPr[];
  readonly notes?: readonly Note[];
}): void => {
  setup({
    terminals: [drive(), more.terminal ?? child("t3", "run", 5, true, "working")],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([
      plain(5, { assignees: ["rival"], labels: ["driving"], ...more.issue }),
      dashboardIssue(50),
    ]),
    notes: more.notes ?? [ownNote([5]), member("rival", { going: [goingRun(5)] })],
    openPrs: more.openPrs,
  });
};

const foundLine = ({ path }: Made): string =>
  `  Left the worktree "${path}", which changed after that run started.`;

test("cleaning a lost run closes its pull request, deletes its branches and worktree, and names the other newer worktrees", () => {
  const own = madeRun("feat/own");
  const other = madeRun("feat/other");
  const older = madeRun("feat/older");
  const began = Date.now() - 600_000;
  utimesSync(older.path, new Date(began - 1_000), new Date(began - 1_000));
  letGoRun({
    terminal: { ...child("t3", "run", 5, true, "working"), created_ms: began },
    openPrs: [
      prFrom(9, "feat/own", own.tip),
      prFrom(10, "feat/other", other.tip, {
        closingIssuesReferences: [{ url: issueUrl(6) }],
      }),
    ],
  });
  const first = serveAsked();
  assert.deepEqual(eventsOf(first.out).superseded, ["5"]);
  assert.deepEqual(hcCalls(first.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.ok(existsSync(own.path), "the tick that closes the tab deletes nothing");
  assert.deepEqual(openNow(), [9, 10]);
  assert.deepEqual(letGoes(), [{ terminal: "t3", issue: 5, createdMs: began, error: null }]);
  const second = serveAsked();
  const report = reportOf(second.out);
  assert.equal(CLEANED.exec(report)?.[1], issueUrl(5));
  assert.ok(report.includes("  Closed its pull request https://github.com/o/r/pull/9"));
  assert.ok(report.includes(`  Removed its worktree "${own.path}".`));
  assert.ok(!existsSync(own.path));
  assert.equal(onOrigin("feat/own"), "");
  assert.equal(hasLocal("feat/own"), false);
  assert.ok(
    ghLines(second.calls).includes(
      "pr close 9 --comment **[drive]** Closed: another machine runs #5 now.",
    ),
  );
  assert.deepEqual(writesTo([...first.calls, ...second.calls], 5), []);
  assert.deepEqual(letGoes(), []);
  assert.deepEqual(openNow(), [10]);
  assert.ok(report.includes(foundLine(other)), report);
  assert.ok(!report.includes(older.path), report);
  assert.ok(!report.includes(`"${git(work, "rev-parse", "--show-toplevel").trim()}"`), report);
  assert.ok(existsSync(join(other.path, "uncommitted")) && hasLocal("feat/other"));
  assert.equal(onOrigin("feat/other"), other.tip);
  const third = serveAsked();
  assert.doesNotMatch(reportOf(third.out), CLEANED);
});

test("cleaning a lost run leaves a pull request that is merged, older, for another issue or of another login, and its branch", () => {
  const began = Date.now() - 600_000;
  const kinds: readonly (readonly [string, Partial<OpenPr>])[] = [
    ["merged", { state: "MERGED" }],
    ["older", { createdAt: new Date(began - 60_000).toISOString() }],
    ["issue", { closingIssuesReferences: [{ url: issueUrl(6) }] }],
    ["repo", { closingIssuesReferences: [{ url: "https://github.com/o/other/issues/5" }] }],
    ["login", { author: { login: "ann" } }],
  ];
  const runs = kinds.map(([kind, more], i) => {
    const branch = `feat/not-${kind}`;
    const run = madeRun(branch);
    return { branch, run, pr: prFrom(20 + i, branch, run.tip, more) };
  });
  letGoRun({
    terminal: { ...child("t3", "run", 5, true, "working"), created_ms: began },
    openPrs: runs.map(({ pr }) => pr),
  });
  serveAsked();
  const second = serveAsked();
  assert.deepEqual(openNow(), [21, 22, 23, 24]);
  assert.ok(!ghLines(second.calls).some((line) => line.startsWith("pr close")));
  for (const { branch, run } of runs) {
    assert.equal(onOrigin(branch), run.tip, branch);
    assert.ok(existsSync(join(run.path, "uncommitted")) && hasLocal(branch), branch);
  }
  assert.deepEqual(letGoes(), []);
});

test("cleaning a lost run finds its pull request behind more than 200 newer ones", () => {
  const run = madeRun("feat/far");
  const began = Date.now() - 600_000;
  letGoRun({
    terminal: { ...child("t3", "run", 5, true, "working"), created_ms: began },
    openPrs: [
      prFrom(9, "feat/far", run.tip, { createdAt: new Date(began + 1_000).toISOString() }),
      ...Array.from({ length: 250 }, (_, i) =>
        prFrom(100 + i, `feat/new-${i}`, run.tip, { author: { login: "ann" } }),
      ),
    ],
  });
  serveAsked();
  serveAsked();
  assert.ok(!openNow().includes(9));
  assert.equal(onOrigin("feat/far"), "");
  assert.ok(!existsSync(run.path) && !hasLocal("feat/far"));
});

test("a lost run with no pull request deletes nothing and has its worktree named", () => {
  const run = madeRun("feat/no-pr");
  letGoRun({ openPrs: [] });
  serveAsked();
  const report = reportOf(serveAsked().out);
  assert.match(report, CLEANED);
  assert.ok(report.includes(foundLine(run)), report);
  assert.doesNotMatch(report, /Closed its|Deleted its|Removed its/u);
  assert.ok(existsSync(join(run.path, "uncommitted")) && hasLocal("feat/no-pr"));
  assert.equal(onOrigin("feat/no-pr"), run.tip);
  assert.deepEqual(letGoes(), []);
});

test("cleaning a lost run whose pull request goes from the default branch closes it and deletes no branch or worktree", () => {
  const tip = git(work, "rev-parse", "origin/main").trim();
  letGoRun({ openPrs: [prFrom(9, "main", tip)] });
  serveAsked();
  assert.match(reportOf(serveAsked().out), CLEANED);
  assert.deepEqual(openNow(), []);
  assert.equal(onOrigin("main"), tip);
  assert.ok(hasLocal("main") && existsSync(work));
});

test("cleaning a lost run whose conflicts were resolved in a second, detached worktree names that worktree", () => {
  const run = madeRun("feat/resolved");
  const second = madeRun(null);
  git(second.path, "checkout", "-q", "--detach", "refs/remotes/origin/feat/resolved");
  git(second.path, "commit", "-q", "--allow-empty", "-m", "bring the base in");
  git(second.path, "push", "-q", "origin", "HEAD:refs/heads/feat/resolved");
  const tip = git(second.path, "rev-parse", "HEAD").trim();
  letGoRun({ openPrs: [prFrom(9, "feat/resolved", tip)] });
  serveAsked();
  const report = reportOf(serveAsked().out);
  assert.match(report, CLEANED);
  assert.deepEqual(openNow(), []);
  assert.equal(onOrigin("feat/resolved"), "");
  assert.ok(!existsSync(run.path));
  assert.ok(hasLocal("feat/resolved"), "a local branch behind the pull request stays");
  assert.ok(existsSync(join(second.path, "uncommitted")));
  assert.ok(report.includes(foundLine(second)), report);
});

test("cleaning a lost run that stopped in the middle of a rebase or a bisect keeps its branch, names its worktree and ends", () => {
  const base = git(
    work,
    "commit-tree",
    "origin/main^{tree}",
    "-p",
    "origin/main",
    "-m",
    "base",
  ).trim();
  const stopped: readonly (readonly [string, readonly string[]])[] = [
    ["rebase", ["rebase", "--exec", "false", base]],
    ["bisect", ["bisect", "start", "HEAD", "HEAD~1"]],
  ];
  for (const [kind, args] of stopped) {
    const branch = `feat/mid-${kind}`;
    const run = madeRun(branch);
    gitResult(run.path, ...args);
    if (kind === "bisect") {
      git(run.path, "checkout", "-q", "--detach");
    }
    assert.equal(git(run.path, "branch", "--show-current").trim(), "", kind);
    letGoRun({ openPrs: [prFrom(9, branch, run.tip)] });
    serveAsked();
    const report = reportOf(serveAsked().out);
    assert.match(report, CLEANED, kind);
    assert.ok(report.includes(foundLine(run)), report);
    assert.deepEqual(openNow(), [], kind);
    assert.equal(onOrigin(branch), "", kind);
    assert.ok(existsSync(join(run.path, "uncommitted")) && hasLocal(branch), kind);
    assert.deepEqual(letGoes(), [], kind);
  }
});

test("a run whose terminal ended while the machine was down is cleaned after start", () => {
  const made = madeRun("feat/down");
  setup({
    tabs: { main: ["t0"], "drive-issues": ["t9"] },
    terminals: [
      { ...drive(), agent: null },
      child("t3", "run", 5, false, null),
      child("t2", "deps", null, false, null),
    ],
    issues: judged([plain(5, { assignees: ["rival"], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [member("rival", { going: [goingRun(5)] })],
    openPrs: [prFrom(9, "feat/down", made.tip)],
  });
  assert.equal(ran(["start"], "t0").out["status"], "restarted");
  assert.deepEqual(
    letGoes().map((entry) => entry.terminal),
    ["t3"],
  );
  assert.ok(existsSync(made.path));
  const got = serveAsked("t9");
  assert.match(reportOf(got.out), CLEANED);
  assert.ok(!existsSync(made.path) && !hasLocal("feat/down"));
  assert.equal(onOrigin("feat/down"), "");
  assert.deepEqual(openNow(), []);
});

test("a run that stops after another machine closed its issue is told as lost and cleaned", () => {
  const made = madeRun("feat/late");
  letGoRun({
    issue: { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" },
    terminal: child("t3", "run", 5, true, "done", Date.parse("2026-12-02T00:00:10Z")),
    openPrs: [prFrom(9, "feat/late", made.tip)],
  });
  const first = serveAsked();
  assert.deepEqual(eventsOf(first.out).superseded, ["5"]);
  assert.deepEqual(eventsOf(first.out).closed, []);
  assert.match(reportOf(serveAsked().out), CLEANED);
  assert.ok(!existsSync(made.path) && !hasLocal("feat/late"));
  assert.equal(onOrigin("feat/late"), "");
  assert.deepEqual(openNow(), []);
});

test("a run a person took with doing keeps its worktree, branch and pull request, on a planned issue too", () => {
  const cases = [ME, "ann", "rival"].flatMap((login) =>
    [[], ["planned"]].map((own) => ({ login, own })),
  );
  for (const [i, { login, own }] of cases.entries()) {
    const branch = `feat/person-${i}`;
    const made = madeRun(branch);
    letGoRun({
      issue: { assignees: [login], labels: [...own, "driving", "doing"] },
      openPrs: [prFrom(9, branch, made.tip)],
    });
    assert.deepEqual(eventsOf(serveAsked().out).superseded, ["5"], login);
    assert.equal(letGoes().length, 1);
    serveAsked();
    assert.deepEqual(letGoes(), []);
    assert.ok(existsSync(join(made.path, "uncommitted")) && hasLocal(branch));
    assert.equal(onOrigin(branch), made.tip);
    assert.deepEqual(openNow(), [9]);
    assert.equal(git(made.path, "status", "--porcelain").trim(), "?? uncommitted");
  }
});

test("cleaning leaves a branch of the same name whose commit on origin is not the run's", () => {
  const made = madeRun("feat/same");
  const theirs = git(
    work,
    "commit-tree",
    "origin/main^{tree}",
    "-p",
    "origin/main",
    "-m",
    "theirs",
  ).trim();
  git(work, "push", "-q", "--force", "origin", `${theirs}:refs/heads/feat/same`);
  letGoRun({
    openPrs: [
      prFrom(9, "feat/same", made.tip),
      prFrom(10, "feat/same", made.tip, { isCrossRepository: true }),
      prFrom(11, "feat/same", theirs, { author: { login: "rival" } }),
    ],
  });
  serveAsked();
  serveAsked();
  assert.equal(onOrigin("feat/same"), theirs);
  assert.deepEqual(openNow(), [10, 11]);
  assert.ok(!existsSync(made.path) && !hasLocal("feat/same"));
  assert.deepEqual(letGoes(), []);
});

test("a cleaning that failed after the close deletes the branch in the next tick, and is told once", () => {
  const made = madeRun("feat/partway");
  letGoRun({ openPrs: [prFrom(9, "feat/partway", made.tip)] });
  serveAsked();
  const origin = join(tmp, "origin.git");
  git(origin, "config", "receive.denyDeletes", "true");
  try {
    const failed = reportOf(serveAsked().out);
    assert.match(failed, NOT_CLEANED);
    assert.match(failed, /deletion prohibited/u);
    assert.deepEqual(openNow(), []);
    assert.ok(existsSync(made.path));
    assert.match(letGoes()[0]?.error ?? "", /deletion prohibited/u);
    const again = reportOf(serveAsked().out);
    assert.doesNotMatch(again, NOT_CLEANED);
    assert.doesNotMatch(again, CLEANED);
  } finally {
    git(origin, "config", "--unset", "receive.denyDeletes");
  }
  assert.match(reportOf(serveAsked().out), CLEANED);
  assert.ok(!existsSync(made.path) && !hasLocal("feat/partway"));
  assert.equal(onOrigin("feat/partway"), "");
  assert.deepEqual(letGoes(), []);
});

const labelEvent = (event: string, actor: string, more: Partial<LabelEvent> = {}): LabelEvent => ({
  event,
  actor,
  label: null,
  body: null,
  ...more,
});

const LOST_RETURN: readonly LabelEvent[] = [
  labelEvent("assigned", ME),
  labelEvent("labeled", ME, { label: "driving" }),
  labelEvent("commented", "rival", { body: "**[drive]** Returned: the run stopped." }),
  labelEvent("commented", "ann", { body: "hello" }),
  labelEvent("labeled", "rival", { label: "ask" }),
  labelEvent("unlabeled", "rival", { label: "driving" }),
];

const heldRun = (labels: readonly string[], events: readonly LabelEvent[]): void => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: [ME], labels: [...labels] }), dashboardIssue(50)]),
    notes: [ownNote([5]), member("rival")],
    labelEvents: { 5: events },
  });
};

test("the holding drive puts driving back and takes off the ask of a lost return", () => {
  for (const labels of [["ask"], ["driving", "ask"], []]) {
    heldRun(labels, LOST_RETURN);
    const got = serveAsked();
    assert.deepEqual(issueNow(5)?.labels, ["driving"], JSON.stringify(labels));
    assert.deepEqual(issueNow(5)?.assignees, [ME]);
    assert.deepEqual(hcCalls(got.calls, "kill"), []);
    assert.match(ownComment(), /^Issues: #5$/mu);
    assert.deepEqual(writesTo(serveAsked().calls, 5), []);
  }
});

test("the holding drive keeps an ask a person added", () => {
  for (const actor of ["ann", ME]) {
    heldRun(
      ["driving", "ask"],
      [
        ...LOST_RETURN,
        labelEvent("unlabeled", ME, { label: "ask" }),
        labelEvent("labeled", actor, { label: "ask" }),
      ],
    );
    const got = serveAsked();
    assert.deepEqual(issueNow(5)?.labels, ["driving", "ask"], actor);
    assert.deepEqual(writesTo(got.calls, 5), []);
  }
});

test("the holding drive keeps the ask another drive added for ambiguous labels", () => {
  withSettings(PLAIN_MAP, () => {
    heldRun(
      [...BOTH, "driving", "ask"],
      [
        labelEvent("commented", "rival", { body: renderAmbiguousComment(BOTH) }),
        labelEvent("labeled", "rival", { label: "ask" }),
      ],
    );
    const got = serveAsked();
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.deepEqual(hcCalls(got.calls, "kill"), []);
    assert.match(ownComment(), /^Issues: #5$/mu);
  });
});

test("a dropped takeover deletes nothing and the issue starts again", () => {
  const made = madeRun("feat/dropped");
  letGoRun({
    issue: { assignees: [ME] },
    openPrs: [prFrom(9, "feat/dropped", made.tip)],
    notes: [ownNote([5]), note(2, 50, "rival", taking(heartbeatBody("rival", []), 5, ME), 1_000)],
  });
  assert.deepEqual(eventsOf(serveAsked().out).superseded, ["5"]);
  serveAsked();
  assert.equal(letGoes().length, 1, "the entry waits while the takeover is announced");
  const now = fakeState();
  saveFake({ ...now, notes: now.notes.filter((n) => n.login !== "rival") });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.deepEqual(letGoes(), []);
  assert.ok(existsSync(made.path) && hasLocal("feat/dropped"));
  assert.equal(onOrigin("feat/dropped"), made.tip);
  assert.deepEqual(openNow(), [9]);
});

test("an issue GitHub no longer has leaves its entry waiting and stops no tick", () => {
  letGoRun({ openPrs: [] });
  serveAsked();
  const now = fakeState();
  saveFake({ ...now, issues: now.issues.filter((i) => i.number !== 5) });
  assert.equal(serveAsked().out["status"], "idle");
  assert.equal(letGoes().length, 1);
});

const PLUGIN = "drive-issues.plugin";
const MOVES = "drive-issues.moves";

const byOld: Way = calledIn(oldDrive);

const UPDATE_CALL = [
  "claude",
  "plugin",
  "update",
  "drive-issues@annetaan",
  "--scope",
  "user",
  "--json",
] as const;

const updateSaid = (outcome: string, message = "m"): string =>
  `${JSON.stringify({ command: "update", outcome, message })}\n`;

const UPDATED: FakePlugin["update"] = { code: 0, stdout: updateSaid("ok"), gives: NEW };

const autoUpdatesSet = (autoUpdate: boolean): void => {
  mkdirSync(join(home, ".claude/plugins"), { recursive: true });
  writeFileSync(
    join(home, ".claude/plugins/known_marketplaces.json"),
    JSON.stringify({ annetaan: { autoUpdate } }),
  );
};

type MoveSetup = {
  readonly versions?: readonly string[];
  readonly update?: FakePlugin["update"];
  readonly notes?: readonly Note[];
  readonly lastRun?: string;
  readonly broken?: Answers;
  readonly autoUpdate?: boolean;
  readonly labels?: Readonly<Record<string, string>>;
  readonly depsDue?: boolean;
};

const oldDriveWith = (more: MoveSetup): void => {
  brokenNew = more.broken ?? {};
  answeredByNew = [];
  autoUpdatesSet(more.autoUpdate ?? true);
  setup({
    terminals: [drive(more.labels ?? {}, 30, copyOf(OLD)), child("t3", "run", 6, true, "working")],
    tabs: { "drive-issues": ["t1"], "#6": ["t3"] },
    issues: [
      ...judged([plain(5), plain(6, { labels: ["driving"], assignees: [ME] })]),
      ...(more.depsDue === true ? [plain(7)] : []),
      dashboardIssue(50),
      { ...depsDashboardIssue(60), body: depsRanBy(more.lastRun ?? OLD) },
    ],
    notes: more.notes ?? [],
    plugin: {
      versions: more.versions ?? [OLD],
      copies,
      update: more.update ?? UPDATED,
    },
  });
};

const otherOn = (version: string, more: Partial<HeartbeatInput> = {}, agoMs = 60_000): Note =>
  note(
    1,
    50,
    "other",
    heartbeatBody("other", [], { version: { version, released: true }, free: 0, ...more }),
    agoMs,
  );

const theRun = (): Terminal | undefined => fakeState().terminals.find((t) => t.address === "t3");

const updateCalls = (calls: readonly (readonly string[])[]): readonly (readonly string[])[] =>
  calls.filter(([command, , verb]) => command === "claude" && verb === "update");

const MOVED = `The drive moved from plugin ${OLD} to ${NEW}. Its runs go on.`;

const minutesPass = (ms: number): void => {
  changed("t1", (t) => ({
    ...t,
    labels: {
      ...t.labels,
      [MOVES]: (t.labels[MOVES] ?? "").replaceAll(
        /"atMs":(\d+)/gu,
        (_, at: string) => `"atMs":${Number(at) - ms}`,
      ),
    },
  }));
};

const startsNothing = (got: ReturnType<typeof ran>): void => {
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(
    hcCalls(got.calls, "kill").concat(hcCalls(got.calls, "rm")),
    [],
    "the going run is left alone",
  );
  assert.equal(theRun()?.state, "live");
};

const isHeldBack = (got: ReturnType<typeof ran>, why: string, needs = NEW): void => {
  startsNothing(got);
  assert.match(ownComment(), /^Runs: 1 going, 0 of 2 free$/mu);
  assert.ok(ownComment().split("\n").includes(`Needs: ${needs}: ${why}`), ownComment());
  assert.ok(
    versionsIn(50).includes(`- \`${ME}\`: ${OLD}, needs ${needs} and starts nothing: \`${why}\``),
    versionsIn(50).join("\n"),
  );
};

const STOP = "drive-issues.stop";
const ROLE = "drive-issues.role";

const startsNoWork = (got: ReturnType<typeof ran>): void => {
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.ok(!ghLines(got.calls).some((line) => line.includes("--add-assignee")));
};

const isLastTick = (got: ReturnType<typeof ran>): string => {
  startsNoWork(got);
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "stopped"]);
  const labels = driveLabelsNow();
  assert.deepEqual([labels[STOP], labels[ROLE]], ["stopped", undefined]);
  return String(got.out["message"]);
};

const stopDrive = (): ReturnType<typeof ran> => ran(["stop"], "t0");

const stoppable = (more: Partial<Parameters<typeof setup>[0]> = {}): void => {
  setup({
    tabs: { main: ["t0"], "drive-issues": ["t1"], later: ["t9"], "#6": ["t3"], "#7": ["t4"] },
    terminals: [drive()],
    issues: judged([plain(5), dashboardIssue(50)]),
    ...more,
  });
};

const onItsWay = (issue: number): FakeIssue =>
  plain(issue, { labels: ["driving"], assignees: [ME] });

test("stop with no run going ends the drive in its next tick", () => {
  stoppable();
  const asked = stopDrive();
  assert.equal(asked.out["status"], "stopping");
  assert.match(reportOf(asked.out), /^Nothing of it works, so it ends without waiting/mu);
  assert.deepEqual(hcCalls(asked.calls, "label"), [["label", "--json", "t1", `${STOP}=asked`]]);
  assert.deepEqual(ghLines(asked.calls), []);
  assert.deepEqual(hcCalls(stopDrive().calls, "label"), []);
  waitingWith("timeout");
  const message = isLastTick(serveAnswered());
  assert.match(
    message,
    /^The drive stopped: it was asked to stop, and none of its runs is left\.$/mu,
  );
  assert.match(message, /^\/drive-issues:drive starts a new drive\./mu);
  assert.match(message, /^Nothing waits on you\.$/mu);
  assert.doesNotMatch(message, /goes on with a tick/u);
  assert.ok(ownComment().split("\n").includes("Stop: stopped"), ownComment());
  assert.ok(versionsIn(50).includes(`- \`${ME}\`: ${OWN_VERSION}, stopped`));
});

const stopsWithTwoRuns = (): void => {
  stoppable({
    terminals: [
      drive({ "drive-issues.runs": "4" }),
      child("t3", "run", 6, true, "working"),
      child("t4", "run", 7, true, "working"),
    ],
    issues: [...judged([onItsWay(6), onItsWay(7), plain(8), dashboardIssue(50)]), plain(9)],
  });
  const asked = stopDrive();
  assert.match(reportOf(asked.out), /^It ends once these are done: #6, #7\.$/mu);
};

const nextTick = (): ReturnType<typeof ran> => {
  waitingWith("timeout");
  return serveAnswered();
};

const waitsOnly = (got: ReturnType<typeof ran>, issues: readonly number[]): void => {
  startsNoWork(got);
  assert.deepEqual(usageCalls(got.calls), []);
  assert.equal(got.out["status"], "stopping");
  assert.deepEqual(
    [...reportOf(got.out).matchAll(/^- (?<url>https\S+)$/gmu)].map(
      (found) => found.groups?.["url"],
    ),
    issues.map(issueUrl),
  );
  const names = issues.map((n) => `#${n}`).join(", ") || "nothing";
  const lines = ownComment().split("\n");
  assert.ok(lines.includes(`Stop: stopping, waits for ${names}`), ownComment());
  assert.ok(
    versionsIn(50).includes(`- \`${ME}\`: ${OWN_VERSION}, stopping, waits for ${names}`),
    versionsIn(50).join("\n"),
  );
};

test("stop with runs going starts nothing, closes and returns them, and then ends", () => {
  stopsWithTwoRuns();
  waitsOnly(nextTick(), [6, 7]);
  assert.match(ownComment(), /^Runs: 2 going, 0 of 4 free$/mu);
  waitingWith("news");
  assert.deepEqual(serveAnswered().out, { status: "stopping", report: "" });
  issueChanged(6, (found) => ({ ...found, state: "CLOSED", closedAt: "1970-01-01T00:00:00Z" }));
  changed("t3", (t) => ({ ...t, status: { state: "done" } }));
  const closing = nextTick();
  assert.deepEqual(eventsOf(closing.out).closed, ["run 6"]);
  waitsOnly(closing, [7]);
  changed("t4", (t) => ({ ...t, status: { state: "blocked", kind: "question" } }));
  const returning = nextTick();
  assert.equal(eventsOf(returning.out).returned.length, 1);
  waitsOnly(returning, []);
  assert.match(reportOf(returning.out), /it ends at its next tick\.$/mu);
  assert.match(ownComment(), /^Runs: 0 going, 0 of 4 free$/mu);
  assert.deepEqual(issueNow(7)?.labels, ["ask"]);
  isLastTick(nextTick());
  assert.deepEqual([issueNow(8)?.assignees, issueNow(8)?.labels], [[], []]);
});

test("a stopping drive waits for its deps", () => {
  stoppable({ terminals: [drive(), child("t2", "deps", null, true, "working")] });
  assert.match(reportOf(stopDrive().out), /^It ends once these are done: deps\.$/mu);
  const got = nextTick();
  startsNoWork(got);
  assert.match(reportOf(got.out), /^- deps$/mu);
  assert.ok(ownComment().split("\n").includes("Stop: stopping, waits for deps"));
  changed("t2", (t) => ({ ...t, status: { state: "done" } }));
  assert.equal(nextTick().out["status"], "stopping");
  isLastTick(nextTick());
});

test("a return that fails keeps a stopping drive going until it is done", () => {
  stoppable({
    terminals: [
      drive(),
      { ...child("t3", "run", 6, true, null), status: { state: "blocked", kind: "question" } },
    ],
    issues: judged([onItsWay(6), dashboardIssue(50)]),
    failsOnce: "issue edit 6 --add-label ask",
  });
  stopDrive();
  const failed = nextTick();
  assert.match(reportOf(failed.out), /^- Could not hand back the run on \S+\/6 this time/mu);
  waitsOnly(failed, [6]);
  const again = nextTick();
  assert.equal(eventsOf(again.out).returned.length, 1);
  waitsOnly(again, []);
  isLastTick(nextTick());
});

test("a drive held for usage that is asked to stop shows no hold, but 0 free slots, to its last tick", () => {
  stoppable({
    terminals: [drive(), child("t3", "run", 6, true, "working")],
    issues: judged([onItsWay(6), plain(5), dashboardIssue(50)]),
    usage: FULL,
  });
  assert.equal(serveAsked().out["status"], "held");
  assert.match(ownComment(), /^Runs: 1 going, held until /mu);
  stopDrive();
  const got = nextTick();
  waitsOnly(got, [6]);
  assert.match(ownComment(), /^Runs: 1 going, 0 of 2 free$/mu);
  assert.equal(driveLabelsNow()[HELD], undefined);
  issueChanged(6, (found) => ({ ...found, state: "CLOSED", closedAt: "1970-01-01T00:00:00Z" }));
  changed("t3", (t) => ({ ...t, status: { state: "done" } }));
  waitsOnly(nextTick(), []);
  isLastTick(nextTick());
  assert.match(ownComment(), /^Runs: 0 going, 0 of 2 free$/mu);
});

test("a stop asked while a tick runs starts no further run", () => {
  stoppable({
    issues: judged([plain(5), plain(6), dashboardIssue(50)]),
    relabels: [{ after: "hc run*", labels: { [STOP]: "asked" } }],
  });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.equal(hcCalls(got.calls, "run").length, 1);
  assert.deepEqual([issueNow(6)?.assignees, issueNow(6)?.labels], [[], []]);
  waitsOnly(nextTick(), [5]);
});

test("start takes a stop back, and opens a new drive when the drive ended meanwhile", () => {
  stoppable();
  stopDrive();
  const back = ran(["start"], "t0");
  assert.equal(back.out["status"], "running");
  assert.match(reportOf(back.out), /It was stopping, and now it goes on\.$/mu);
  assert.deepEqual(hcCalls(back.calls, "label"), [["label", "--json", "t1", `${STOP}=`]]);
  assert.deepEqual(startedIssues(nextTick().out), [5]);
  stopDrive();
  const more = ran(["start", "runs=3", "keep=20"], "t0");
  assert.equal(hcCalls(more.calls, "label").length, 1);
  assert.deepEqual(
    [driveLabelsNow()[STOP], runsOf(more.out), keptOf(more.out)],
    [undefined, "3", "20"],
  );

  stoppable();
  stopDrive();
  saveFake({
    ...fakeState(),
    relabels: [{ after: "hc get --json t1", labels: { [STOP]: "stopped", [ROLE]: "" } }],
  });
  const opened = ran(["start"], "t0");
  assert.equal(opened.out["status"], "started");
  assert.deepEqual(hcCalls(opened.calls, "kill"), []);
  assert.equal(fakeState().terminals.find((t) => t.address === "t1")?.state, "live");
  assert.equal(fakeState().terminals.find((t) => t.address === "t9")?.labels[ROLE], "drive");
  assert.equal(serveAsked().out["reason"], "stopped");
});

test("a stop taken back while the last tick runs lets the drive go on", () => {
  stoppable({ issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50)]) });
  stopDrive();
  waitingWith("timeout", { relabels: [{ after: "gh pr list*merged", labels: { [STOP]: "" } }] });
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "idle", report: "" });
  assert.equal(driveLabelsNow()[ROLE], "drive");
  const next = ran(["serve"]);
  assert.deepEqual(hcCalls(next.calls, "wait"), []);
  assert.match(reportOf(next.out), /^Nothing works and nothing can start\.$/mu);
  assert.doesNotMatch(ownComment(), /^Stop: /mu);
});

test("stop with no live drive says there is nothing to stop and writes nothing", () => {
  const cases: readonly (readonly Terminal[])[] = [
    [],
    [{ ...drive(), agent: null }],
    [drive({ [STOP]: "stopped", [ROLE]: "gone" })],
  ];
  for (const terminals of cases) {
    stoppable({ terminals });
    const before = fakeState();
    const got = stopDrive();
    assert.equal(got.out["status"], "none");
    assert.match(reportOf(got.out), /there is nothing to stop\.$/u);
    assert.deepEqual(fakeState(), before);
    assert.deepEqual(ghLines(got.calls), []);
  }
});

test("start and stop find a drive whose agent is drive", () => {
  stoppable();
  const running = ran(["start"], "t0");
  assert.equal(running.out["status"], "running");
  assert.equal(
    running.calls.some((call) => call[1] === "do"),
    false,
  );
  assert.deepEqual(hcCalls(running.calls, "kill"), []);
  assert.equal(stopDrive().out["status"], "stopping");
  assert.equal(driveLabelsNow()[STOP], "asked");
  stoppable({ terminals: [{ ...drive(), agent: "zsh" }] });
  assert.equal(stopDrive().out["status"], "none");
  const again = ran(["start"], "t0");
  assert.equal(again.out["status"], "restarted");
  assert.deepEqual(hcCalls(again.calls, "kill"), [["kill", "--json", "t1"]]);
});

const PROGRAMS = [
  { agent: "claude-code", name: "claude", status: { app: "claude-code", state: "working" } },
  { agent: null, name: "vim", status: null },
] as const;

test("start ends no tab of an ended drive that runs another program, whichever it is", () => {
  for (const { agent, name, status } of PROGRAMS) {
    stoppable({
      terminals: [
        { ...drive(), agent, status, pid: 100, foreground: { name, pid: 200 } },
        child("t3", "run", 6, true, "working"),
        child("t4", "run", 7, false, null),
      ],
    });
    const { terminals } = fakeState();
    for (const args of [["start"], ["start", "runs=3", "keep=20"]]) {
      const got = ran(args, "t0");
      assert.deepEqual(got.out, {
        status: "stop",
        reason: "occupied",
        message: stopMessage("occupied", "start", `${name} in terminal t1`),
      });
      for (const command of ["kill", "rm", "label"]) {
        assert.deepEqual(hcCalls(got.calls, command), []);
      }
      assert.ok(!got.calls.some((call) => call[1] === "do"));
      assert.deepEqual(fakeState().terminals, terminals);
    }
    changed("t1", (t) => ({
      ...t,
      agent: null,
      status: null,
      foreground: { name: "zsh", pid: 100 },
    }));
    const again = ran(["start"], "t0");
    assert.equal(again.out["status"], "restarted");
    assert.deepEqual(hcCalls(again.calls, "kill"), [["kill", "--json", "t1"]]);
  }
});

test("start keeps a live drive, whose own program is in the foreground of its tab", () => {
  stoppable({
    terminals: [{ ...drive(), pid: 100, foreground: { name: "node", pid: 200 } }],
  });
  const got = ran(["start"], "t0");
  assert.equal(got.out["status"], "running");
  assert.deepEqual(hcCalls(got.calls, "kill"), []);
});

test("stop finds no drive in a tab that runs another program, and writes nothing", () => {
  for (const { agent, name, status } of PROGRAMS) {
    stoppable({
      terminals: [{ ...drive(), agent, status, pid: 100, foreground: { name, pid: 200 } }],
    });
    const before = fakeState();
    const got = stopDrive();
    assert.equal(got.out["status"], "none");
    assert.deepEqual(fakeState(), before);
    assert.deepEqual(ghLines(got.calls), []);
  }
});

test("start and stop wake a drive in error, and send nothing to any other", () => {
  const TICKS = /^It sees the stop at its next tick, within about 2 minutes\.$/mu;
  const SILENT =
    /^It runs no tick now\. Type something in its tab and press Enter so that it sees the stop\.$/mu;
  const WOKEN = /It had stopped ticking, and now it ticks again\.$/mu;
  const cases = [
    ["idle", false, SILENT],
    ["done", false, SILENT],
    ["error", true, TICKS],
    ["working", false, TICKS],
    ["blocked", false, SILENT],
    [null, false, SILENT],
  ] as const;
  for (const [state, wakes, told] of cases) {
    const status = state === null ? null : { state };
    const sent = wakes ? [["send", "--json", "t1", "tick again"]] : [];
    const labelledFirst = ({ calls }: ReturnType<typeof ran>): void => {
      const at = (command: string): number => calls.findIndex((call) => call[1] === command);
      assert.ok(at("label") !== -1);
      assert.ok(!wakes || at("label") < at("send"));
    };
    stoppable({ terminals: [{ ...drive(), status }] });
    const stopping = stopDrive();
    assert.equal(stopping.out["status"], "stopping");
    assert.deepEqual(hcCalls(stopping.calls, "send"), sent, `stop ${state}`);
    assert.match(reportOf(stopping.out), told);
    labelledFirst(stopping);
    const starting = ran(["start", "runs=3"], "t0");
    assert.equal(starting.out["status"], "running");
    assert.deepEqual(hcCalls(starting.calls, "send"), sent, `start ${state}`);
    assert.equal(WOKEN.test(reportOf(starting.out)), wakes);
    labelledFirst(starting);
  }
});

type LoopWay = {
  readonly input?: string;
  readonly program?: readonly string[];
  readonly env?: Env;
};

const looped = ({ input = "", program = [script], env: more = {} }: LoopWay = {}): string => {
  const [command = "", ...args] = program;
  const result = spawnSync(command, [...args, "loop"], {
    cwd: work,
    env: asTerminal({ ...executables, ...more }, "t1"),
    encoding: "utf8",
    input,
  });
  assert.deepEqual([result.status, result.stderr], [0, ""]);
  return result.stdout;
};

const WORKS = "\u001B]7501;app=drive-issues:state=working\u001B\\";
const WAITS = "\u001B]7501;app=drive-issues:state=error\u001B\\";

const timeless = (printed: string): string =>
  printed.replaceAll(/^(?<state>.*?)\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/gmu, "$<state><time>");

const MENDABLE = `<time>\n${stopMessage("settings", "serve", NO_FRONT_MATTER)}\n\n`;

test("loop prints the reports of serve and ends once the drive has stopped", () => {
  stoppable({
    issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50)]),
    waits: { t1: ["news", "timeout"] },
    relabels: [
      { after: "hc wait*", labels: {} },
      { after: "hc wait*", labels: { [STOP]: "asked" } },
    ],
  });
  rmSync(idsFile, { force: true });
  const printed = timeless(looped());
  assert.equal(waitsOf(readLog<readonly (string | null)[]>(idsFile)).length, 2);
  const [state, first = "", last = "", ...more] = printed.split("<time>\n");
  assert.deepEqual([state, more], [WORKS, []]);
  assert.match(first, /^Nothing works and nothing can start\.\n/u);
  assert.match(first, /\nDashboard: https:\/\/github\.com\/o\/r\/issues\/50\n\n$/u);
  assert.match(last, /^The drive stopped: it was asked to stop, and none of its runs is left\.\n/u);
  assert.match(last, /[^\n]\n\n$/u);
  assert.equal(driveLabelsNow()[STOP], "stopped");
});

test("loop waits for a line after a stop that can be mended and ends at the end of input", () => {
  stoppable({ terminals: [drive(), child("t3", "run", 6, true, "working")] });
  const run = theRun();
  withoutFrontMatter(() => {
    assert.equal(
      timeless(looped({ input: "tick again\n" })),
      `${WORKS}${MENDABLE}${WAITS}${WORKS}${MENDABLE}${WAITS}`,
    );
  });
  assert.deepEqual(theRun(), run);
  assert.equal(driveLabelsNow()[ROLE], "drive");
});

const withoutDriveScript = (name: string): readonly string[] => {
  const gone = join(realpathSync(tmp), name);
  cpSync(plugin, gone, { recursive: true });
  rmSync(join(gone, DRIVE_SCRIPT));
  return [join(gone, "scripts/ts.sh"), join(gone, "skills/drive/scripts/drive.ts")];
};

test("loop goes on in the labelled copy when its own is gone", () => {
  const program = withoutDriveScript("gone");
  stoppable({ terminals: [drive({}, 10, copyOf(NEW))] });
  withoutFrontMatter(() => {
    assert.equal(timeless(looped({ program })), `${WORKS}${MENDABLE}${WAITS}`);
  });
});

test("loop gives serve an environment in which git and ssh ask nothing in the tab", () => {
  const program = withoutDriveScript("gone-too");
  const telling = join(realpathSync(tmp), "telling");
  mkdirSync(join(telling, "skills/drive/scripts"), { recursive: true });
  writeFileSync(
    join(telling, DRIVE_SCRIPT),
    `#!/usr/bin/env bash
printf '{"status":"stop","reason":"stopped","message":"%s %s %s"}' "$GIT_TERMINAL_PROMPT" "$SSH_ASKPASS_REQUIRE" "$SSH_ASKPASS"
`,
    { mode: 0o755 },
  );
  stoppable({ terminals: [drive({}, 10, telling)] });
  const told = (askpass: string | undefined): string =>
    timeless(looped({ program, env: { SSH_ASKPASS: askpass } }));
  assert.equal(told(undefined), `${WORKS}<time>\n0 force false\n\n`);
  assert.equal(told("/my/askpass"), `${WORKS}<time>\n0 force /my/askpass\n\n`);
});

test("loop calls serve only once its terminal is labelled as the drive", () => {
  const labelled = drive({ [STOP]: "asked" });
  stoppable({
    terminals: [{ ...labelled, labels: {} }],
    relabels: [
      { after: "hc get --json t1", labels: {} },
      { after: "hc get --json t1", labels: labelled.labels },
    ],
  });
  assert.match(looped(), /The drive stopped: it was asked to stop/u);
});

test("loop outside a herdr-core terminal stops not-drive, and it takes no argument", () => {
  stoppable();
  const got = ran(["loop"], null);
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "not-drive"]);
  const result = started(["loop", "now"], "t1");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^drive: loop takes no argument$/mu);
});

test("serve of a drive that has stopped runs no tick", () => {
  stoppable();
  stopDrive();
  isLastTick(nextTick());
  const got = serveAsked();
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "stopped"]);
  assert.deepEqual(ghLines(got.calls), []);
  assert.deepEqual(hcCalls(got.calls, "wait"), []);
});

test("start after a stop opens a new drive beside the old tab", () => {
  stoppable();
  stopDrive();
  isLastTick(nextTick());
  const opened = ran(["start"], "t0");
  assert.equal(opened.out["status"], "started");
  assert.deepEqual(hcCalls(opened.calls, "kill"), []);
  const tick = serveAsked("t9");
  assert.deepEqual(startedIssues(tick.out), [5]);
  assert.equal(fakeState().terminals.find((t) => t.address === "t1")?.state, "live");
});

test("stop takes no argument", () => {
  stoppable();
  for (const args of [["now"], ["runs=2"]]) {
    const result = started(["stop", ...args], "t0");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^drive: stop takes no argument$/mu);
  }
  assert.equal(driveLabelsNow()[STOP], undefined);
});

test("stop works outside Herdr.app and names itself when it fails", () => {
  stoppable();
  assert.equal(ran(["stop"], null).out["status"], "stopping");
  saveFake({ ...fakeState(), hcText: "not json" });
  const got = ran(["stop"], null);
  assert.equal(got.out["reason"], "herdr");
  assert.match(String(got.out["message"]), /run \/drive-issues:drive stop again\./u);
});

test("a stopping drive updates no plugin and still moves to a newer installed copy", () => {
  oldDriveWith({ notes: [otherOn(NEW)], labels: { [STOP]: "asked" }, depsDue: true });
  const kept = driveLabelsNow()[MOVES];
  const got = serveAsked("t1", byOld);
  startsNothing(got);
  assert.equal(got.out["status"], "stopping");
  assert.deepEqual(updateCalls(got.calls), []);
  assert.equal(driveLabelsNow()[MOVES], kept);
  assert.doesNotMatch(ownComment(), /^Needs: /mu);
  oldDriveWith({ versions: [NEW], labels: { [STOP]: "asked" } });
  const moved = serveAsked("t1", byOld);
  assert.equal(moved.out["status"], "stopping");
  assert.ok(reportOf(moved.out).includes(MOVED), reportOf(moved.out));
  assert.equal(driveLabelsNow()[PLUGIN], copyOf(NEW));
  startsNothing(moved);
});

test("a drive moves to a newer installed version", () => {
  oldDriveWith({ versions: [OLD, NEW] });
  const before = theRun();
  const found = serveAsked("t1", byOld);
  startsNothing(found);
  assert.match(reportOf(found.out), /moves from plugin version 0\.1\.0 to 0\.2\.0 next/u);
  assert.equal(driveLabelsNow()[PLUGIN], copyOf(OLD));
  assert.equal(answeredByNew.length, 0);
  waitingWith("timeout");
  const moved = serveAnswered("t1", byOld);
  assert.deepEqual(
    answeredByNew.map(([command]) => command),
    ["up", "serve"],
  );
  assert.deepEqual(moved.out, JSON.parse(answeredByNew[1]?.[1] ?? ""));
  assert.deepEqual(startedIssues(moved.out), [5]);
  const later = serveAsked("t1", byOld);
  const told = [found, moved, later].map(({ out }) => reportOf(out));
  assert.deepEqual(
    told.map((text) => text.split("\n").filter((line) => line === MOVED).length),
    [0, 1, 0],
  );
  assert.deepEqual(theRun(), before);
  const labels = driveLabelsNow();
  assert.deepEqual(
    [labels["drive-issues.runs"], labels["drive-issues.keep"], labels[PLUGIN], labels[MOVES]],
    ["2", "30", copyOf(NEW), undefined],
  );
  for (const { calls } of [found, moved, later]) {
    assert.deepEqual(updateCalls(calls), []);
    assert.ok(!hcCalls(calls, "label").some((call) => call.includes("t3")));
  }
});

test("a tick that finds the newer version tells what ended, and the next one is told by the newer copy", () => {
  oldDriveWith({ versions: [OLD, NEW] });
  issueChanged(6, (found) => ({ ...found, state: "CLOSED", closedAt: "1970-01-01T00:00:00Z" }));
  changed("t3", (t) => ({ ...t, status: { state: "done" } }));
  waitingWith("timeout");
  const found = serveAnswered("t1", byOld);
  assert.deepEqual(eventsOf(found.out).closed, ["run 6"]);
  assert.deepEqual(hcCalls(found.calls, "run"), []);
  assert.deepEqual(hcCalls(found.calls, "wait").length, 1);
  const answered = serveAsked("t1", byOld);
  assert.ok(reportOf(answered.out).startsWith("1 of 2 runs are going."), reportOf(answered.out));
  assert.ok(reportOf(answered.out).includes(MOVED));
  assert.deepEqual(eventsOf(answered.out).closed, []);
});

test("a going deps outlives a move, and the first tick of the newer version that fails leaves the move to the next one", () => {
  oldDriveWith({ versions: [NEW] });
  const state = fakeState();
  saveFake({
    ...state,
    terminals: [...state.terminals, child("t4", "deps", null, true, "working")],
    failsOnce: "repo view --json nameWithOwner",
  });
  const failed = serveAsked("t1", byOld);
  assert.equal(failed.out["status"], "failing");
  assert.ok(!reportOf(failed.out).includes(MOVED));
  assert.equal(driveLabelsNow()[PLUGIN], copyOf(OLD));
  const next = serveAsked("t1", byOld);
  assert.ok(reportOf(next.out).includes(MOVED), reportOf(next.out));
  assert.equal(driveLabelsNow()[PLUGIN], copyOf(NEW));
  assert.equal(fakeState().terminals.find((t) => t.address === "t4")?.state, "live");
});

test("a newer version on another machine is fetched", () => {
  const signals: readonly MoveSetup[] = [
    { notes: [otherOn(NEW)] },
    {
      notes: [
        note(
          1,
          60,
          "other",
          renderDepsLock("other", new Date().toISOString(), { version: NEW, released: true }),
          60_000,
        ),
      ],
    },
    { lastRun: NEW },
  ];
  for (const signal of signals) {
    oldDriveWith(signal);
    const fetching = serveAsked("t1", byOld);
    startsNothing(fetching);
    assert.deepEqual(updateCalls(fetching.calls), [UPDATE_CALL]);
    assert.equal(answeredByNew.length, 0);
    const moved = serveAsked("t1", byOld);
    assert.ok(reportOf(moved.out).includes(MOVED), reportOf(moved.out));
    assert.deepEqual(updateCalls(moved.calls), []);
  }
});

test("a failed update holds the drive back", () => {
  const failures: readonly (readonly [FakePlugin["update"], string])[] = [
    [{ code: 1, stdout: updateSaid("failed", "no `git`\nhere"), gives: OLD }, "no git here"],
    [{ code: 143, stdout: "", gives: OLD }, "cut off at its time limit:"],
    [{ code: 0, stdout: updateSaid("ok"), gives: OLD }, `the marketplace offers ${OLD}`],
  ];
  for (const [update, why] of failures) {
    oldDriveWith({ notes: [otherOn(NEW)], update, depsDue: true });
    waitingWith("timeout");
    const first = serveAnswered("t1", byOld);
    isHeldBack(first, why);
    assert.deepEqual(updateCalls(first.calls), [UPDATE_CALL]);
    const told = reportOf(first.out);
    assert.ok(told.includes(OLD) && told.includes(NEW) && told.includes(why), told);
    waitingWith(["timeout", "news"]);
    const again = serveAnswered("t1", byOld);
    isHeldBack(again, why);
    assert.deepEqual(updateCalls(again.calls), []);
    assert.equal(again.out["status"], "going");
    minutesPass(MOVE_RETRY_MS - 60_000);
    assert.deepEqual(updateCalls(serveAsked("t1", byOld).calls), []);
    minutesPass(60_000);
    assert.deepEqual(updateCalls(serveAsked("t1", byOld).calls), [UPDATE_CALL]);
  }
});

test("a drive held back tells its state once", () => {
  oldDriveWith({ notes: [otherOn(NEW)], autoUpdate: false });
  waitingWith(["timeout", "timeout", "news"]);
  const first = serveAnswered("t1", byOld);
  assert.ok(reportOf(first.out).includes("auto updates of the plugin are off"));
  const second = serveAnswered("t1", byOld);
  assert.equal(hcCalls(second.calls, "wait").length, 2);
  assert.equal(reportOf(second.out), "");
  oldDriveWith({ notes: [otherOn(NEW)], autoUpdate: false });
  serveAsked("t1", byOld);
  const state = fakeState();
  saveFake({ ...state, notes: state.notes.filter((n) => n.login !== "other") });
  waitingWith("timeout");
  const free = serveAnswered("t1", byOld);
  assert.deepEqual(startedIssues(free.out), [5]);
  assert.ok(!reportOf(free.out).includes("starts nothing"));
});

test("a new drive that does not come up leaves the old one working", () => {
  const failures: readonly (readonly [Answers, string])[] = [
    [{ up: { code: 1, stdout: "", stderr: "drive: broken\n" } }, "exit 1: drive: broken"],
    [{ up: { code: 143, stdout: "", stderr: "" } }, "cut off at its time limit:"],
    [{ serve: { code: 1, stdout: "", stderr: "SyntaxError: x\n" } }, "exit 1: SyntaxError: x"],
  ];
  for (const [broken, said] of failures) {
    oldDriveWith({ versions: [NEW], broken, depsDue: true });
    const state = fakeState();
    saveFake({
      ...state,
      terminals: [...state.terminals, child("t4", "deps", null, true, "done")],
    });
    if (broken["serve"] !== undefined) {
      const crashed = serveAsked("t1", byOld);
      assert.deepEqual(crashed.out, { status: "failing", report: "" });
    }
    const works = serveAsked("t1", byOld);
    assert.deepEqual(hcCalls(works.calls, "run"), []);
    assert.deepEqual(eventsOf(works.out).closed, ["deps"]);
    const why = `plugin ${NEW} did not come up: ${said}`;
    assert.ok(reportOf(works.out).includes(why), reportOf(works.out));
    assert.ok(ownComment().split("\n").includes(`Needs: ${NEW}: ${why}`), ownComment());
    assert.equal(driveLabelsNow()[PLUGIN], copyOf(OLD));
    const asked = answeredByNew.length;
    minutesPass(MOVE_RETRY_MS - 60_000);
    isHeldBack(serveAsked("t1", byOld), why);
    assert.equal(answeredByNew.length, asked);
    brokenNew = {};
    minutesPass(60_000);
    const moved = serveAsked("t1", byOld);
    assert.ok(reportOf(moved.out).includes(MOVED), reportOf(moved.out));
    assert.equal(driveLabelsNow()[MOVES], undefined);
  }
});

test("a list that cannot be read lets no drive start runs on a version it saw a newer one than", () => {
  const unread = "the installed plugins could not be read";
  const listed = (readable: boolean): void => {
    saveFake({ ...fakeState(), skillPlugins: readable ? ANNETAAN : "unreadable" });
  };
  withSettings(OWN_SKILL_MAP, () => {
    oldDriveWith({ versions: [NEW], broken: { up: { code: 1, stdout: "", stderr: "broken\n" } } });
    const why = `plugin ${NEW} did not come up: exit 1: broken`;
    isHeldBack(serveAsked("t1", byOld), why);
    listed(false);
    isHeldBack(serveAsked("t1", byOld), why);
    minutesPass(MOVE_RETRY_MS);
    startsNothing(serveAsked("t1", byOld));
    assert.match(ownComment(), new RegExp(`^Needs: ${NEW}: ${unread}`, "mu"));
    listed(true);
    assert.equal(answeredByNew.length, 1);

    oldDriveWith({ versions: [OLD, NEW] });
    assert.match(reportOf(serveAsked("t1", byOld).out), /moves from plugin version/u);
    listed(false);
    startsNothing(serveAsked("t1", byOld));
    assert.match(ownComment(), new RegExp(`^Needs: ${NEW}: ${unread}`, "mu"));
    listed(true);
    serveAsked("t1", byOld);
    assert.equal(driveLabelsNow()[PLUGIN], copyOf(NEW));
  });
});

test("a drive held back by a copy that did not come up returns from its ticks once 10 minutes are over", () => {
  const failed = { to: NEW, why: "w", atMs: Date.now() - MOVE_RETRY_MS + 1_500 };
  oldDriveWith({
    versions: [NEW],
    labels: { [MOVES]: JSON.stringify({ update: null, come: [failed] }) },
  });
  serveAsked("t1", byOld);
  assert.equal(answeredByNew.length, 0);
  waitingWith("timeout");
  pause(1_600);
  const moved = serveAnswered("t1", byOld);
  assert.ok(reportOf(moved.out).includes(MOVED), reportOf(moved.out));
});

test("an older copy that works in place of the one that worked starts nothing", () => {
  oldDriveWith({
    labels: { [PLUGIN]: copyOf(NEW) },
    broken: { up: { code: 1, stdout: "", stderr: "gone" } },
  });
  isHeldBack(serveAsked("t1", byOld), `plugin ${NEW} did not come up: exit 1: gone`);
  assert.equal(driveLabelsNow()[PLUGIN], copyOf(NEW));
});

test("auto updates off and a working tree update nothing", () => {
  oldDriveWith({ notes: [otherOn(NEW)], autoUpdate: false });
  const off = serveAsked("t1", byOld);
  isHeldBack(off, "auto updates of the plugin are off");
  assert.deepEqual(updateCalls(off.calls), []);
  const state = fakeState();
  saveFake({ ...state, plugin: { versions: [NEW], copies, update: UPDATED } });
  const byHand = serveAsked("t1", byOld);
  assert.ok(reportOf(byHand.out).includes(MOVED), reportOf(byHand.out));
  setup({
    terminals: [drive()],
    issues: judged([plain(5), dashboardIssue(50)]),
    notes: [otherOn("99.0.0")],
  });
  const tree = serveAsked();
  assert.deepEqual(usageCalls(tree.calls), []);
  assert.deepEqual(hcCalls(tree.calls, "run"), []);
  assert.ok(
    versionsIn(50).includes(
      `- \`${ME}\`: ${OWN_VERSION}, needs 99.0.0 and starts nothing: \`the drive runs from a working tree\``,
    ),
    versionsIn(50).join("\n"),
  );
});

test("a lower or an unknown version moves nothing", () => {
  const said = (line: string): Note => {
    const other = otherOn(OLD);
    return { ...other, body: other.body.replace(`Version: ${OLD}\n`, line) };
  };
  const signals: readonly MoveSetup[] = [
    { notes: [otherOn("0.0.9")] },
    { notes: [otherOn(NEW, {}, 60 * 60_000)] },
    { versions: ["0.0.9"] },
    { notes: [said("")] },
    { notes: [said("Version: v0.2\n")] },
    { notes: [otherOn(NEW, { version: { version: NEW, released: false } })] },
  ];
  mkdirSync(copyOf("0.0.9"), { recursive: true });
  for (const signal of signals) {
    oldDriveWith(signal);
    const got = serveAsked("t1", byOld);
    assert.deepEqual(startedIssues(got.out), [5], JSON.stringify(signal));
    assert.deepEqual(updateCalls(got.calls), []);
    assert.equal(answeredByNew.length, 0);
    assert.doesNotMatch(ownComment(), /^Needs: /mu);
  }
});

test("up answers in a drive's terminal with the version of its copy, and fails anywhere else", () => {
  oldDriveWith({});
  assert.deepEqual(ran(["up"], "t1", byOld).out, { status: "up", version: OLD });
  assert.deepEqual(ran(["up"], "t1", started).out, { status: "up", version: OWN_VERSION });
  for (const [args, self] of [
    [["up"], "t3"],
    [["up"], null],
    [["up", "now"], "t1"],
  ] as const) {
    const got = called(args, self);
    assert.equal(got.status, 1);
    assert.equal(got.stdout, "");
  }
});

const HOLDING_LINE = /^- \S+\/issues\/(?<by>[0-9]+) holds back (?<count>[0-9]+): (?<held>.+)$/gmu;

const holdingTold = (out: Json): readonly string[] =>
  [...reportOf(out).matchAll(HOLDING_LINE)].map(
    ({ groups }) => `${groups?.["by"]} ${groups?.["count"]}: ${groups?.["held"]}`,
  );

const heldBackIn = (dashboard: number): string =>
  /^## Holding back others\n\n(?<lines>[\s\S]*?)\n\n## /mu.exec(issueNow(dashboard)?.body ?? "")
    ?.groups?.["lines"] ?? "";

const withHolder = (runs: readonly number[]): void => {
  setup({
    terminals: [drive(), ...runs.map((n) => child(`t${n}`, "run", n, true, "working"))],
    tabs: { "drive-issues": ["t1"], ...Object.fromEntries(runs.map((n) => [`#${n}`, [`t${n}`]])) },
    issues: judged(
      [
        ...runs.map((n) => plain(n, { labels: ["driving"], assignees: [ME] })),
        plain(7, { labels: ["ask", "doing"] }),
        plain(8),
        dashboardIssue(50),
      ],
      { 7: ["src/a.ts"], 8: ["src/a.ts"] },
    ),
  });
};

test("a tick with a run going and a free slot tells what holds back others once, and again when it changes", () => {
  withHolder([5]);
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  const told = "7 1: https://github.com/o/r/issues/8";
  assert.deepEqual(holdingTold(first.out), [told]);
  assert.match(
    reportOf(first.out),
    /^ {2}Labels: "ask", "doing", "auto"\. Assigned to: nobody\.$/mu,
  );
  waitingWith(["timeout", "news"]);
  assert.deepEqual(serveAnswered().out, { status: "going", report: "" });
  issueChanged(7, (found) => ({ ...found, assignees: ["rival"] }));
  waitingWith("timeout");
  const again = serveAnswered();
  assert.deepEqual(holdingTold(again.out), [told]);
  assert.match(reportOf(again.out), /^ {2}It waits on "rival" to answer the question on it/mu);
  issueChanged(7, (found) => ({ ...found, assignees: [], labels: ["ask"] }));
  waitingWith("timeout");
  const cleared = serveAnswered();
  assert.deepEqual(eventsOf(cleared.out).started, ["run 8"]);
  assert.deepEqual(holdingTold(cleared.out), []);
  assert.equal(heldBackIn(50), "None.");
});

test("a tick with no free slot tells no holding and shows it on the dashboard", () => {
  withHolder([5, 6]);
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(holdingTold(got.out), []);
  assert.equal(
    heldBackIn(50),
    "- #7 Issue 7 (labels: `ask`, `doing`, `auto`; assigned to: nobody) holds back 1: #8",
  );
});

test("an idle tick names an ask issue that holds back another by a likely conflict", () => {
  withHolder([]);
  const got = serveAsked();
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(holdingTold(got.out), ["7 1: https://github.com/o/r/issues/8"]);
  assert.match(
    reportOf(got.out),
    /^ {2}Answer the question on it, remove ask, and finish or close the work\.$/mu,
  );
  assert.doesNotMatch(reportOf(got.out), /Nothing waits on you/u);
});

const START_WAIT = /^\d of \d runs (?:is|are) free\. .+(?:\n- .+ which (?:is|are) running\.)*/mu;

const startWaitTold = (out: Json): string | null => START_WAIT.exec(reportOf(out))?.[0] ?? null;

const waitingToStartIn = (dashboard: number): string =>
  /^## Waiting to start\n\n(?<lines>[\s\S]*?)\n\n## /mu.exec(issueNow(dashboard)?.body ?? "")
    ?.groups?.["lines"] ?? "";

const waitsFor = (slots: string, wait: string): string =>
  `${slots} These issues wait for a running one, because their changes are likely to conflict:\n- ${wait}`;

const withRuns = (
  runs: readonly number[],
  others: readonly FakeIssue[],
  filesOf: Readonly<Record<number, readonly string[]>>,
  notes: readonly Note[] = [],
): void => {
  setup({
    terminals: [drive(), ...runs.map((n) => child(`t${n}`, "run", n, true, "working"))],
    tabs: { "drive-issues": ["t1"], ...Object.fromEntries(runs.map((n) => [`#${n}`, [`t${n}`]])) },
    issues: judged(
      [
        ...runs.map((n) => plain(n, { labels: ["driving"], assignees: [ME] })),
        ...others,
        dashboardIssue(50),
      ],
      filesOf,
    ),
    notes,
  });
};

const closeIssue = (number: number): void => {
  issueChanged(number, (found) => ({
    ...found,
    state: "CLOSED",
    closedAt: "2026-12-02T00:00:00Z",
  }));
};

const runEnds = (number: number): void => {
  closeIssue(number);
  changed(`t${number}`, () =>
    child(`t${number}`, "run", number, true, "done", Date.parse("2026-12-02T00:00:10Z")),
  );
};

test("a tick with a free slot tells once which issue waits for its run, and again when the waiting issue or the run changes", () => {
  withRuns([5], [plain(6), plain(8), plain(9)], {
    5: ["src/a.ts"],
    6: ["src/a.ts"],
    8: ["src/a.ts"],
    9: ["src/a.ts"],
  });
  issueChanged(6, (found) => ({ ...found, blockedBy: [8] }));
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  assert.equal(
    startWaitTold(first.out),
    waitsFor(
      "1 of 2 runs is free.",
      `${issueUrl(8)} ${issueUrl(9)} wait for ${issueUrl(5)} which is running.`,
    ),
  );
  assert.equal(waitingToStartIn(50), "- #8 and #9 wait for #5, which is running: likely conflict.");
  waitingWith(["timeout", "news"]);
  assert.deepEqual(serveAnswered().out, { status: "going", report: "" });
  assert.equal(waitingToStartIn(50), "- #8 and #9 wait for #5, which is running: likely conflict.");
  closeIssue(9);
  waitingWith("timeout");
  assert.equal(
    startWaitTold(serveAnswered().out),
    waitsFor("1 of 2 runs is free.", `${issueUrl(8)} waits for ${issueUrl(5)} which is running.`),
  );
  assert.equal(waitingToStartIn(50), "- #8 waits for #5, which is running: likely conflict.");
  runEnds(5);
  issueChanged(6, (found) => ({ ...found, blockedBy: [], labels: ["driving"], assignees: [ME] }));
  saveFake({
    ...fakeState(),
    terminals: [...fakeState().terminals, child("t6", "run", 6, true, "working")],
  });
  waitingWith("news");
  const moved = serveAnswered();
  assert.deepEqual(eventsOf(moved.out).closed, ["run 5"]);
  assert.deepEqual(eventsOf(moved.out).started, []);
  assert.equal(
    startWaitTold(moved.out),
    waitsFor("1 of 2 runs is free.", `${issueUrl(8)} waits for ${issueUrl(6)} which is running.`),
  );
  runEnds(6);
  waitingWith("news");
  const freed = serveAnswered();
  assert.deepEqual(startedIssues(freed.out), [8]);
  assert.equal(startWaitTold(freed.out), null);
  assert.equal(waitingToStartIn(50), "None.");
});

test("a tick that starts a run tells at once which issue waits for it", () => {
  withRuns([], [plain(8), plain(9)], { 8: ["src/a.ts"], 9: ["src/a.ts"] });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [8]);
  assert.equal(
    startWaitTold(got.out),
    waitsFor("1 of 2 runs is free.", `${issueUrl(9)} waits for ${issueUrl(8)} which is running.`),
  );
  assert.equal(waitingToStartIn(50), "- #9 waits for #8, which is running: likely conflict.");
});

test("a tick with a free slot names the run of another machine an issue waits for", () => {
  const theirs = plain(5, { labels: ["driving"], assignees: ["rival"] });
  const files = { 5: ["src/a.ts"], 8: ["src/a.ts"] };
  const wait = "- #8 waits for #5, which is running: likely conflict.";
  withRuns([], [theirs, plain(8)], files, [member("rival", { going: [goingRun(5)], free: 0 })]);
  const got = serveAsked();
  assert.equal(got.out["status"], "idle");
  assert.match(reportOf(got.out), /^0 of 2 runs are going\.$/mu);
  assert.doesNotMatch(reportOf(got.out), /Nothing works/u);
  assert.equal(
    startWaitTold(got.out),
    waitsFor("2 of 2 runs are free.", `${issueUrl(8)} waits for ${issueUrl(5)} which is running.`),
  );
  assert.match(reportOf(got.out), /^Nothing waits on you\.$/mu);
  assert.equal(waitingToStartIn(50), wait);
  withRuns([6, 7], [theirs, plain(8)], files, [member("rival", { going: [goingRun(5)], free: 1 })]);
  const full = serveAsked();
  assert.equal(startWaitTold(full.out), null);
  assert.equal(waitingToStartIn(50), wait);
});

test("a tick with no free slot, a blocked issue or nothing waiting tells no wait", () => {
  const files = { 5: ["src/a.ts"], 8: ["src/a.ts"] };
  for (const [runs, others] of [
    [[5, 6], [plain(8)]],
    [[5], [plain(8, { blockedBy: [5] })]],
    [[5], []],
  ] as const) {
    withRuns(runs, others, files);
    const got = serveAsked();
    assert.equal(got.out["status"], "going");
    assert.deepEqual(startedIssues(got.out), []);
    assert.equal(startWaitTold(got.out), null);
    assert.equal(waitingToStartIn(50), "None.");
  }
});

test("a tick of a drive whose machine comment says held tells no wait, for a run or for deps", () => {
  const heldUntil = new Date(Date.now() + 3_600_000).toISOString().replace(/\.\d{3}Z$/u, "+00:00");
  withRuns(
    [],
    [plain(5, { labels: ["driving"], assignees: ["rival"] }), plain(8)],
    { 5: ["src/a.ts"], 8: ["src/a.ts"] },
    [
      member("rival", { going: [goingRun(5)], free: 0 }),
      ownNote([], { heldUntil, weekly: usedNow(95) }),
    ],
  );
  const byRun = serveAsked();
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
  assert.equal(startWaitTold(byRun.out), null);
  assert.equal(waitingToStartIn(50), "None.");
  setup({
    terminals: [drive()],
    issues: [plain(8), dashboardIssue(50), depsDashboardIssue(60)],
    notes: [depsLock(3, 60, "rival", 60_000)],
    usage: FULL,
  });
  const byDeps = serveAsked();
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
  assert.equal(startWaitTold(byDeps.out), null);
  assert.equal(waitingToStartIn(50), "None.");
});

test("the drive of a cut orphan and another drive show the same waits on the dashboard", () => {
  const shownTo = (owner: string): string => {
    const held = { labels: ["driving"], assignees: [owner] };
    const mine = owner === ME;
    withRuns(
      mine ? [5] : [],
      [
        plain(2, { ...held, blockedBy: [6] }),
        ...(mine ? [] : [plain(5, held)]),
        partOf(2, 6, 60_000, { labels: ["planned", "doing"], assignees: ["cat"] }),
        plain(8),
        plain(9),
      ],
      { 2: ["src/a.ts"], 5: ["src/a.ts", "src/b.ts"], 8: ["src/a.ts"], 9: ["src/b.ts"] },
      [member("rival", mine ? { free: 1 } : { going: [goingRun(5)], free: 1 })],
    );
    assert.deepEqual(startedIssues(serveAsked().out), []);
    return waitingToStartIn(50);
  };
  const wait = "- #9 waits for #5, which is running: likely conflict.";
  assert.deepEqual([shownTo(ME), shownTo("rival")], [wait, wait]);
});

test("a tick says that it waits for deps while deps runs, its own or another machine's, and picks once it ended", () => {
  const told =
    "2 of 2 runs are free. The drive waits for deps, which is running, and picks issues once it has ended.";
  const shown = "- deps is running. The drives pick issues once it has ended.";
  setup({
    terminals: [drive()],
    issues: [plain(8), dashboardIssue(50), depsDashboardIssue(60)],
  });
  const starting = serveAsked();
  assert.deepEqual(eventsOf(starting.out).started, ["deps"]);
  assert.equal(startWaitTold(starting.out), told);
  const judgedNow = (): readonly FakeIssue[] =>
    judged([plain(8), dashboardIssue(50), depsDashboardIssue(60)]);
  for (const holder of [ME, "other"]) {
    if (holder === "other") {
      setup({ terminals: [drive()], issues: judgedNow() });
    }
    saveFake({ ...fakeState(), notes: [...fakeState().notes, depsLock(500, 60, holder, 60_000)] });
    const held = serveAsked();
    assert.equal(held.out["status"], holder === ME ? "going" : "idle");
    assert.equal(startWaitTold(held.out), told);
    assert.doesNotMatch(reportOf(held.out), /Nothing works/u);
    assert.equal(waitingToStartIn(50), shown);
    depsEnds();
    const ended = fakeState();
    saveFake({
      ...ended,
      notes: ended.notes.filter((n) => n.id !== 500),
      issues: ended.issues.map((found) => (found.number === 8 ? (judgedNow()[0] ?? found) : found)),
    });
    const picking = serveAsked();
    assert.deepEqual(startedIssues(picking.out), [8]);
    assert.equal(startWaitTold(picking.out), null);
    assert.equal(waitingToStartIn(50), "None.");
  }
});

const ACME = { acme: skillPlugin("acme-whole", ["fix", "docs"]) };

const ACME_WITHOUT_DOCS = { acme: skillPlugin("acme-part", ["fix"]) };

const mapOf = (skills: Readonly<Record<string, string>>): string =>
  [
    "skills:",
    ...Object.entries(skills).flatMap(([label, skill], i) => [
      `  - label: ${label}`,
      `    skill: ${skill}`,
      `    for: Issues about ${label}`,
      ...(i === 0 ? ["    default: true"] : []),
    ]),
    "",
  ].join("\n");

const ACME_MAP = mapOf({ bug: "acme:fix", docs: "acme:docs" });

const PLAIN_MAP = mapOf({ bug: "fix", docs: "docs" });

const BOTH = ["bug", "docs"];

const promptsIn = (calls: readonly (readonly string[])[]): readonly (string | undefined)[] =>
  hcCalls(calls, "run").map((call) => call.at(-1));

const notesOn = (n: number): readonly string[] =>
  fakeState()
    .notes.filter(({ issue }) => issue === n)
    .map(({ body }) => body);

const pluginLists = (calls: readonly (readonly string[])[]): number =>
  calls.filter((call) => call[0] === "claude" && call[1] === "plugin").length;

const tickIsNext = (more: Partial<FakeState> = {}): void => {
  const now = fakeState();
  saveFake({ ...now, terminals: now.terminals.filter(({ address }) => address === "t1"), ...more });
};

test("every label start and a tick write on a terminal starts with drive-issues.", () => {
  const written = (calls: readonly (readonly string[])[]): readonly string[] => [
    ...hcCalls(calls, "label").flatMap((call) => call.slice(3)),
    ...hcCalls(calls, "run").flatMap((call) =>
      call.filter((_, i) => call[i - 1] === "--label" && !call[i]?.startsWith("herdr.space=")),
    ),
  ];
  setup({ tabs: { main: ["t0"] } });
  const opened = written(ran(["start"], "t0").calls);
  afterDeps({ issues: judged([plain(5)]) });
  const picked = written(serveAsked().calls);
  setup({ terminals: [drive()], issues: [plain(5)] });
  const judging = written(serveAsked().calls);
  for (const labels of [opened, picked, judging]) {
    assert.ok(labels.length > 2, labels.join("\n"));
    assert.deepEqual(
      labels.filter((label) => !label.startsWith("drive-issues.")),
      [],
    );
  }
});

test("a run starts the skill its issue is mapped to", () => {
  withSettings(ACME_MAP, () => {
    afterDeps({
      issues: judged([plain(5, { labels: ["Docs"] }), plain(6, { labels: ["bug", "planned"] })]),
      skillPlugins: ACME,
    });
    const got = serveAsked();
    assert.deepEqual(promptsIn(got.calls), [
      `/acme:docs ${issueUrl(5)}`,
      `/acme:fix ${issueUrl(6)}`,
    ]);
    assert.deepEqual(
      hcCalls(got.calls, "run").map((call) =>
        call.filter((arg) => arg.startsWith("drive-issues.skill=")),
      ),
      [["drive-issues.skill=acme:docs"], ["drive-issues.skill=acme:fix"]],
    );
    assert.match(reportOf(got.out), /^- Started \/acme:docs on \S+\/5 as "proj: #5"/mu);
    issueChanged(5, (found) => ({ ...found, state: "CLOSED", closedAt: "1970-01-01T00:00:00Z" }));
    saveFake({
      ...fakeState(),
      terminals: fakeState().terminals.map((t) =>
        t.labels["drive-issues.issue"] === "5" ? { ...t, status: { state: "done" } } : t,
      ),
    });
    assert.match(reportOf(serveAsked().out), /^- \/acme:docs on \S+\/5 finished, and its tab/mu);
  });
});

test("a run starts its skill with the args of its entry, as one argument, and the report names the skill alone", () => {
  const map = ACME_MAP.replace(
    "    skill: acme:docs\n",
    "    skill: acme:docs\n    args: fast level=high\n",
  );
  withSettings(map, () => {
    afterDeps({
      issues: judged([plain(5, { labels: ["docs"] }), plain(6, { labels: ["bug"] })]),
      skillPlugins: ACME,
    });
    const got = serveAsked();
    assert.deepEqual(
      hcCalls(got.calls, "run").map((call) => call.slice(call.indexOf("--"))),
      [
        ["--", `/acme:docs fast level=high ${issueUrl(5)}`],
        ["--", `/acme:fix ${issueUrl(6)}`],
      ],
    );
    assert.ok(hcCalls(got.calls, "run")[0]?.includes("drive-issues.skill=acme:docs"));
    assert.match(reportOf(got.out), /^- Started \/acme:docs on \S+\/5 as "proj: #5"/mu);
  });
});

test("a tick starts annetaan:workflow with the args auto of its entry", () => {
  const withAuto = WORKFLOW_ENTRY.replace(
    "    skill: annetaan:workflow\n",
    "    skill: annetaan:workflow\n    args: auto\n",
  );
  withSettings(withAuto, () => {
    afterDeps({ issues: judged([plain(5)]) });
    assert.deepEqual(promptsIn(serveAsked().calls), [
      "/annetaan:workflow auto https://github.com/o/r/issues/5",
    ]);
  });
});

test("an issue with two registered labels comes back with ask and one comment", () => {
  withSettings(ACME_MAP, () => {
    afterDeps({
      issues: judged([plain(5, { labels: BOTH }), dashboardIssue(50)]),
      skillPlugins: ACME,
    });
    const first = serveAsked();
    const comment = renderAmbiguousComment(BOTH);
    assert.ok(comment.startsWith("**[drive]** Labels: "), comment);
    assert.match(comment, /`bug` and `docs`[^]*remove the others, then remove the `ask` label/u);
    assert.deepEqual(promptsIn(first.calls), []);
    assert.deepEqual(notesOn(5), [comment]);
    assert.deepEqual([issueNow(5)?.labels, issueNow(5)?.assignees], [[...BOTH, "ask"], []]);
    assert.match(
      reportOf(first.out),
      /^- Handed back https:\/\/github\.com\/o\/r\/issues\/5 with the label ask: it carries "bug" and "docs",/mu,
    );
    assert.deepEqual(writesTo(serveAsked().calls, 5), []);
    issueChanged(5, (found) => ({ ...found, labels: BOTH }));
    const again = serveAsked();
    assert.deepEqual(notesOn(5), [comment]);
    assert.deepEqual(
      writesTo(again.calls, 5).filter((line) => line.startsWith("issue ")),
      ["issue edit 5 --add-label ask"],
    );
    issueChanged(5, (found) => ({ ...found, labels: ["docs"] }));
    assert.deepEqual(promptsIn(serveAsked().calls), [`/acme:docs ${issueUrl(5)}`]);
  });
});

test("an ambiguous issue not judged yet is judged once one label is left, after any number of hand-backs", () => {
  withSettings(ACME_MAP, () => {
    setup({
      terminals: [drive()],
      issues: [
        plain(5, { labels: BOTH }),
        dashboardIssue(50),
        { ...depsDashboardIssue(60), body: depsRanBy(OWN_VERSION) },
      ],
      skillPlugins: ACME,
    });
    for (const time of [1, 2, 3]) {
      issueChanged(5, (found) => ({ ...found, labels: BOTH }));
      assert.equal(depsStartsOver(2), 0, `hand-back ${time}`);
      assert.deepEqual(issueNow(5)?.labels, [...BOTH, "ask"]);
    }
    issueChanged(5, (found) => ({ ...found, labels: ["docs"] }));
    assert.deepEqual(promptsIn(serveAsked().calls), ["/drive-issues:deps"]);
    const [read] = judged([plain(5, { labels: ["docs"] })]);
    assert.ok(read !== undefined);
    issueChanged(5, () => read);
    depsEnds();
    assert.deepEqual(promptsIn(serveAsked().calls), [`/acme:docs ${issueUrl(5)}`]);
  });
});

test("an ambiguous issue the fresh read shows changed is left as it is", () => {
  const changes: readonly Partial<FakeIssue>[] = [
    { labels: ["docs"] },
    { labels: [...BOTH, "ask"] },
    { labels: [...BOTH, "doing"] },
    { assignees: ["cat"] },
    { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" },
  ];
  withSettings(PLAIN_MAP, () => {
    for (const change of changes) {
      setup({
        terminals: [drive(), child("t3", "run", 6, false, null)],
        issues: judged([
          plain(5, { labels: BOTH }),
          plain(6, { labels: ["driving"], assignees: [ME] }),
          dashboardIssue(50),
        ]),
        replies: {
          "Giving back: #6": { login: ME, wakes: false, issue: { number: 5, ...change } },
        },
      });
      assert.deepEqual(writesTo(serveAsked().calls, 5), [], JSON.stringify(change));
    }
  });
});

test("a failed ask is tried again without a second comment", () => {
  withSettings(ACME_MAP, () => {
    afterDeps({
      issues: judged([plain(5, { labels: BOTH }), dashboardIssue(50)]),
      skillPlugins: ACME,
      failsOnce: "issue edit 5 --add-label ask",
    });
    const failed = reportOf(serveAsked().out);
    assert.match(failed, /^- Could not hand back \S+\/5 this time, and the drive tries again at/mu);
    assert.doesNotMatch(failed, /Handed back/u);
    assert.deepEqual(issueNow(5)?.labels, BOTH);
    assert.match(reportOf(serveAsked().out), /^- Handed back \S+\/5 with the label ask/mu);
    assert.deepEqual(issueNow(5)?.labels, [...BOTH, "ask"]);
    assert.equal(notesOn(5).length, 1);
  });
});

const orphanWith = (labels: readonly string[], more: Partial<Parameters<typeof setup>[0]> = {}) => {
  afterDeps({
    issues: judged([
      plain(5, { labels: [...labels, "driving"], assignees: [ME] }),
      dashboardIssue(50),
    ]),
    notes: [note(1, 50, ME, heartbeatBody(ME, []), STALE_AGO), member("rival", { free: 0 })],
    skillPlugins: ACME_WITHOUT_DOCS,
    ...more,
  });
};

const ANNOUNCES_TAKEOVER: Readonly<Record<string, Reply>> = {
  "Giving back: #5": {
    login: "rival",
    body: taking(heartbeatBody("rival", []), 5, ME),
    wakes: true,
  },
};

const FREED = "issue edit 5 --remove-assignee me --remove-label driving";

test("an ambiguous orphan loses its login and driving before ask", () => {
  withSettings(ACME_MAP, () => {
    orphanWith(BOTH);
    const lines = ghLines(serveAsked().calls);
    inOrder([
      lines.findIndex((line) => line.includes("\nGiving back: #5\n")),
      lines.findLastIndex((line) => line.startsWith(commentReads)),
      lines.indexOf("api repos/o/r/issues/5"),
      lines.findIndex((line) => line.startsWith("api repos/o/r/issues/5/comments -f")),
      lines.indexOf(FREED),
      lines.indexOf("issue edit 5 --add-label ask"),
    ]);
    assert.deepEqual([issueNow(5)?.labels, issueNow(5)?.assignees], [[...BOTH, "ask"], []]);
    assert.doesNotMatch(ownComment(), /Giving back/u);
    orphanWith(BOTH, { replies: ANNOUNCES_TAKEOVER });
    const contested = serveAsked();
    assert.deepEqual(writesTo(contested.calls, 5), []);
    assert.doesNotMatch(reportOf(contested.out), /Handed back/u);
  });
});

test("an ambiguous issue of a silent machine keeps its assignee and driving", () => {
  withSettings(ACME_MAP, () => {
    afterDeps({
      issues: judged([
        plain(5, { labels: [...BOTH, "driving"], assignees: ["dead"] }),
        dashboardIssue(50),
      ]),
      notes: [note(2, 50, "dead", heartbeatBody("dead", [5]), STALE_AGO)],
      skillPlugins: ACME,
    });
    serveAsked();
    assert.deepEqual(
      [issueNow(5)?.labels, issueNow(5)?.assignees],
      [[...BOTH, "driving", "ask"], ["dead"]],
    );
    assert.equal(notesOn(5).length, 1);
  });
});

test("a stopping drive and one on an old version hand back no ambiguous issue", () => {
  withSettings(PLAIN_MAP, () => {
    stoppable({ issues: judged([plain(5, { labels: BOTH }), dashboardIssue(50)]) });
    stopDrive();
    const stopping = nextTick();
    isLastTick(stopping);
    assert.deepEqual(writesTo(stopping.calls, 5), []);
    oldDriveWith({ autoUpdate: false, notes: [otherOn(NEW)] });
    issueChanged(5, (found) => ({ ...found, labels: BOTH }));
    const behind = serveAsked("t1", byOld);
    assert.match(reportOf(behind.out), /starts nothing until it runs 0\.2\.0/u);
    assert.deepEqual(writesTo(behind.calls, 5), []);
  });
});

test("a machine without the skill leaves the issue and says so", () => {
  withSettings(ACME_MAP, () => {
    afterDeps({
      issues: judged([
        plain(5, { labels: ["docs"] }),
        plain(6, { labels: ["bug"] }),
        dashboardIssue(50),
        queueIssue(61),
      ]),
      notes: [note(2, 61, "rival", "**[drive]** Ready: #5", 60_000)],
      skillPlugins: ACME_WITHOUT_DOCS,
    });
    for (const starts of [[`/acme:fix ${issueUrl(6)}`], []]) {
      const got = serveAsked();
      assert.deepEqual(promptsIn(got.calls), starts);
      assert.deepEqual(writesTo(got.calls, 5), []);
      assert.ok(notesOn(61).includes("**[drive]** Ready: #5"));
      assert.match(
        reportOf(got.out),
        /^- This machine does not have the skill "acme:docs", .*: https:\/\/github\.com\/o\/r\/issues\/5$/mu,
      );
      assert.match(ownComment(), /^Missing skills: acme:docs$/mu);
      assert.match(
        issueNow(50)?.body ?? "",
        /^- #5 needs the skill `acme:docs`, which no running drive has\.$/mu,
      );
    }
    tickIsNext({ skillPlugins: ACME });
    assert.deepEqual(promptsIn(serveAsked().calls).at(-1), `/acme:docs ${issueUrl(5)}`);
    assert.doesNotMatch(ownComment(), /Missing skills/u);
  });
});

test("an orphan whose skill is missing here is released without ask", () => {
  withSettings(ACME_MAP, () => {
    orphanWith(["docs"]);
    const got = serveAsked();
    assert.deepEqual(writesTo(got.calls, 5), [FREED]);
    assert.deepEqual([issueNow(5)?.labels, issueNow(5)?.assignees], [["docs"], []]);
    assert.deepEqual(promptsIn(got.calls), []);
    assert.deepEqual(writesTo(serveAsked().calls, 5), []);
    orphanWith(["docs"], { replies: ANNOUNCES_TAKEOVER });
    assert.deepEqual(writesTo(serveAsked().calls, 5), []);
    assert.deepEqual([issueNow(5)?.labels, issueNow(5)?.assignees], [["docs", "driving"], [ME]]);
  });
});

test("an orphan a silent machine is still assigned to keeps driving when this drive lets it go", () => {
  withSettings(ACME_MAP, () => {
    orphanWith(["docs"], {
      issues: judged([
        plain(5, { labels: ["docs", "driving"], assignees: [ME, "dead"] }),
        dashboardIssue(50),
      ]),
      notes: [note(2, 50, "dead", heartbeatBody("dead", []), STALE_AGO)],
    });
    assert.deepEqual(writesTo(serveAsked().calls, 5), ["issue edit 5 --remove-assignee me"]);
    assert.deepEqual(writesTo(serveAsked().calls, 5), []);
  });
});

test("an unreadable plugin list fails the tick and releases nothing", () => {
  withSettings(ACME_MAP, () => {
    orphanWith(["docs"], { skillPlugins: "unreadable" });
    const before = Date.now();
    const got = serveAsked();
    assert.equal(got.out["status"], "failing");
    assert.match(reportOf(got.out), /The first error: "cannot read the installed plugins: /u);
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.ok(Date.parse(heartbeatOf(ME)?.updated_at ?? "") >= before);
    assert.doesNotMatch(ownComment(), /Missing skills/u);
  });
});

test("a malformed skills list stops settings and starts nothing", () => {
  const detail = `${SETTINGS_FILE}: skills needs default: true on exactly one entry, and 0 have it`;
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  withSettings(ACME_MAP.replace("    default: true\n", ""), () => {
    const got = serveAsked();
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "settings",
      message: stopMessage("settings", "serve", detail),
    });
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(writesTo(got.calls, 5), []);
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  withSettings(ACME_MAP.replace("    default: true\n", ""), () => {
    startStopsSettings(detail);
  });
});

test("with a map a tick reads the plugin list for the skills once", () => {
  const listsWith = (map: string): number => {
    let lists = 0;
    withSettings(map, () => {
      afterDeps({ issues: judged([plain(5, { labels: ["bug"] })]), skillPlugins: ACME });
      lists = pluginLists(serveAsked().calls);
    });
    return lists;
  };
  assert.equal(listsWith(ACME_MAP), 1);
  assert.equal(listsWith(PLAIN_MAP), 0);
});

test("deps starts for an issue without a registered label, and the mapped skill once it has one", () => {
  withSettings(ACME_MAP, () => {
    setup({ terminals: [drive()], issues: judged([plain(5)]), skillPlugins: ACME });
    assert.deepEqual(promptsIn(serveAsked().calls), ["/drive-issues:deps"]);
    depsEnds();
    issueChanged(5, (found) => ({ ...found, labels: ["docs"] }));
    assert.deepEqual(promptsIn(serveAsked().calls), [`/acme:docs ${issueUrl(5)}`]);
    assert.deepEqual(promptsIn(serveAsked().calls), []);
  });
});

test("a run an older version opened goes on under a new map and closes as the run", () => {
  const { "drive-issues.skill": skill, ...labels } = child("t3", "run", 5, true, null).labels;
  assert.equal(skill, "annetaan:workflow");
  withSettings(ACME_MAP, () => {
    setup({
      terminals: [drive(), { ...child("t3", "run", 5, true, "working"), labels }],
      issues: judged([plain(5, { labels: ["driving"], assignees: [ME] })]),
      skillPlugins: ACME,
    });
    const going = serveAsked();
    assert.deepEqual(promptsIn(going.calls), []);
    assert.deepEqual(writesTo(going.calls, 5), []);
    issueChanged(5, (found) => ({ ...found, state: "CLOSED", closedAt: "1970-01-01T00:00:00Z" }));
    changed("t3", (t) => ({ ...t, status: { state: "done" } }));
    assert.match(
      reportOf(serveAsked().out),
      /^- The run on https:\/\/github\.com\/o\/r\/issues\/5 finished, and its tab is closed\.$/mu,
    );
  });
});

test("a tick starts only issues with auto from an author with write access, and the planned parts of such an issue", () => {
  setup({
    terminals: [drive({ "drive-issues.runs": "9" }), child("t2", "deps", null, true, "done")],
    issues: judged([
      plain(5, { unmarked: true }),
      plain(6, { author: "mallory" }),
      plain(7, { byBot: true }),
      plain(8, { author: "ann" }),
      plain(9, { labels: ["planned"], unmarked: true, parent: 20 }),
      plain(10, { labels: ["planned"], unmarked: true, parent: 21 }),
      plain(11, { labels: ["planned"], unmarked: true, parent: 5 }),
      plain(12, { author: "reader" }),
      plain(20, { blockedBy: [9] }),
      plain(21, { state: "CLOSED" }),
      dashboardIssue(50),
    ]),
    permissions: { ann: "WRITE", reader: "READ" },
  });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [9, 8, 10]);
  for (const n of [5, 6, 7, 11, 12, 20]) {
    assert.deepEqual(writesTo(got.calls, n), [], `#${n}`);
  }
  const keptOutLine = (n: number, author: string): string =>
    `- #${n} carries \`auto\`, but its author \`${author}\` has no write access, so no drive starts it. A member who wants it done files an issue of their own.`;
  assert.equal(
    waitingToStartIn(50),
    [
      "- 2 open issues carry no `auto`, so no drive starts them.",
      keptOutLine(6, "mallory"),
      keptOutLine(7, ME),
      keptOutLine(12, "reader"),
    ].join("\n"),
  );
  assert.match(reportOf(got.out), /^2 open issues carry no auto, so no drive starts them\. /mu);
  assert.match(reportOf(got.out), /issues\/6 carries auto, but its author "mallory" has no write/u);
  const permissions = ghLines(got.calls).filter((line) => line.includes("collaborators("));
  assert.equal(permissions.length, 1);
});

test("a run goes on after auto left its issue, which starts again neither from its closed tab nor as an orphan, but once auto is back", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "drive-issues": ["t1"], "#5": ["t3"] },
    issues: judged([
      plain(5, { unmarked: true, labels: ["driving"], assignees: [ME] }),
      dashboardIssue(50),
    ]),
  });
  const going = serveAsked();
  assert.match(reportOf(going.out), /^1 of 2 runs are going\.$/mu);
  assert.deepEqual([hcCalls(going.calls, "rm"), writesTo(going.calls, 5)], [[], []]);
  changed("t3", (t) => ({ ...t, agent: null, state: "finished", status: null }));
  saveFake({
    ...fakeState(),
    spaces: [{ ...SPACE, tabs: [{ id: "tb0", name: "drive", terminals: [{ terminal: "t1" }] }] }],
  });
  const closed = serveAsked();
  assert.deepEqual(startedIssues(closed.out), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], []]);
  assert.deepEqual(startedIssues(serveAsked().out), []);
  issueChanged(5, (found) => ({ ...found, assignees: [ME], labels: ["driving"] }));
  const orphan = serveAsked();
  assert.deepEqual(startedIssues(orphan.out), []);
  assert.deepEqual(writesTo(orphan.calls, 5), []);
  issueChanged(5, (found) => ({ ...found, unmarked: false }));
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
});

test("a tick creates the label auto when the repository lacks it and starts nothing, and not again, and no call puts it on an issue", () => {
  const unmarked = { unmarked: true };
  afterDeps({ issues: judged([plain(5, unmarked), plain(6, unmarked)]), autoLabel: false });
  const first = serveAsked();
  issueChanged(5, (found) => ({ ...found, unmarked: false }));
  const second = serveAsked();
  const creating = (calls: readonly (readonly string[])[]): readonly string[] =>
    ghLines(calls).filter((line) => line.startsWith("label create auto "));
  assert.deepEqual(creating(first.calls), [
    "label create auto --color 0E8A16 --description A drive of the drive-issues plugin may start this issue. Only a person adds this label.",
  ]);
  assert.deepEqual(creating(second.calls), []);
  assert.deepEqual([startedIssues(first.out), startedIssues(second.out)], [[], [5]]);
  for (const call of [...first.calls, ...second.calls]) {
    const added = call.filter((_, i) => call[i - 1]?.endsWith("label") === true);
    assert.ok(!added.includes("auto"), call.join(" "));
  }
});

test("a tick whose read of who has write access fails is failing and starts nothing", () => {
  afterDeps({ issues: judged([plain(5)]), failsAlways: "api graphql*: collaborators(" });
  const got = serveAsked();
  assert.equal(got.out["status"], "failing");
  assert.match(
    reportOf(got.out),
    /cannot read who has write access to o\/r, which needs write access to it: HTTP 502/u,
  );
  assert.deepEqual([hcCalls(got.calls, "run"), writesTo(got.calls, 5)], [[], []]);
});
