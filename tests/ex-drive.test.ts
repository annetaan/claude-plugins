import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprintOf, renderRecord } from "../plugins/annetaan/scripts/pure/deps-record.ts";
import {
  childRun,
  DRIVE_BASH_MAX_MS,
  driveLabels,
  POLL_SECONDS,
  serveArgv,
  WAIT_CEILING_SECONDS,
  type Start,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/herdr.ts";
import { staleHashOf } from "../plugins/annetaan/skills/ex-drive/scripts/pure/pick.ts";
import type { MacSleep } from "../plugins/annetaan/scripts/pmset.ts";
import {
  heartbeatAt,
  renderHeartbeat,
  type HeartbeatInput,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/dashboard.ts";
import type { Weekly } from "../plugins/annetaan/skills/ex-drive/scripts/pure/deal.ts";

const root = join(import.meta.dirname, "..");
const plugin = join(root, "plugins/annetaan");
const script = join(plugin, "skills/ex-drive/scripts/drive.sh");

const tmp = mkdtempSync(join(tmpdir(), "ex-drive-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
for (const dir of [home, bin, fake]) {
  mkdirSync(dir, { recursive: true });
}
const stateFile = join(fake, "state.json");
const callsFile = join(fake, "calls.log");
const idsFile = join(fake, "ids.log");

const PRELUDE = `import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(${JSON.stringify(stateFile)}, "utf8"));
const save = () => writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(state));
const out = (value) => process.stdout.write(JSON.stringify(value) + "\\n");
`;

const fakeBin = (name: string, body: string): void => {
  writeFileSync(
    join(fake, `${name}.mjs`),
    `${PRELUDE}appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify([${JSON.stringify(name)}, ...args]) + "\\n");\n${body}\nsave();\n`,
  );
  writeFileSync(
    join(bin, name),
    `#!/usr/bin/env bash\nexec '${process.execPath}' '${join(fake, `${name}.mjs`)}' "$@"\n`,
    { mode: 0o755 },
  );
};

fakeBin(
  "herdr-app",
  `if (args[0] === "ls") {
  out({ spaces: state.spaces });
} else if (args[0] === "do" && args[1] === "tab.new") {
  state.terminals.push({ address: "t9", agent: "claude-code", state: "live", status: null, labels: {} });
  out({ pane: "p9", terminal: "t9" });
} else {
  out({ error: "unexpected call" });
  process.exit(1);
}`,
);

fakeBin(
  "hc",
  `appendFileSync(${JSON.stringify(idsFile)}, JSON.stringify([process.env.HC_TERMINAL_ID ?? null, ...args.filter((a) => a !== "--json")]) + "\\n");
const flags = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const fail = (kind, message) => { process.stderr.write(JSON.stringify({ error: { kind, message } })); save(); process.exit(3); };
args.splice(args.indexOf("--json"), 1);
const [command, target] = args;
const found = state.terminals.find((t) => t.address === target);
if (command === "ls") {
  const all = args.includes("--all");
  const labels = flags("--label").map((l) => l.split(/=(.*)/su));
  out({ terminals: state.terminals
    .filter((t) => all || t.state === "live")
    .filter((t) => labels.every(([k, v]) => t.labels[k] === v))
    .map((t) => ({ address: t.address, agent: t.agent, state: t.state, status: t.status?.state ?? undefined })) });
} else if (command === "get") {
  if (found === undefined) fail("not_found", "no terminal " + target);
  out(found);
} else if (command === "label") {
  for (const pair of args.slice(2).filter((a) => a !== "--json")) {
    const [k, v] = pair.split(/=(.*)/su);
    if (v === "") delete found.labels[k];
    else found.labels[k] = v;
  }
  out({});
} else if (command === "kill") {
  found.state = "finished";
  found.status = null;
  out({});
} else if (command === "rm") {
  state.terminals = state.terminals.filter((t) => t.address !== target);
  out({});
} else if (command === "run") {
  const address = "t" + state.next;
  state.next += 1;
  const labels = Object.fromEntries(flags("--label").map((l) => l.split(/=(.*)/su).slice(0, 2)));
  const argv = args.slice(args.indexOf("claude")).filter((a) => a !== "--json");
  state.terminals.push({ address, agent: "claude-code", state: "live", status: null, status_ms: 1, created_ms: 1, labels, argv });
  out({ address });
} else if (command === "read") {
  if (found === undefined) fail("not_found", "no terminal " + target);
  out({ text: found.screen ?? "" });
} else if (command === "wait") {
  const parent = args[3];
  const queued = state.waits[parent];
  const answer = Array.isArray(queued) ? (queued.shift() ?? "timeout") : (queued ?? "empty");
  if (answer === "not_found") fail("not_found", "no terminal " + parent);
  const children = answer === "empty" || answer === "message" ? [] : [{ terminal: "t3", reason: answer === "news" ? "status" : "running" }];
  out({ children, reason: answer === "timeout" || answer === "message" ? answer : "children", terminal: parent });
} else {
  fail("usage", "unexpected call");
}`,
);

fakeBin(
  "gh",
  `const said = args.join(" ");
const query = (args.find((a) => a.startsWith("query=")) ?? "").slice(6);
const names = (labels) => ({ nodes: labels.map((name) => ({ name })) });
const byNo = (n) => state.issues.find((i) => i.number === n);
const url = (n) => "https://github.com/o/r/issues/" + n;
const rest = args[0] === "api" ? (args.find((a) => a.startsWith("repos/o/r/")) ?? "").match(/^repos[/]o[/]r[/]issues[/](?:([0-9]+)([/]comments|[/]timeline)?|comments[/]([0-9]+))$/u) : null;
const dashboards = args.find((a) => a.startsWith("repos/o/r/issues?labels="));
if (state.failsOnce === said) {
  state.failsOnce = null;
  process.stderr.write("HTTP 502\\n");
  save();
  process.exit(1);
} else if (said === "auth status") {
  if (!state.auth) { process.stderr.write("You are not logged into any GitHub hosts.\\n"); save(); process.exit(1); }
} else if (said === "repo view --json nameWithOwner") {
  out({ nameWithOwner: "o/r" });
} else if (said === "repo view --json nameWithOwner --jq .nameWithOwner") {
  process.stdout.write("o/r\\n");
} else if (args[0] === "api" && query.includes("refs(refPrefix")) {
  const open = state.issues.filter((i) => i.state === "OPEN");
  out({ data: { repository: {
    label: { name: "ask" },
    refs: { nodes: [] },
    issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: open.map((i) => ({
      number: i.number, title: i.title, url: url(i.number), body: i.body,
      labels: names(i.labels),
      assignees: { nodes: i.assignees.map((login) => ({ login })) },
      parent: i.parent === null ? null : { number: i.parent, labels: names(byNo(i.parent).labels) },
      subIssues: { nodes: state.issues.filter((s) => s.parent === i.number)
        .map((s) => ({ number: s.number, title: s.title, body: s.body, state: s.state })) },
      blockedBy: { nodes: i.blockedBy.map((n) => ({ number: n, state: byNo(n).state })) },
      comments: { nodes: i.comments.map((body, k) => ({ databaseId: k + 1, body })) },
    })) },
  } } });
} else if (args[0] === "api" && query.includes("closedByPullRequestsReferences")) {
  const repository = {};
  for (const m of query.matchAll(/i([0-9]+): issue/gu)) {
    const i = byNo(Number(m[1]));
    repository["i" + m[1]] = { number: i.number, url: url(i.number), state: i.state, closedAt: i.closedAt,
      assignees: { nodes: i.assignees.map((login) => ({ login })) },
      labels: names(i.labels),
      closedByPullRequestsReferences: { nodes: i.prs } };
  }
  out({ data: { repository } });
} else if (args[0] === "api" && query.includes("updatedAt body")) {
  out({ data: { repository: { issue: state.project } } });
} else if (args[0] === "api" && query.includes("ro: ref(")) {
  out({ data: { repository: { ro: { compare: { status: "IDENTICAL" } }, mo: { totalCount: 0 }, po: { nodes: [] } } } });
} else if (said === "api user --jq .login") {
  process.stdout.write(state.login + "\\n");
} else if (args[0] === "api" && rest !== null) {
  const method = args.includes("-X") ? args[args.indexOf("-X") + 1] : args.includes("-f") ? "POST" : "GET";
  const body = (args.find((a) => a.startsWith("body=")) ?? "").slice(5);
  const [, n, tail, id] = rest;
  if (n !== undefined && tail === "/comments" && method === "GET") {
    for (const c of state.notes.filter((c) => c.issue === Number(n))) {
      out({ id: c.id, login: c.login, body: c.body, created_at: c.created_at, updated_at: c.updated_at });
    }
  } else if (n !== undefined && tail === "/comments" && method === "POST") {
    const at = new Date().toISOString();
    state.notes.push({ id: state.nextNote, issue: Number(n), login: state.login, body, created_at: at, updated_at: at });
    process.stdout.write(state.nextNote + "\\n");
    state.nextNote += 1;
  } else if (n !== undefined && tail === "/timeline") {
    for (const e of state.timeline[n] ?? []) out(e);
  } else if (n !== undefined && tail === undefined && method === "PATCH") {
    byNo(Number(n)).body = body;
    out({});
  } else if (n !== undefined && tail === undefined) {
    const i = byNo(Number(n));
    out({ state: i.state.toLowerCase(), labels: i.labels.map((name) => ({ name })), assignees: i.assignees.map((login) => ({ login })) });
  } else if (id !== undefined && method === "PATCH") {
    const c = state.notes.find((c) => c.id === Number(id));
    c.body = body;
    c.updated_at = new Date().toISOString();
    for (const [announced, reply] of Object.entries(state.replies)) {
      if (reply.issue !== undefined && body.includes("\\n" + announced + "\\n")) {
        Object.assign(byNo(reply.issue.number), reply.issue);
      }
      for (const other of body.includes("\\n" + announced + "\\n") ? state.notes.filter((n) => n.login === reply.login) : []) {
        other.body = reply.body ?? other.body;
        other.updated_at = reply.wakes ? c.updated_at : other.updated_at;
      }
    }
    out({});
  } else if (id !== undefined && method === "DELETE") {
    state.notes = state.notes.filter((c) => c.id !== Number(id));
  } else {
    process.stderr.write("fake gh: unexpected " + said + "\\n");
    save();
    process.exit(1);
  }
} else if (args[0] === "api" && dashboards !== undefined) {
  const wanted = new URLSearchParams(dashboards.split("?")[1]).get("state").toUpperCase();
  for (const i of state.issues) {
    if (i.labels.includes(new URLSearchParams(dashboards.split("?")[1]).get("labels")) && i.state === wanted && !state.unlisted.includes(i.number)) out(i.number);
  }
} else if (args[0] === "issue" && args[1] === "create") {
  if (state.rivalDashboard !== null) state.issues.push(state.rivalDashboard);
  const n = state.nextIssue;
  state.nextIssue += 1;
  state.issues.push({ number: n, title: args[args.indexOf("--title") + 1], body: args[args.indexOf("--body") + 1],
    labels: [args[args.indexOf("--label") + 1]], assignees: [], parent: null, state: "OPEN", closedAt: null,
    blockedBy: [], comments: [], prs: [] });
  process.stdout.write(url(n) + "\\n");
} else if (args[0] === "issue" && args[1] === "reopen") {
  byNo(Number(args[2])).state = "OPEN";
} else if (args[0] === "issue" && args[1] === "close") {
  byNo(Number(args[2])).state = "CLOSED";
  const at = new Date().toISOString();
  state.notes.push({ id: state.nextNote, issue: Number(args[2]), login: state.login, body: args[args.indexOf("--comment") + 1], created_at: at, updated_at: at });
  state.nextNote += 1;
} else if (args[0] === "issue" && args[1] === "view") {
  const i = byNo(Number(args[2]));
  out({ number: i.number, url: url(i.number), body: i.body });
} else if (args[0] === "issue" && args[1] === "edit") {
  const n = Number(args[2]);
  const i = byNo(n);
  const values = (flag) => args.flatMap((a, k) => (a === flag ? args[k + 1].split(",") : []));
  i.assignees = i.assignees.filter((a) => !values("--remove-assignee").includes(a));
  i.labels = i.labels.filter((l) => !values("--remove-label").includes(l));
  for (const login of values("--add-assignee")) {
    const rival = state.rivals[n];
    const events = state.timeline[n] ?? [];
    if (rival !== undefined && !i.assignees.includes(rival)) {
      i.assignees.push(rival);
      events.push({ id: 1, created_at: "2026-12-01T00:00:00Z", login: rival });
    }
    if (!i.assignees.includes(login)) i.assignees.push(login);
    events.push({ id: 100 + events.length, created_at: new Date().toISOString(), login });
    state.timeline[n] = events;
  }
  for (const label of values("--add-label")) if (!i.labels.includes(label)) i.labels.push(label);
  const change = state.changesAfter[said];
  if (change !== undefined) {
    Object.assign(i, change.issue);
    state.timeline[n] = change.timeline ?? state.timeline[n];
  }
} else if (args[0] === "label" && args[1] === "create") {
  process.stderr.write("label already exists\\n");
  save();
  process.exit(1);
} else if (args[0] === "pr" && args[1] === "list" && args.includes("merged")) {
  out(state.merged);
} else if (args[0] === "pr" && args[1] === "list") {
  out([]);
} else if (args[0] === "issue" && args[1] === "list") {
  out(state.decisions);
} else {
  process.stderr.write("fake gh: unexpected " + said + "\\n");
  save();
  process.exit(1);
}`,
);

fakeBin(
  "claude",
  `if (!args.includes("haiku") || state.usage === null) process.exit(1);
const now = Math.floor(Date.now() / 1000);
const five_hour = state.usage.used === null ? undefined : { utilization: state.usage.used / 100, resetsAt: now + state.usage.resetsIn };
const seven_day = { utilization: state.usage.weekUsed / 100, resetsAt: now + state.usage.weekResetsIn };
out({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: { five_hour, seven_day } } });`,
);

fakeBin(
  "pmset",
  `if (state.mac === null) process.exit(1);
if (args.join(" ") === "-g custom") {
  process.stdout.write("Battery Power:\\n sleep                5\\nAC Power:\\n sleep                " + state.mac.sleep + "\\n");
} else if (args.join(" ") === "-g batt") {
  process.stdout.write("Now drawing from '" + (state.mac.power === "ac" ? "AC Power" : "Battery Power") + "'\\n");
} else {
  process.exit(1);
}`,
);

const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("HC_"))),
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CEILING_DIRECTORIES: realpathSync(tmp),
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const workDir = join(tmp, "work");
const git = (...args: readonly string[]): void => {
  const result = spawnSync("git", args, { cwd: workDir, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
};
spawnSync("git", ["init", "-q", "--bare", "-b", "main", join(tmp, "origin.git")], { env });
spawnSync("git", ["init", "-q", "-b", "main", workDir], { env });
const work = realpathSync(workDir);
mkdirSync(join(work, ".claude"));
git("remote", "add", "origin", "../origin.git");

const setExpress = (on: boolean, decisions = "issue", more = ""): void => {
  writeFileSync(
    join(work, ".claude/annetaan-settings.md"),
    `---\nlevel: standard\nexpress: ${on}\ndecisions: ${decisions}\nevaluated: 2026-11-23\nreview-by: 2099-01-01\n${more}---\n`,
  );
  git("add", ".claude/annetaan-settings.md");
  git("commit", "-q", "-m", `express ${on} decisions ${decisions}`);
  git("push", "-q", "origin", "main");
};
setExpress(true);

type Terminal = {
  address: string;
  agent: string | null;
  state: "live" | "finished";
  status: { state: string } | null;
  status_ms: number;
  created_ms: number;
  labels: Record<string, string>;
  argv: string[];
  screen?: string;
};

type FakeIssue = {
  number: number;
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
  parent: number | null;
  state: "OPEN" | "CLOSED";
  closedAt: string | null;
  blockedBy: number[];
  comments: string[];
  prs: { url: string; isDraft: boolean; state: string }[];
};

const plain = (number: number, more: Partial<FakeIssue> = {}): FakeIssue => ({
  number,
  title: `Issue ${number}`,
  body: `Body of ${number}.`,
  labels: [],
  assignees: [],
  parent: null,
  state: "OPEN",
  closedAt: null,
  blockedBy: [],
  comments: [],
  prs: [],
  ...more,
});

const judged = (issues: readonly FakeIssue[]): FakeIssue[] =>
  issues.map((i) => {
    const subIssues = i.labels.includes("project")
      ? issues
          .filter((s) => s.parent === i.number && s.state === "OPEN")
          .map((s) => ({ number: s.number, title: s.title, body: s.body }))
      : [];
    const fingerprint = fingerprintOf({ title: i.title, body: i.body, subIssues });
    return {
      ...i,
      comments: [renderRecord({ fingerprint, files: [], needs: [], owned: [], keptOff: [] })],
    };
  });

const SPACE = { id: "s1", name: "proj" };
const CREATED = Date.parse("2026-12-01T00:00:00.000Z");

const drive = (more: Readonly<Record<string, string>> = {}, keep = 10): Terminal => ({
  address: "t1",
  agent: "claude-code",
  state: "live",
  status: { state: "idle" },
  status_ms: CREATED,
  created_ms: CREATED,
  labels: {
    ...Object.fromEntries(driveLabels(work, 2, keep).map((l) => l.split(/=(.*)/su).slice(0, 2))),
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
  prompt = issue === null ? "/annetaan:ex-deps" : `/annetaan:ex-workflow https://x/${issue}`,
): Terminal => ({
  address,
  agent: live ? "claude-code" : null,
  state: live ? "live" : "finished",
  status: status === null ? null : { state: status },
  status_ms: statusMs,
  created_ms: 1,
  labels: {
    "annetaan.ex-drive": role,
    "annetaan.ex-drive.clone": work,
    ...(issue === null ? {} : { "annetaan.ex-drive.issue": String(issue) }),
    "herdr.space": "s1",
  },
  argv: ["claude", "--remote-control", "x", "--", prompt],
});

const ME = "me";

type Note = {
  readonly id: number;
  readonly issue: number;
  readonly login: string;
  body: string;
  readonly created_at: string;
  updated_at: string;
};

type Usage = {
  readonly used: number | null;
  readonly resetsIn: number;
  readonly weekUsed: number;
  readonly weekResetsIn: number;
};

const ROOM: Usage = { used: 0, resetsIn: 3600, weekUsed: 0, weekResetsIn: 6 * 86_400 };
const FULL: Usage = { used: 95, resetsIn: 3600, weekUsed: 0, weekResetsIn: 6 * 86_400 };

const AWAKE: MacSleep = { sleep: 0, power: "ac" };

type AssignedEvent = { readonly id: number; readonly created_at: string; readonly login: string };

type Reply = {
  readonly login: string;
  readonly body?: string;
  readonly wakes: boolean;
  readonly issue?: Partial<FakeIssue> & { readonly number: number };
};

type HcWait = "news" | "message" | "empty" | "timeout" | "not_found";

const setup = (more: {
  readonly tabs?: Readonly<Record<string, readonly string[]>>;
  readonly terminals?: readonly Terminal[];
  readonly issues?: readonly FakeIssue[];
  readonly project?: unknown;
  readonly merged?: unknown;
  readonly decisions?: unknown;
  readonly auth?: boolean;
  readonly waits?: Readonly<Record<string, HcWait | readonly HcWait[]>>;
  readonly usage?: Usage | null;
  readonly mac?: MacSleep | null;
  readonly notes?: readonly Note[];
  readonly unlisted?: readonly number[];
  readonly rivalDashboard?: FakeIssue;
  readonly rivals?: Readonly<Record<number, string>>;
  readonly replies?: Readonly<Record<string, Reply>>;
  readonly failsOnce?: string;
  readonly timeline?: Readonly<Record<number, readonly AssignedEvent[]>>;
  readonly changesAfter?: Readonly<
    Record<
      string,
      { readonly issue: Partial<FakeIssue>; readonly timeline?: readonly AssignedEvent[] }
    >
  >;
}): void => {
  const tabs = more.tabs ?? { main: ["t0"], "ex-drive": ["t1"] };
  writeFileSync(
    stateFile,
    JSON.stringify({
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
      terminals: more.terminals ?? [],
      next: 20,
      issues: more.issues ?? [],
      project: more.project ?? null,
      merged: more.merged ?? [],
      decisions: more.decisions ?? [],
      auth: more.auth ?? true,
      waits: more.waits ?? {},
      usage: more.usage === undefined ? ROOM : more.usage,
      mac: more.mac === undefined ? AWAKE : more.mac,
      login: ME,
      notes: more.notes ?? [],
      nextNote: 1000,
      nextIssue: 100,
      timeline: more.timeline ?? {},
      unlisted: more.unlisted ?? [],
      rivalDashboard: more.rivalDashboard ?? null,
      rivals: more.rivals ?? {},
      replies: more.replies ?? {},
      changesAfter: more.changesAfter ?? {},
      failsOnce: more.failsOnce ?? null,
    }),
  );
  rmSync(callsFile, { force: true });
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

const ran = (
  args: readonly string[],
  self: string | null = "t1",
): {
  readonly out: Json;
  readonly calls: readonly (readonly string[])[];
  readonly ids: readonly (readonly (string | null)[])[];
} => {
  rmSync(callsFile, { force: true });
  rmSync(idsFile, { force: true });
  const result = spawnSync(script, args, {
    cwd: work,
    env: { ...env, ...(self === null ? {} : { HC_TERMINAL_ID: self }) },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return {
    out: JSON.parse(result.stdout) as Json,
    calls: readLog<readonly string[]>(callsFile),
    ids: readLog<readonly (string | null)[]>(idsFile),
  };
};

const hcCalls = (calls: readonly (readonly string[])[], command: string) =>
  calls.filter((call) => call[0] === "hc" && call[1] === command).map((call) => call.slice(1));

const withJson = (args: readonly string[]): readonly string[] => [
  args[0] ?? "",
  "--json",
  ...args.slice(1),
];

const runArgs = (start: Start): readonly string[] =>
  withJson(childRun(work, SPACE, start, env.PATH));

test("childRun passes the drive's PATH to claude", () => {
  const cases: readonly (readonly [Start, string, string])[] = [
    [{ kind: "deps", issue: null, url: null }, "proj: ex-deps", "/annetaan:ex-deps"],
    [
      { kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5" },
      "proj: #5",
      "/annetaan:ex-workflow https://github.com/o/r/issues/5",
    ],
    [
      { kind: "pj-auto", issue: 7, url: "https://github.com/o/r/issues/7" },
      "proj: #7",
      "/annetaan:ex-pj-auto 7",
    ],
  ];
  for (const [start, name, prompt] of cases) {
    const argv = childRun("/w", SPACE, start, "/a:/b");
    assert.deepEqual(argv.slice(argv.indexOf("env")), [
      "env",
      "PATH=/a:/b",
      "claude",
      "--remote-control",
      name,
      "--",
      prompt,
    ]);
  }
});

type FakeState = {
  terminals: Terminal[];
  issues: FakeIssue[];
  notes: Note[];
} & Record<string, unknown>;

const fakeState = (): FakeState => JSON.parse(readFileSync(stateFile, "utf8")) as FakeState;

const saveFake = (value: FakeState): void => {
  writeFileSync(stateFile, JSON.stringify(value));
};

const DEPS_LOCK = "**[ex-deps]** Lock: ";

const lockNotes = (): readonly Note[] =>
  fakeState().notes.filter((n) => n.body.startsWith(DEPS_LOCK) || / lock: /u.test(n.body));

const heartbeatOf = (login: string): Note | undefined =>
  fakeState().notes.find((n) => n.login === login && n.body.startsWith("**[ex-drive]** Machine: "));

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
  plain(number, { title: "ex-drive dashboard", body: "", labels: ["drive-dashboard"], ...more });

const depsDashboardIssue = (number: number): FakeIssue =>
  plain(number, { title: "ex-deps dashboard", body: "", labels: ["deps-dashboard"] });

const depsLock = (id: number, issue: number, login: string, agoMs: number): Note =>
  note(
    id,
    issue,
    login,
    `${DEPS_LOCK}${login} (updated ${new Date(Date.now() - agoMs).toISOString()})`,
    agoMs,
  );

const heartbeatBody = (
  login: string,
  issues: readonly number[],
  more: Partial<HeartbeatInput> = {},
): string =>
  renderHeartbeat({
    login,
    runs: 2,
    free: 2,
    heldUntil: null,
    weekly: null,
    going: [],
    issues,
    passed: new Map(),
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

const EXPRESS_OFF =
  "express mode is off in this repository: it needs express: true and decisions: issue or pr; /annetaan:settings sets both";

test("start with express off stops express-off", () => {
  setup({ tabs: { main: ["t0"] } });
  setExpress(false);
  try {
    const got = ran(["start"], "t0");
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "express-off",
      message: EXPRESS_OFF,
    });
    assert.deepEqual(
      got.calls.filter((call) => call[1] === "do"),
      [],
    );
  } finally {
    setExpress(true);
  }
  setup({ tabs: { main: ["t0"] }, auth: false });
  assert.equal(ran(["start"], "t0").out["reason"], "gh-auth");
});

test("start with express true and decisions ask stops express-off", () => {
  setup({ tabs: { main: ["t0"] } });
  setExpress(true, "ask");
  try {
    const got = ran(["start"], "t0");
    assert.deepEqual(got.out, { status: "stop", reason: "express-off", message: EXPRESS_OFF });
    assert.deepEqual(
      got.calls.filter((call) => call[1] === "do"),
      [],
    );
  } finally {
    setExpress(true);
  }
});

test("tick with express true and decisions pr goes on", () => {
  setup({ terminals: [drive()], issues: judged([plain(5), plain(6)]) });
  setExpress(true, "pr");
  try {
    const got = ran(["tick"]);
    assert.equal(got.out["status"], "going");
    assert.notEqual(got.out["reason"], "express-off");
  } finally {
    setExpress(true);
  }
});

test("start opens the ex-drive tab with the restricted serve argv", () => {
  setup({ tabs: { main: ["t0"] } });
  const got = ran(["start"], "t0");
  assert.deepEqual(got.out, {
    status: "started",
    terminal: "t9",
    tab: "ex-drive",
    session: "proj: ex-drive",
    runs: 2,
    keep: 10,
    mac: AWAKE,
  });
  const tabNew = got.calls.find((call) => call[2] === "tab.new");
  assert.deepEqual(JSON.parse(tabNew?.[3] ?? "null"), {
    space: "s1",
    name: "ex-drive",
    folder: work,
    argv: serveArgv("proj", plugin, join(plugin, "skills/ex-drive/scripts/drive.sh")),
    focus: false,
  });
  assert.deepEqual(serveArgv("proj", "/p", "/p/drive.sh"), [
    "env",
    "BASH_MAX_TIMEOUT_MS=86400000",
    "claude",
    "--remote-control",
    "proj: ex-drive",
    "--restricted",
    "--plugin-dir",
    "/p",
    "--tools",
    "Bash",
    "--permission-mode",
    "dontAsk",
    "--allowedTools",
    "Bash(/p/drive.sh *)",
    "--",
    "/annetaan:ex-drive serve",
  ]);
  assert.deepEqual(hcCalls(got.calls, "label"), [
    ["label", "--json", "t9", ...driveLabels(work, 2, 10)],
  ]);
  assert.ok(
    !childRun(work, SPACE, { kind: "workflow", issue: 5, url: "u" }, env.PATH).some((arg) =>
      arg.includes("BASH_MAX_TIMEOUT_MS"),
    ),
  );
  setup({ tabs: { main: ["t0"] } });
  assert.equal(ran(["start", "--runs", "3"], "t0").out["runs"], 3);
});

test("start prints how this Mac sleeps", () => {
  const cases: readonly (readonly [string, MacSleep, readonly Terminal[]])[] = [
    ["started", { sleep: 1, power: "ac" }, []],
    ["started", { sleep: 1, power: "battery" }, []],
    ["restarted", { sleep: 1, power: "ac" }, [{ ...drive(), agent: null }]],
    ["running", { sleep: 0, power: "ac" }, [drive()]],
  ];
  for (const [status, mac, terminals] of cases) {
    setup({ tabs: { main: ["t0"], "ex-drive": ["t1"] }, terminals, mac });
    const { out } = ran(["start"], "t0");
    assert.deepEqual([out["status"], out["mac"]], [status, mac]);
  }
});

test("start without pmset opens the drive and prints mac null", () => {
  setup({ tabs: { main: ["t0"] }, mac: null });
  const got = ran(["start"], "t0");
  assert.deepEqual([got.out["status"], got.out["mac"]], ["started", null]);
  assert.equal(got.calls.filter((call) => call[2] === "tab.new").length, 1);
});

test("start with a live drive reports running and sets runs", () => {
  setup({ tabs: { main: ["t0"], "ex-drive": ["t1"] }, terminals: [drive()] });
  const plainStart = ran(["start"], "t0");
  assert.deepEqual(plainStart.out, {
    status: "running",
    terminal: "t1",
    space: "proj",
    runs: 2,
    keep: 10,
    mac: AWAKE,
  });
  assert.deepEqual(hcCalls(plainStart.calls, "label"), []);
  const more = ran(["start", "--runs", "3"], "t0");
  assert.deepEqual(more.out, {
    status: "running",
    terminal: "t1",
    space: "proj",
    runs: 3,
    keep: 10,
    mac: AWAKE,
  });
  assert.deepEqual(hcCalls(more.calls, "label"), [
    ["label", "--json", "t1", "annetaan.ex-drive.runs=3"],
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

test("tick starts ex-deps with no lock comment and picks nothing while ex-deps's lock is live, whoever holds it", () => {
  setup({ terminals: [drive()], issues: [plain(5), plain(6)] });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  assert.deepEqual(got.out["started"], [
    { kind: "deps", issue: null, url: null, terminal: "t20", session: "proj: ex-deps" },
  ]);
  assert.deepEqual(got.out["dashboard"], { number: 100, url: "https://github.com/o/r/issues/100" });
  assert.deepEqual(hcCalls(got.calls, "run"), [runArgs({ kind: "deps", issue: null, url: null })]);
  assert.ok(hcCalls(got.calls, "run")[0]?.includes("--no-notify"));
  const stale = labelCalls(got.calls);
  assert.equal(stale.length, 1);
  assert.match(stale[0]?.[1] ?? "", /^annetaan\.ex-drive\.stale=[0-9a-f]{64}$/u);
  assert.notEqual(stale[0]?.[1], `annetaan.ex-drive.stale=${staleHashOf([])}`);
  assert.deepEqual(lockNotes(), []);
  assert.ok(
    commentWrites(got.calls).every((line) => line.includes("Machine: ")),
    commentWrites(got.calls).join("\n"),
  );
  const tab = fakeState();
  tab.issues = [...tab.issues, depsDashboardIssue(60)];
  tab.notes = [...tab.notes, depsLock(500, 60, ME, 60_000)];
  saveFake(tab);
  const held = ran(["tick"]);
  assert.deepEqual(hcCalls(held.calls, "run"), []);
  for (const holder of ["other", ME]) {
    setup({
      terminals: [drive()],
      issues: judged([plain(5), plain(6), dashboardIssue(50), depsDashboardIssue(60)]),
      notes: [depsLock(1, 60, holder, 60_000)],
    });
    const locked = ran(["tick"]);
    assert.deepEqual(hcCalls(locked.calls, "run"), [], holder);
    assert.deepEqual(
      commentWrites(locked.calls).filter((line) => !line.includes("Machine: ")),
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
  const lapsed = ran(["tick"]);
  assert.deepEqual(startedIssues(lapsed.out), [5, 6]);
  assert.deepEqual(
    lockNotes().map((n) => n.id),
    [1],
  );
});

test("tick clears the stale label when it closes its ex-deps terminal while a lock is live", () => {
  for (const status of ["done", "blocked"] as const) {
    setup({
      terminals: [
        drive({ "annetaan.ex-drive.stale": "0".repeat(64) }),
        child("t2", "deps", null, true, status),
      ],
      tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
      issues: [plain(5), dashboardIssue(50), depsDashboardIssue(60)],
      notes: [depsLock(1, 60, "other", 60_000)],
    });
    const got = ran(["tick"]);
    assert.deepEqual(got.out["closed"], [{ kind: "deps", issue: null, url: null, terminal: "t2" }]);
    assert.deepEqual(got.out["superseded"], []);
    assert.deepEqual(labelCalls(got.calls), [["t1", "annetaan.ex-drive.stale="]]);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(
      lockNotes().map((n) => [n.id, n.login]),
      [[1, "other"]],
    );
    const freed = fakeState();
    freed.notes = freed.notes.filter((n) => n.id !== 1);
    saveFake(freed);
    const again = ran(["tick"]);
    assert.deepEqual(hcCalls(again.calls, "run"), [
      runArgs({ kind: "deps", issue: null, url: null }),
    ]);
  }
  afterDeps({
    terminals: [
      drive({ "annetaan.ex-drive.stale": "0".repeat(64) }),
      child("t2", "deps", null, true, "done"),
    ],
  });
  const free = ran(["tick"]);
  assert.ok(!labelCalls(free.calls).some((call) => call[1] === "annetaan.ex-drive.stale="));
});

test("tick edits the dashboard body with no lock comment while another run holds ex-deps's lock", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50), depsDashboardIssue(60)]),
    notes: [depsLock(1, 60, "other", 60_000)],
  });
  const got = ran(["tick"]);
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

test("tick after deps claims and starts runs that end with the drive, with the herdr.space label", () => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
    issues: judged([plain(5), plain(6), plain(7)]),
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  const runs = hcCalls(got.calls, "run");
  assert.deepEqual(runs, [
    runArgs({ kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5" }),
    runArgs({ kind: "workflow", issue: 6, url: "https://github.com/o/r/issues/6" }),
  ]);
  for (const args of runs) {
    assert.deepEqual(args.slice(0, 4), ["run", "--json", "--bg", "--no-notify"]);
    assert.ok(args.includes("herdr.space=s1"));
  }
  assert.deepEqual(runs[0]?.slice(-5, -1), ["claude", "--remote-control", "proj: #5", "--"]);
  assert.equal(runs[0]?.at(-1), "/annetaan:ex-workflow https://github.com/o/r/issues/5");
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
test("tick kills and removes a finished run", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "done", Date.parse("2026-12-02T00:00:10Z"))],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" }), plain(6)]),
  });
  const got = ran(["tick"]);
  assert.deepEqual(got.out["closed"], [
    { kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5", terminal: "t3" },
  ]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t3"]]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.deepEqual(got.out["started"], [
    {
      kind: "workflow",
      issue: 6,
      url: "https://github.com/o/r/issues/6",
      terminal: "t20",
      session: "proj: #6",
    },
  ]);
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

test("tick releases a run tab closed by hand with one edit that takes the login and driving off, and drops it from the heartbeat", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, false, null),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), 60_000)],
  });
  const got = ran(["tick"]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [
    ["rm", "--json", "t2"],
    ["rm", "--json", "t3"],
  ]);
  assert.deepEqual(got.out["closed"], [{ kind: "deps", issue: null, url: null, terminal: "t2" }]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  inOrder(giveBackCalls(got.calls));
  const five = issueNow(5);
  assert.deepEqual([five?.assignees, five?.labels], [[], []]);
  assert.match(ownComment(), /^Issues: none$/mu);
  assert.doesNotMatch(ownComment(), /^Giving back: /mu);
  assert.equal(heartbeatOf(ME)?.id, 1);
});
const subIssue = (number: number, decision: "open" | "none") => ({
  number,
  url: `https://github.com/o/r/issues/${number}`,
  title: `Task ${number}`,
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  body: `## Goal\n\nRename foo.\n\n## Design\n\n- \`src/app.ts\` (changed): rename \`foo\`.\n\n## Acceptance criteria\n\n- \`foo\` is renamed.\n\n## Decisions\n\n${
    decision === "open"
      ? "### D1. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- [ ] `bar` (recommended)\n  - the export is `bar`\n- [ ] `baz`\n  - the export is `baz`\n"
      : "None.\n"
  }\n## Out of scope\n\nNothing.\n`,
  labels: { nodes: [{ name: "ready" }] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
});

const projectOf = (decision: "open" | "none") => ({
  number: 7,
  url: "https://github.com/o/r/issues/7",
  title: "Project",
  state: "OPEN",
  stateReason: null,
  updatedAt: "2000-01-01T00:00:00Z",
  body: "From: `main`\n\n## Goal\n\nx\n\n## Order\n\n1. #8\n",
  labels: { nodes: [{ name: "project" }] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
  subIssues: { totalCount: 1, nodes: [subIssue(8, decision)] },
});

test("tick reads a parent's next with express and starts ex-pj-auto on user held only when another step is named", () => {
  const issues = judged([
    plain(7, { labels: ["project"], body: "From: `main`\n\n## Goal\n\nx\n\n## Order\n\n1. #8\n" }),
    plain(8, { parent: 7, labels: ["ready"] }),
  ]);
  const terminals = [drive(), child("t2", "deps", null, true, "done")];
  setup({ terminals, issues, project: projectOf("open"), tabs: { "ex-drive": ["t1"] } });
  const held = ran(["tick"]);
  assert.equal(held.out["status"], "idle");
  assert.deepEqual(hcCalls(held.calls, "run"), []);
  assert.deepEqual((held.out["digest"] as { readonly waits: readonly unknown[] }).waits, [
    {
      why: "project",
      url: "https://github.com/o/r/issues/7",
      next: "user",
      reason: "held",
      issues: ["https://github.com/o/r/issues/8"],
    },
  ]);
  setup({ terminals, issues, project: projectOf("none"), tabs: { "ex-drive": ["t1"] } });
  const going = ran(["tick"]);
  assert.deepEqual(hcCalls(going.calls, "run"), [
    runArgs({ kind: "pj-auto", issue: 7, url: "https://github.com/o/r/issues/7" }),
  ]);
  assert.equal(hcCalls(going.calls, "run")[0]?.at(-1), "/annetaan:ex-pj-auto 7");
});

test("tick with a malformed exclude-labels beside express: true stops settings and starts nothing", () => {
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  setExpress(true, "issue", "exclude-labels: idea\nmerge-resolver: bash resolve.sh\n");
  try {
    const got = ran(["tick"]);
    assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "settings"]);
    assert.deepEqual(got.out["problems"], [
      ".claude/annetaan-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]",
    ]);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  } finally {
    setExpress(true);
  }
});

test("tick outside the drive terminal stops not-drive", () => {
  setup({ terminals: [drive(), child("t3", "run", 5, true, "working")] });
  for (const self of [null, "t3"]) {
    const got = ran(["tick"], self);
    assert.equal(got.out["status"], "stop");
    assert.equal(got.out["reason"], "not-drive");
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  }
});

test("tick idle prints the digest", () => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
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
        body: "Closes #4\n\n# Done\n",
      },
      {
        number: 42,
        title: "Reported",
        url: "https://github.com/o/r/pull/42",
        closingIssuesReferences: [],
        body: "Closes #7\n\n## Run decisions\n\n### Keep Redis\n\nArea: infrastructure\n\n#### What was decided\n\n```text\n### Fenced\n```\n\n### Three retries\n\nArea: delivery\n\n# Reported\n\n### Not a decision\n",
      },
    ],
    decisions: [{ number: 41, title: "A decision", url: "https://github.com/o/r/issues/41" }],
  });
  const before = Date.now();
  const got = ran(["tick"]);
  const digest = got.out["digest"] as Json;
  const since = String(digest["since"]);
  ranBetween(Date.parse(since), before, Date.now(), -24 * 3_600_000);
  assert.deepEqual(got.out, {
    status: "idle",
    runs: 2,
    started: [],
    closed: [{ kind: "deps", issue: null, url: null, terminal: "t2" }],
    returned: [],
    superseded: [],
    dashboard: { number: 100, url: "https://github.com/o/r/issues/100" },
    digest: {
      since,
      merged: [
        {
          number: 40,
          title: "Done",
          url: "https://github.com/o/r/pull/40",
          closes: ["https://github.com/o/r/issues/4"],
          decisions: [],
        },
        {
          number: 42,
          title: "Reported",
          url: "https://github.com/o/r/pull/42",
          closes: [],
          decisions: ["Keep Redis", "Three retries"],
        },
      ],
      decisions: [{ number: 41, title: "A decision", url: "https://github.com/o/r/issues/41" }],
      waits: [
        {
          why: "hold",
          url: "https://github.com/o/r/issues/9",
          blocks: ["https://github.com/o/r/issues/6"],
        },
        {
          why: "taken",
          url: "https://github.com/o/r/issues/5",
          prs: [{ url: "https://github.com/o/r/pull/50", draft: true, state: "OPEN" }],
        },
      ],
    },
    same: false,
  });
  const merged = got.calls.filter((call) => call[0] === "gh" && call[1] === "pr");
  assert.ok(merged.length > 0);
  for (const call of merged) {
    assert.ok(call.includes(`merged:>=${since}`));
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

test("wait outside the drive terminal stops not-drive", () => {
  setup({ terminals: [drive(), child("t3", "run", 5, true, "working")] });
  for (const self of [null, "t3"]) {
    const got = ran(["wait"], self);
    assert.equal(got.out["status"], "stop");
    assert.equal(got.out["reason"], "not-drive");
    assert.deepEqual(hcCalls(got.calls, "wait"), []);
  }
});

const SHOWN = "annetaan.ex-drive.shown";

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

test("wait on news runs one round as the drive and prints its report with same", () => {
  setup({
    terminals: [drive(), child("t3", "run", 6, true, "working")],
    tabs: { "ex-drive": ["t1"], "#6": ["t3"] },
    issues: judged([plain(6, { labels: ["driving"], assignees: [ME] })]),
  });
  const first = ran(["tick"]);
  assert.deepEqual([first.out["status"], first.out["same"]], ["going", false]);
  waitingWith("news");
  const got = ran(["wait"]);
  assert.deepEqual([got.out["status"], got.out["same"]], ["going", true]);
  assert.deepEqual(hcCalls(got.calls, "wait"), [
    ["wait", "--json", "--children", "any", "t1", "--timeout", String(POLL_SECONDS)],
  ]);
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "120"]]);
  assert.equal(commentPatches(got.calls) >= 1, true);
});

test("wait runs silent rounds while the report stays the same, and wakes with no round when someone types", () => {
  idleDrive();
  const first = ran(["tick"]);
  assert.deepEqual([first.out["status"], first.out["same"]], ["idle", false]);
  const shown = shownNow();
  assert.ok(shown !== undefined);
  waitingWith(["timeout", "timeout", "message"]);
  const got = ran(["wait"]);
  assert.deepEqual(got.out, { status: "woke" });
  assert.deepEqual(waitsOf(got.ids), [
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
  ]);
  assert.ok(commentPatches(got.calls) >= 2, `${commentPatches(got.calls)} PATCHes`);
  assert.deepEqual(claudeCalls(got.calls), []);
  assert.equal(shownNow(), shown);
});

test("wait on a message prints woke with no gh call", () => {
  idleDrive();
  waitingWith("message");
  const got = ran(["wait"]);
  assert.deepEqual(got.out, { status: "woke" });
  assert.deepEqual(ghLines(got.calls), []);
});

test("wait prints a round with a closed entry after a timeout, with same true", () => {
  idleDrive();
  ran(["tick"]);
  const state = fakeState();
  waitingWith("timeout", {
    terminals: [...state.terminals, child("t2", "deps", null, true, "done")],
  });
  const got = ran(["wait"]);
  assert.deepEqual([got.out["status"], got.out["same"]], ["idle", true]);
  assert.deepEqual(got.out["closed"], [{ kind: "deps", issue: null, url: null, terminal: "t2" }]);
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "120"]]);
});

test("wait prints a round whose digest changed with same false and keeps its key", () => {
  idleDrive();
  ran(["tick"]);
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
  const got = ran(["wait"]);
  assert.deepEqual([got.out["status"], got.out["same"]], ["idle", false]);
  assert.deepEqual(
    (got.out["digest"] as { readonly merged: readonly Json[] }).merged.map((pr) => pr["number"]),
    [41],
  );
  const after = shownNow();
  assert.ok(after !== undefined && after !== before);
  assert.deepEqual(
    labelCalls(got.calls, true).filter((call) => call.some((l) => l.startsWith(`${SHOWN}=`))),
    [["t1", `${SHOWN}=${after}`]],
  );
  assert.equal(ran(["tick"]).out["same"], true);
});

test("wait reads its own terminal without an identity before each look", () => {
  idleDrive();
  waitingWith("message");
  const got = ran(["wait"]);
  const reads = got.ids.filter(([, command]) => command === "ls" || command === "get");
  assert.deepEqual(reads, [[null, "get", "t1"]]);
});

test("wait stops herdr when the drive's terminal is gone for hc wait", () => {
  setup({ terminals: [drive()], waits: { t1: "not_found" } });
  const got = ran(["wait"]);
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "herdr"]);
});

test("the Bash timeout of drive.sh wait in the serve section is above the wait's ceiling", () => {
  const skill = readFileSync(join(plugin, "skills/ex-drive/SKILL.md"), "utf8");
  const found =
    /`timeout` set to (?<ms>[0-9]+):\n\n```bash\n\$DRIVE\/scripts\/drive\.sh wait\n```/u.exec(
      skill,
    );
  assert.ok(
    found?.groups !== undefined,
    "the serve section names no Bash timeout for drive.sh wait",
  );
  assert.equal(Number(found.groups["ms"]), DRIVE_BASH_MAX_MS);
  assert.ok(DRIVE_BASH_MAX_MS >= (WAIT_CEILING_SECONDS + POLL_SECONDS) * 1000);
});

const HELD = "annetaan.ex-drive.held";
const LOCAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/u;

const claudeCalls = (calls: readonly (readonly string[])[]) =>
  calls.filter((call) => call[0] === "claude");

const labelCalls = (calls: readonly (readonly string[])[], withShown = false) =>
  hcCalls(calls, "label")
    .map((call) => call.slice(2))
    .filter((call) => withShown || !call.slice(1).every((l) => l.startsWith(`${SHOWN}=`)));

const driveLabelsNow = (): Readonly<Record<string, string>> =>
  (
    JSON.parse(readFileSync(stateFile, "utf8")) as { readonly terminals: readonly Terminal[] }
  ).terminals.find((t) => t.address === "t1")?.labels ?? {};

const afterDeps = (more: Partial<Parameters<typeof setup>[0]> = {}): void => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
    issues: judged([plain(5), plain(6)]),
    ...more,
  });
};

test("tick with room starts the planned runs after one room check with the drive's keep", () => {
  const roomAtKeep5: Usage = { used: 10, resetsIn: 3600, weekUsed: 86, weekResetsIn: 86_400 };
  afterDeps({
    terminals: [drive({}, 5), child("t2", "deps", null, true, "done")],
    usage: roomAtKeep5,
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  assert.equal(hcCalls(got.calls, "run").length, 2);
  const claude = claudeCalls(got.calls);
  assert.equal(claude.length, 1);
  assert.ok(claude[0]?.join(" ").includes("--model haiku"));
  afterDeps({ usage: roomAtKeep5 });
  const atDefault = ran(["tick"]);
  assert.equal(atDefault.out["status"], "held");
  assert.equal(atDefault.out["keep"], 10);
});

test("tick without room starts nothing and reports held with the reason and until", () => {
  afterDeps({ usage: FULL });
  const before = Date.now();
  const got = ran(["tick"]);
  assert.deepEqual(Object.keys(got.out).toSorted(), [
    "closed",
    "dashboard",
    "fiveHour",
    "going",
    "keep",
    "reason",
    "returned",
    "runs",
    "same",
    "sevenDay",
    "status",
    "superseded",
    "until",
  ]);
  assert.equal(got.out["status"], "held");
  assert.equal(got.out["reason"], "usage");
  assert.equal(got.out["keep"], 10);
  assert.equal((got.out["fiveHour"] as Json)["usedPercent"], 95);
  assert.equal((got.out["sevenDay"] as Json)["usedPercent"], 0);
  const until = String(got.out["until"]);
  assert.match(until, LOCAL_ISO);
  ranBetween(Date.parse(until), before, Date.now(), (3600 + 60) * 1000);
  assert.deepEqual(got.out["closed"], [{ kind: "deps", issue: null, url: null, terminal: "t2" }]);
  assert.deepEqual(got.out["going"], []);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  const kept = JSON.parse(driveLabelsNow()[HELD] ?? "null") as Json;
  assert.deepEqual(labelCalls(got.calls), [["t1", `${HELD}=${JSON.stringify(kept)}`]]);
  assert.deepEqual(
    [kept["reason"], kept["keep"], kept["until"], kept["fiveHour"], kept["sevenDay"]],
    ["usage", 10, until, got.out["fiveHour"], got.out["sevenDay"]],
  );
  assert.ok(Math.abs(Date.parse(String(kept["readAt"])) - Date.now()) < 60_000);
});

test("tick on a plan with no 5-hour limit goes by the 7-day window alone", () => {
  const noFiveHour: Usage = { ...ROOM, used: null, weekResetsIn: 86_400 };
  afterDeps({ usage: { ...noFiveHour, weekUsed: 84 } });
  const withRoom = ran(["tick"]);
  assert.equal(withRoom.out["status"], "going");
  assert.equal(hcCalls(withRoom.calls, "run").length, 2);
  afterDeps({ usage: { ...noFiveHour, weekUsed: 85 } });
  const over = ran(["tick"]);
  assert.deepEqual([over.out["status"], over.out["reason"]], ["held", "usage"]);
  assert.equal(over.out["fiveHour"], null);
  assert.equal((over.out["sevenDay"] as Json)["usedPercent"], 85);
  assert.deepEqual(hcCalls(over.calls, "run"), []);
});

test("tick holds the ex-deps start too when there is no room", () => {
  setup({ terminals: [drive()], issues: [plain(5), plain(6)], usage: FULL });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "held");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.ok(
    labelCalls(got.calls).every(
      (call) => !call.some((l) => l.startsWith("annetaan.ex-drive.stale")),
    ),
  );
  assert.equal(driveLabelsNow()["annetaan.ex-drive.stale"], undefined);
  assert.deepEqual(lockNotes(), []);
});

test("tick with unreadable usage reports held unread", () => {
  afterDeps({ usage: null });
  const before = Date.now();
  const got = ran(["tick"]);
  const after = Date.now();
  assert.equal(got.out["status"], "held");
  assert.equal(got.out["reason"], "unread");
  assert.equal(got.out["fiveHour"], undefined);
  assert.equal(got.out["sevenDay"], undefined);
  const until = Date.parse(String(got.out["until"]));
  assert.ok(
    until >= before + 600_000 - 1000 && until <= after + 600_000 + 1000,
    String(got.out["until"]),
  );
  assert.deepEqual(hcCalls(got.calls, "run"), []);
});

test("tick with room removes the held label", () => {
  afterDeps({
    terminals: [
      drive({ [HELD]: heldLabel(Date.now() - 60_000, Date.now() - 60_000) }),
      child("t2", "deps", null, true, "done"),
    ],
  });
  const got = ran(["tick"]);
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

test("tick reports a held line younger than 10 minutes as kept, and reads the usage again once it is 10 minutes old", () => {
  const until = Date.now() + 3_600_000;
  const label = heldLabel(until, Date.now() - 60_000);
  afterDeps({
    terminals: [drive({ [HELD]: label }), child("t2", "deps", null, true, "done")],
    usage: FULL,
  });
  const kept = ran(["tick"]);
  assert.deepEqual(claudeCalls(kept.calls), []);
  assert.deepEqual(hcCalls(kept.calls, "run"), []);
  const line = JSON.parse(label) as Json;
  assert.deepEqual(
    [kept.out["status"], kept.out["reason"], kept.out["keep"], kept.out["until"]],
    ["held", "usage", 10, line["until"]],
  );
  assert.deepEqual(
    [kept.out["fiveHour"], kept.out["sevenDay"]],
    [line["fiveHour"], line["sevenDay"]],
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
  const read = ran(["tick"]);
  assert.equal(claudeCalls(read.calls).length, 1);
  assert.equal(read.out["status"], "held");
  const readAt = Date.parse(
    String((JSON.parse(driveLabelsNow()[HELD] ?? "null") as Json)["readAt"]),
  );
  assert.ok(Math.abs(readAt - Date.now()) < 60_000, `readAt ${readAt}`);
});

test("start --keep on a live held drive removes the held label", () => {
  setup({
    tabs: { main: ["t0"], "ex-drive": ["t1"] },
    terminals: [drive({ [HELD]: heldLabel(Date.now() + 3_600_000, Date.now()) })],
  });
  ran(["start", "--keep", "20"], "t0");
  assert.equal(driveLabelsNow()[HELD], undefined);
  assert.equal(driveLabelsNow()["annetaan.ex-drive.keep"], "20");
});

const nothingToStart = (more: Readonly<Record<string, string>> = {}): void => {
  setup({
    terminals: [drive(more), child("t2", "deps", null, true, "done")],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
    issues: judged([plain(9, { labels: ["ask"] })]),
  });
};

test("idle tick removes a held label with a future time", () => {
  nothingToStart({ [HELD]: heldLabel(Date.now() + 3_600_000, Date.now()) });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(labelCalls(got.calls), [["t1", `${HELD}=`]]);
  assert.equal(driveLabelsNow()[HELD], undefined);
  waitingWith(["timeout", "message"]);
  const waited = ran(["wait"]);
  assert.deepEqual(waited.out, { status: "woke" });
  assert.deepEqual(waitsOf(waited.ids), [
    ["t1", "t1", "120"],
    ["t1", "t1", "120"],
  ]);
});

test("held tick still closes finished runs and lists going ones", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "done", Date.parse("2026-12-02T00:00:10Z")),
      child("t4", "run", 6, true, "working"),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"], "#5": ["t3"], "#6": ["t4"] },
    issues: judged([
      plain(5, { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" }),
      plain(6, { labels: ["driving"], assignees: [ME] }),
      plain(7),
    ]),
    usage: FULL,
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "held");
  assert.deepEqual(got.out["closed"], [
    { kind: "deps", issue: null, url: null, terminal: "t2" },
    { kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5", terminal: "t3" },
  ]);
  assert.deepEqual(got.out["going"], [
    {
      kind: "workflow",
      issue: 6,
      url: "https://github.com/o/r/issues/6",
      terminal: "t4",
      status: "working",
    },
  ]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [
    ["kill", "--json", "t2"],
    ["kill", "--json", "t3"],
  ]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
});

test("tick with nothing to start checks no usage and goes idle with the digest", () => {
  nothingToStart();
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(Object.keys(got.out), [
    "status",
    "runs",
    "started",
    "closed",
    "returned",
    "superseded",
    "dashboard",
    "digest",
    "same",
  ]);
  assert.deepEqual(claudeCalls(got.calls), []);
  assert.deepEqual(labelCalls(got.calls), []);
});

test("start --keep labels the new drive and prints keep", () => {
  setup({ tabs: { main: ["t0"] } });
  const got = ran(["start", "--keep", "5"], "t0");
  assert.equal(got.out["keep"], 5);
  assert.deepEqual(hcCalls(got.calls, "label"), [
    ["label", "--json", "t9", ...driveLabels(work, 2, 5)],
  ]);
  assert.ok(driveLabels(work, 2, 5).includes("annetaan.ex-drive.keep=5"));
  setup({ tabs: { main: ["t0"] } });
  const both = ran(["start", "--keep", "0", "--runs", "3"], "t0");
  assert.deepEqual([both.out["runs"], both.out["keep"]], [3, 0]);
  setup({ tabs: { main: ["t0"] } });
  assert.equal(ran(["start"], "t0").out["keep"], 10);
});

test("start --keep on a running drive relabels its keep", () => {
  setup({
    tabs: { main: ["t0"], "ex-drive": ["t1"] },
    terminals: [drive()],
    issues: judged([plain(5), plain(6)]),
    usage: FULL,
  });
  const got = ran(["start", "--keep", "20"], "t0");
  assert.deepEqual(got.out, {
    status: "running",
    terminal: "t1",
    space: "proj",
    runs: 2,
    keep: 20,
    mac: AWAKE,
  });
  assert.deepEqual(labelCalls(got.calls), [["t1", "annetaan.ex-drive.keep=20", `${HELD}=`]]);
  assert.deepEqual(ran(["start"], "t0").out["keep"], 20);
  const tick = ran(["tick"]);
  assert.deepEqual([tick.out["status"], tick.out["keep"]], ["held", 20]);
});

test("start rejects a keep outside 0 to 100 and a repeated flag", () => {
  setup({ tabs: { main: ["t0"] } });
  for (const args of [
    ["--keep", "101"],
    ["--keep", "-1"],
    ["--keep", "x"],
    ["--keep"],
    ["--keep", "5", "--keep", "6"],
    ["--runs", "2", "--runs", "3"],
    ["--runs", "2", "--keep"],
    ["--hold", "5"],
  ]) {
    const result = spawnSync(script, ["start", ...args], {
      cwd: work,
      env: { ...env, HC_TERMINAL_ID: "t0" },
      encoding: "utf8",
    });
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /--runs <n>.*--keep <n>/u, args.join(" "));
  }
});

test("wait with a held time a few seconds ahead and no runs prints the round at that time", () => {
  const held = Date.now() + 3_000;
  setup({ terminals: [drive({ [HELD]: heldLabel(held, Date.now()) })] });
  ran(["tick"]);
  saveFake({
    ...fakeState(),
    terminals: [drive({ [HELD]: heldLabel(held, Date.now()), [SHOWN]: shownNow() ?? "" })],
  });
  const got = ran(["wait"]);
  assert.deepEqual([got.out["status"], got.out["same"]], ["idle", true]);
  assert.ok(Date.now() >= held, "wait returned before the held time");
});

test("wait with a held time already past runs the round at once", () => {
  setup({
    terminals: [
      drive({ [HELD]: heldLabel(Date.now() - 60_000, Date.now() - 120_000) }),
      child("t3", "run", 6, true, "working"),
    ],
    tabs: { "ex-drive": ["t1"], "#6": ["t3"] },
    issues: judged([plain(6, { labels: ["driving"], assignees: [ME] })]),
    waits: { t1: "timeout" },
  });
  const got = ran(["wait"]);
  assert.equal(got.out["status"], "going");
  assert.deepEqual(hcCalls(got.calls, "wait"), []);
});

test("wait stays silent at the retry time of an unread hold whose report is unchanged", () => {
  afterDeps({ usage: null });
  const first = ran(["tick"]);
  assert.deepEqual([first.out["status"], first.out["reason"]], ["held", "unread"]);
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
    waits: { t1: ["timeout", "message"] },
  });
  const got = ran(["wait"]);
  assert.deepEqual(got.out, { status: "woke" });
  assert.equal(claudeCalls(got.calls).length >= 1, true);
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

test("tick claims before opening a tab, ends the claim with driving, and opens no tab when another login wins the claim", () => {
  afterDeps({ rivals: { 5: "rival" } });
  const got = ran(["tick"]);
  assert.deepEqual(hcCalls(got.calls, "run"), [
    runArgs({ kind: "workflow", issue: 6, url: "https://github.com/o/r/issues/6" }),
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
  assert.deepEqual(
    (got.out["started"] as readonly Json[]).map((s) => s["issue"]),
    [6],
  );
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["rival"], []]);
  assert.match(heartbeatOf(ME)?.body ?? "", /^Issues: #6$/mu);
});

const STALE_AGO = 20 * 60_000;

test("tick takes over an issue of a stale heartbeat by removing the dead assignee", () => {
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
  const got = ran(["tick"]);
  const lines = ghLines(got.calls);
  assert.ok(lines.indexOf("issue edit 5 --remove-assignee dead") !== -1);
  assert.ok(
    lines.indexOf("issue edit 5 --remove-assignee dead") <
      lines.indexOf("issue edit 5 --add-assignee me"),
  );
  assert.deepEqual(hcCalls(got.calls, "run"), [
    runArgs({ kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5" }),
  ]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
  assert.deepEqual(writesTo(got.calls, 6), []);
});

test("tick never takes over an issue labelled driving, assigned to the own login that the own heartbeat does not list", () => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, []), STALE_AGO)],
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual(
    ((got.out["digest"] as Json)["waits"] as readonly Json[]).filter((w) => w["why"] === "taken"),
    [{ why: "taken", url: "https://github.com/o/r/issues/5", prs: [] }],
  );
  assert.match(heartbeatOf(ME)?.body ?? "", /^Issues: none$/mu);
});

test("tick keeps an own orphan in the heartbeat across a held tick", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO)],
    usage: FULL,
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "held");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  const body = heartbeatOf(ME)?.body ?? "";
  assert.match(body, /^Issues: #5$/mu);
  assert.match(body, /^Runs: 0 going, held until /mu);
  assert.ok(
    ghLines(got.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/comments/1 ")),
  );
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO)],
  });
  const going = ran(["tick"]);
  assert.deepEqual(hcCalls(going.calls, "run"), [
    runArgs({ kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5" }),
  ]);
});

const RUN_JSON = (issue: number): string =>
  JSON.stringify({
    start: "abc",
    entry: "issue",
    base: "main",
    head: null,
    level: "standard",
    source: "default",
    issue,
    parent: null,
    pr: null,
    from: null,
    tmp: null,
    express: true,
    decisions: "issue",
    designSession: null,
    phases: [],
  });

test("tick returns a stopped run with a comment, ask, and no assignee or driving, then removes its tab", () => {
  const workdir = join(work, ".claude/worktrees/run-x/work-reports/2026-12-17-0000-abc");
  mkdirSync(workdir, { recursive: true });
  writeFileSync(join(workdir, "run.json"), RUN_JSON(5));
  writeFileSync(
    join(workdir, "design.md"),
    "# Design\n\n## Open questions\n\n### 1. Which store?\n\nOnly you know: the budget.\n\n- [ ] Redis (recommended)\n\n## Acceptance criteria\n\n- ok\n",
  );
  try {
    setup({
      terminals: [
        drive(),
        child("t2", "deps", null, true, "done"),
        {
          ...child("t3", "run", 5, true, "blocked"),
          screen: "\u001b[1mDo you want to proceed?\u001b[0m\n",
        },
      ],
      tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"], "#5": ["t3"] },
      issues: judged([
        plain(5, {
          assignees: [ME],
          labels: ["driving"],
          prs: [{ url: "https://github.com/o/r/pull/50", isDraft: true, state: "OPEN" }],
        }),
        dashboardIssue(50),
      ]),
    });
    const got = ran(["tick"]);
    assert.deepEqual(got.out["returned"], [
      {
        kind: "workflow",
        issue: 5,
        url: "https://github.com/o/r/issues/5",
        terminal: "t3",
        outcome: "asks",
      },
    ]);
    const posted = fakeState().notes.filter((n) => n.issue === 5);
    assert.equal(posted.length, 1);
    const body = posted[0]?.body ?? "";
    assert.ok(body.startsWith("**[ex-drive]** Returned: the workflow run stopped."));
    assert.match(body, /^- https:\/\/github\.com\/o\/r\/pull\/50 \(draft\)$/mu);
    assert.match(body, /### Open questions\n\n### 1\. Which store\?/u);
    assert.match(body, /^Do you want to proceed\?$/mu);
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
    assert.deepEqual(hcCalls(got.calls, "read"), [["read", "--json", "t3"]]);
    assert.deepEqual(hcCalls(got.calls, "kill"), [
      ["kill", "--json", "t2"],
      ["kill", "--json", "t3"],
    ]);
    const readAt = got.calls.findIndex((call) => call[0] === "hc" && call[1] === "read");
    const killAt = got.calls.findIndex((call) => call.join(" ") === "hc kill --json t3");
    assert.ok(readAt < killAt, "the screen is read before the kill");
    assert.ok(hcCalls(got.calls, "rm").some((call) => call[2] === "t3"));
    assert.match(ownComment(), /^Issues: none$/mu);
    assert.doesNotMatch(ownComment(), /^Giving back: /mu);
  } finally {
    rmSync(join(work, ".claude/worktrees"), { recursive: true, force: true });
  }
});

test("tick reports a stopped run as superseded and writes nothing when another login won its issue first", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "blocked"),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: ["rival", ME], labels: ["driving"] })]),
    timeline: {
      5: [
        { id: 1, created_at: "2026-12-01T00:00:00Z", login: "rival" },
        { id: 2, created_at: "2026-12-01T00:00:01Z", login: ME },
      ],
    },
  });
  const got = ran(["tick"]);
  assert.deepEqual(got.out["returned"], []);
  assert.deepEqual(got.out["superseded"], [
    { kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5", terminal: "t3" },
  ]);
  assert.deepEqual(writesTo(got.calls, 5), ["issue edit 5 --remove-assignee me"]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["rival"], ["driving"]]);
  assert.deepEqual(
    fakeState().notes.filter((n) => n.issue === 5),
    [],
  );
  assert.ok(hcCalls(got.calls, "rm").some((call) => call[2] === "t3"));
});

test("tick shows an issue whose claim was cut short after its assignment, with its pull requests", () => {
  const url = "https://github.com/o/r/pull/9";
  for (const labels of [[], ["project"]]) {
    setup({
      terminals: [drive()],
      issues: judged([plain(5, { labels, prs: [{ url, isDraft: true, state: "OPEN" }] })]),
      project: projectOf("none"),
      failsOnce: "issue edit 5 --add-label driving",
    });
    assert.throws(() => ran(["tick"]), /HTTP 502/u);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], labels]);
    const got = ran(["tick"]);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    const { waits } = got.out["digest"] as { readonly waits: readonly Json[] };
    assert.deepEqual(
      waits.filter((w) => w["why"] === "taken"),
      [{ why: "taken", url: issueUrl(5), prs: [{ url, draft: true, state: "OPEN" }] }],
    );
  }
});

test("tick keeps an interrupted return listed and starts it once ask is gone", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving", "ask"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO)],
  });
  const waiting = ran(["tick"]);
  assert.deepEqual(hcCalls(waiting.calls, "run"), []);
  assert.deepEqual(writesTo(waiting.calls, 5), []);
  assert.match(ownComment(), /^Issues: #5$/mu);
  const answered = fakeState();
  saveFake({
    ...answered,
    issues: answered.issues.map((i) => (i.number === 5 ? { ...i, labels: ["driving"] } : i)),
  });
  assert.deepEqual(startedIssues(ran(["tick"]).out), [5]);
  assert.match(ownComment(), /^Issues: #5$/mu);
});

test("tick kills a superseded run and writes nothing to GitHub", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "working"),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: ["rival"], labels: ["driving"] })]),
  });
  const got = ran(["tick"]);
  assert.deepEqual(got.out["superseded"], [
    { kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5", terminal: "t3" },
  ]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [
    ["kill", "--json", "t2"],
    ["kill", "--json", "t3"],
  ]);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.ok(!ghLines(got.calls).includes("api repos/o/r/issues/5"));
  assert.deepEqual(hcCalls(got.calls, "run"), []);
});

test("tick writes the dashboard body with project waits while no slot is free", () => {
  setup({
    terminals: [
      drive(),
      child("t3", "run", 5, true, "working"),
      child("t4", "run", 6, true, "working"),
    ],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"], "#6": ["t4"] },
    issues: judged([
      plain(5, { assignees: [ME], labels: ["driving"] }),
      plain(6, { assignees: [ME], labels: ["driving"] }),
      plain(7, {
        labels: ["project"],
        body: "From: `main`\n\n## Goal\n\nx\n\n## Order\n\n1. #8\n",
      }),
      plain(8, { parent: 7, labels: ["ready"] }),
      dashboardIssue(50),
    ]),
    project: projectOf("open"),
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  const body = issueNow(50)?.body ?? "";
  assert.match(body, /^- project: https:\/\/github\.com\/o\/r\/issues\/7 waits on you: held$/mu);
  assert.match(body, /^- #5 Issue 5 \(`me`\)$/mu);
  assert.deepEqual(lockNotes(), []);
  assert.match(heartbeatOf(ME)?.body ?? "", /^Runs: 2 going, 0 of 2 free$/mu);
});

test("tick edits the dashboard body only when it changed", () => {
  afterDeps({ issues: judged([plain(9, { labels: ["ask"] })]) });
  const first = ran(["tick"]);
  assert.ok(
    ghLines(first.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/100 ")),
  );
  const second = ran(["tick"]);
  assert.equal(second.out["status"], "idle");
  assert.ok(
    !ghLines(second.calls).some((line) => line.startsWith("api -X PATCH repos/o/r/issues/100 ")),
  );
  assert.deepEqual(lockNotes(), []);
});

test("tick goes on with the dashboard it just created while the issue list does not show it yet", () => {
  afterDeps({ unlisted: [100] });
  const first = ran(["tick"]);
  assert.equal(first.out["status"], "going");
  assert.deepEqual(first.out["dashboard"], { number: 100, url: issueUrl(100) });
  saveFake({ ...fakeState(), unlisted: [] });
  const second = ran(["tick"]);
  assert.deepEqual(second.out["dashboard"], { number: 100, url: issueUrl(100) });
  const created = ghLines([...first.calls, ...second.calls]).filter((line) =>
    line.startsWith("issue create"),
  );
  assert.equal(created.length, 1);
});

test("tick closes the dashboard it just created when another machine created a lower one meanwhile", () => {
  afterDeps({ unlisted: [100], rivalDashboard: dashboardIssue(99) });
  const got = ran(["tick"]);
  assert.deepEqual(got.out["dashboard"], { number: 99, url: issueUrl(99) });
  assert.equal(issueNow(99)?.state, "OPEN");
  assert.equal(issueNow(100)?.state, "CLOSED");
});

test("tick reopens a closed dashboard and closes a duplicate", () => {
  afterDeps({
    issues: judged([
      plain(9, { labels: ["ask"] }),
      dashboardIssue(52, { state: "CLOSED" }),
      dashboardIssue(51, { state: "CLOSED" }),
    ]),
  });
  const reopened = ran(["tick"]);
  assert.ok(ghLines(reopened.calls).includes("issue reopen 51"));
  assert.ok(!ghLines(reopened.calls).some((line) => line.startsWith("issue create")));
  assert.deepEqual(reopened.out["dashboard"], {
    number: 51,
    url: "https://github.com/o/r/issues/51",
  });
  afterDeps({
    issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(61), dashboardIssue(60)]),
  });
  const closed = ran(["tick"]);
  assert.ok(
    ghLines(closed.calls).includes(
      "issue close 61 --reason not planned --comment **[ex-drive]** Closed as a duplicate of #60.",
    ),
  );
  assert.equal(issueNow(61)?.state, "CLOSED");
  assert.equal(issueNow(60)?.state, "OPEN");
  assert.deepEqual(closed.out["dashboard"], {
    number: 60,
    url: "https://github.com/o/r/issues/60",
  });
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
          "annetaan.ex-drive.clone": "/elsewhere",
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

const ownNote = (issues: readonly number[], more: Partial<HeartbeatInput> = {}): Note =>
  note(1, 50, ME, heartbeatBody(ME, issues, more), 60_000);

const issueUrl = (n: number): string => `https://github.com/o/r/issues/${n}`;

const startedIssues = (out: Json): readonly unknown[] =>
  (out["started"] as readonly Json[]).map((s) => s["issue"]);

const ownComment = (): string => heartbeatOf(ME)?.body ?? "";

const READ_SIXTY = /^Weekly: used 60%, resets \S+Z, keep 10, spare \d+\.\d{2}%\/h \(read \S+Z\)$/mu;

test("tick waits for another member's reading, writes its own and reports waiting without a digest", () => {
  withMembers([member("rival")]);
  const got = ran(["tick"]);
  assert.deepEqual(got.out, {
    status: "waiting",
    runs: 2,
    left: [5, 6].map((n) => ({ issue: n, url: issueUrl(n), why: "reading", of: ["rival"] })),
    closed: [{ kind: "deps", issue: null, url: null, terminal: "t2" }],
    returned: [],
    superseded: [],
    dashboard: { number: 50, url: issueUrl(50) },
    same: false,
  });
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.equal(claudeCalls(got.calls).length, 1);
  assert.ok(!ghLines(got.calls).some((line) => line.includes("--label decision")));
  assert.match(ownComment(), READ_SIXTY);
  assert.match(ownComment(), /^Left to others: #5 \(since [^)]+\), #6 \(since [^)]+\)$/mu);
  assert.match(ownComment(), /^Runs: 0 going, 2 of 2 free$/mu);
  const first = /^Left to others: .*$/mu.exec(ownComment())?.[0];
  ran(["tick"]);
  assert.equal(/^Left to others: .*$/mu.exec(ownComment())?.[0], first);
});

test("tick waits for a member whose comment carries the older Weekly left line", () => {
  const older = heartbeatBody("rival", [], { weekly: usedNow(30) }).replace(
    /^Weekly: .*$/mu,
    `Weekly left: 70% (read ${new Date(Date.now() - 60_000).toISOString()})`,
  );
  withMembers([note(2, 50, "rival", older, 60_000)]);
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "waiting");
  assert.deepEqual(
    got.out["left"],
    [5, 6].map((n) => ({ issue: n, url: issueUrl(n), why: "reading", of: ["rival"] })),
  );
  assert.match(ownComment(), READ_SIXTY);
});

test("tick starts the issues dealt to it once every reading is fresh", () => {
  withMembers([member("rival", { weekly: usedNow(80) })], {
    issues: judged([plain(5), plain(6), plain(7), dashboardIssue(50)]),
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  assert.deepEqual(startedIssues(got.out), [5, 6]);
  assert.deepEqual(got.out["left"], [{ issue: 7, url: issueUrl(7), why: "order", to: "rival" }]);
  assert.match(ownComment(), /^Issues: #5, #6$/mu);
  assert.match(ownComment(), /^Left to others: #7 \(since [^)]+\)$/mu);
  assert.deepEqual(issueNow(7)?.assignees, []);
});

test("tick refreshes its reading while another machine runs ex-deps", () => {
  const depsElsewhere = (own: Partial<HeartbeatInput>, usage: Usage): void => {
    setup({
      terminals: [drive()],
      issues: [plain(5), dashboardIssue(50), depsDashboardIssue(60)],
      notes: [depsLock(3, 60, "rival", 60_000), ownNote([], own)],
      usage,
    });
  };
  depsElsewhere({ weekly: usedNow(20, 11 * 60_000) }, SIXTY_USED);
  const refreshed = ran(["tick"]);
  assert.equal(refreshed.out["status"], "idle");
  assert.equal(claudeCalls(refreshed.calls).length, 1);
  assert.match(ownComment(), READ_SIXTY);
  const again = ran(["tick"]);
  assert.deepEqual(claudeCalls(again.calls), []);
  assert.match(ownComment(), READ_SIXTY);
  depsElsewhere({}, FULL);
  const over = ran(["tick"]);
  assert.equal(over.out["status"], "idle");
  assert.deepEqual(labelCalls(over.calls), []);
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
  assert.match(ownComment(), /^Weekly: used 0%, /mu);
  const held = ran(["tick"]);
  assert.deepEqual(claudeCalls(held.calls), []);
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
});

test("tick takes the issue when the member with more to spare is full", () => {
  withMembers([member("rival", { free: 0, weekly: usedNow(30) })]);
  const got = ran(["tick"]);
  assert.deepEqual(startedIssues(got.out), [5, 6]);
  assert.deepEqual(got.out["left"], []);
});

test("an idle tick keeps the held time that is still ahead in the machine comment", () => {
  const heldAt = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/u, "+00:00");
  const idleWith = (heldUntil: string): string => {
    withMembers([ownNote([], { heldUntil, weekly: usedNow(95) })], {
      issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50)]),
    });
    const got = ran(["tick"]);
    assert.equal(got.out["status"], "idle");
    assert.deepEqual(claudeCalls(got.calls), []);
    assert.match(ownComment(), /^Weekly: used 95%, /mu);
    return ownComment();
  };
  const ahead = heldAt(Date.now() + 3_600_000);
  assert.ok(idleWith(ahead).split("\n").includes(`Runs: 0 going, held until ${ahead}`));
  assert.match(idleWith(heldAt(Date.now() - 60_000)), /^Runs: 0 going, 2 of 2 free$/mu);
});

test("tick takes an issue it left 15 minutes ago", () => {
  withMembers([
    ownNote([], {
      passed: new Map([
        [5, Date.now() - 14 * 60_000],
        [6, Date.now() - 15 * 60_000],
      ]),
    }),
    member("rival", { weekly: usedNow(30) }),
  ]);
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  assert.deepEqual(startedIssues(got.out), [6]);
  assert.deepEqual(got.out["left"], [{ issue: 5, url: issueUrl(5), why: "order", to: "rival" }]);
  assert.match(ownComment(), /^Left to others: #5 \(since [^)]+\)$/mu);
});

test("tick starts its orphan at once while another member has more to spare", () => {
  const issues = judged([
    plain(5),
    plain(6, { assignees: [ME], labels: ["driving"] }),
    dashboardIssue(50),
  ]);
  for (const weekly of [usedNow(30), null]) {
    withMembers([ownNote([6]), member("rival", { weekly })], { issues });
    const got = ran(["tick"]);
    assert.deepEqual(startedIssues(got.out), [6]);
    assert.deepEqual(
      (got.out["left"] as readonly Json[]).map((left) => [left["issue"], left["why"]]),
      [[5, weekly === null ? "reading" : "order"]],
    );
  }
});

test("tick leaves a silent machine's issue to the member with more to spare", () => {
  const silent = note(3, 50, "dead", heartbeatBody("dead", [5]), STALE_AGO);
  const issues = judged([
    plain(5, { assignees: ["dead"], labels: ["driving"] }),
    dashboardIssue(50),
  ]);
  withMembers([silent, member("rival", { weekly: usedNow(30) })], { issues });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "waiting");
  assert.deepEqual(got.out["left"], [{ issue: 5, url: issueUrl(5), why: "order", to: "rival" }]);
  assert.deepEqual(writesTo(got.calls, 5), []);
  withMembers([silent, member("rival", { weekly: usedNow(80) })], { issues });
  assert.deepEqual(startedIssues(ran(["tick"]).out), [5]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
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

test("tick drops a takeover when the silent machine came back after the announcement and writes nothing on the issue", () => {
  afterDeps({
    ...deadHolder(),
    replies: { "Taking over: #5 from dead": { login: "dead", wakes: true } },
  });
  const got = ran(["tick"]);
  assert.ok(ghLines(got.calls).some((line) => line.includes("\nTaking over: #5 from dead\n")));
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["dead"], ["driving"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
  assert.doesNotMatch(ownComment(), /^Taking over: /mu);
});

test("tick undoes a claim on an issue another drive returns as the claim lands, and opens no tab", () => {
  const claim = "issue edit 5 --add-assignee me";
  const free = { issues: judged([plain(5), dashboardIssue(50)]), notes: [] };
  for (const [from, labels] of [
    [deadHolder(), ["driving", "ask"]],
    [free, ["ask"]],
  ] as const) {
    afterDeps({ ...from, changesAfter: { [claim]: { issue: { labels: [...labels] } } } });
    const got = ran(["tick"]);
    assert.deepEqual(writesTo(got.calls, 5).slice(-2), [
      claim,
      "issue edit 5 --remove-assignee me",
    ]);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(got.out["started"], []);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], labels]);
    assert.match(ownComment(), /^Issues: none$/mu);
  }
});

test("tick leaves an issue a person takes by hand during the claim to that person, and opens no tab", () => {
  const claim = "issue edit 5 --add-assignee me";
  afterDeps({
    issues: judged([plain(5), dashboardIssue(50)]),
    changesAfter: { [claim]: { issue: { labels: ["doing"] } } },
  });
  const got = ran(["tick"]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(got.out["started"], []);
  assert.deepEqual(writesTo(got.calls, 5), [claim]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["doing"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
});

test("tick drops a takeover when a person takes the issue by hand after the tick read it, and leaves them the assignee", () => {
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
  const got = ran(["tick"]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(got.out["started"], []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual(issueNow(5)?.assignees, ["dead"]);
  assert.doesNotMatch(ownComment(), /^Taking over: /mu);
  assert.deepEqual(writesTo(ran(["tick"]).calls, 5), ["issue edit 5 --remove-label driving"]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["dead"], ["doing"]]);
});

test("tick assigns itself to no free issue a person labels doing by hand after the tick read it", () => {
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
  const got = ran(["tick"]);
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.deepEqual(writesTo(got.calls, 6), []);
  assert.deepEqual([issueNow(6)?.assignees, issueNow(6)?.labels], [[], ["doing"]]);
});

test("tick leaves a claim that finds itself unassigned as it is, and opens no tab", () => {
  const claim = "issue edit 5 --add-assignee me";
  for (const assignees of [[], ["rival"]]) {
    afterDeps({
      issues: judged([plain(5), dashboardIssue(50)]),
      changesAfter: { [claim]: { issue: { assignees } } },
    });
    const got = ran(["tick"]);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(writesTo(got.calls, 5), [claim]);
    assert.ok(!ghLines(got.calls).some((line) => line.includes("--remove-assignee")));
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [assignees, []]);
  }
});

test("tick closes the tab when a person takes the issue of a working run, and leaves them the assignee and doing", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
    issues: judged([
      plain(5, { assignees: [ME], labels: ["driving", "doing"] }),
      dashboardIssue(50),
    ]),
    notes: [note(1, 50, ME, heartbeatBody(ME, [5]), 60_000)],
  });
  const got = ran(["tick"]);
  assert.deepEqual(got.out["superseded"], [
    { kind: "workflow", issue: 5, url: issueUrl(5), terminal: "t3" },
  ]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t3"]]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.deepEqual(writesTo(got.calls, 5), ["issue edit 5 --remove-label driving"]);
  assert.match(ownComment(), /^Issues: none$/mu);
  const next = ran(["tick"]);
  assert.deepEqual(hcCalls(next.calls, "run"), []);
  assert.deepEqual(writesTo(next.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["doing"]]);
});

test("tick writes nothing on an issue a person takes as its give-back starts, and the next tick takes driving off", () => {
  for (const terminal of [
    child("t3", "run", 5, true, "blocked"),
    child("t3", "run", 5, false, null),
  ]) {
    setup({
      terminals: [drive(), terminal],
      tabs: { "ex-drive": ["t1"], ...(terminal.state === "live" ? { "#5": ["t3"] } : {}) },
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
    const got = ran(["tick"]);
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.deepEqual(got.out["returned"], []);
    assert.deepEqual(got.out["superseded"], [
      { kind: "workflow", issue: 5, url: issueUrl(5), terminal: "t3" },
    ]);
    assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
    assert.match(ownComment(), /^Issues: none$/mu);
    const next = ran(["tick"]);
    assert.deepEqual(hcCalls(next.calls, "run"), []);
    assert.deepEqual(writesTo(next.calls, 5), ["issue edit 5 --remove-label driving"]);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["doing"]]);
  }
});

test("tick claims a parent with driving, keeps its run once the split adds doing, and returns it with doing left", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(7, { labels: ["project"] }), dashboardIssue(50)]),
    project: projectOf("none"),
  });
  assert.deepEqual(startedIssues(ran(["tick"]).out), [7]);
  assert.deepEqual([issueNow(7)?.assignees, issueNow(7)?.labels], [[ME], ["project", "driving"]]);
  const split = fakeState();
  saveFake({
    ...split,
    issues: split.issues.map((i) =>
      i.number === 7 ? { ...i, labels: [...i.labels, "doing"] } : i,
    ),
  });
  const working = ran(["tick"]);
  assert.deepEqual(
    (working.out["going"] as readonly Json[]).map((g) => [g["kind"], g["issue"]]),
    [["pj-auto", 7]],
  );
  assert.deepEqual(writesTo(working.calls, 7), []);
  const blocked = fakeState();
  saveFake({
    ...blocked,
    terminals: blocked.terminals.map((t) =>
      t.address === "t1" ? t : { ...t, status: { state: "blocked" } },
    ),
  });
  const back = ran(["tick"]);
  assert.deepEqual(
    (back.out["returned"] as readonly Json[]).map((g) => [g["kind"], g["issue"]]),
    [["pj-auto", 7]],
  );
  assert.deepEqual(
    writesTo(back.calls, 7).filter((line) => line.startsWith("issue edit ")),
    ["issue edit 7 --add-label ask", "issue edit 7 --remove-assignee me --remove-label driving"],
  );
  assert.deepEqual(
    [issueNow(7)?.assignees, issueNow(7)?.labels],
    [[], ["project", "doing", "ask"]],
  );
});

test("tick closes a run on an issue another machine announced, keeps it in its comment and writes nothing on it", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [
      note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO),
      note(2, 50, "rival", taking(heartbeatBody("rival", []), 5, ME), 1_000),
    ],
  });
  const got = ran(["tick"]);
  assert.deepEqual(got.out["superseded"], [
    { kind: "workflow", issue: 5, url: issueUrl(5), terminal: "t3" },
  ]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t3"]]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
  assert.match(ownComment(), /^Issues: #5$/mu);
  const dropped = fakeState();
  saveFake({
    ...dropped,
    notes: dropped.notes.map((n) =>
      n.login === "rival" ? { ...n, body: heartbeatBody("rival", []) } : n,
    ),
  });
  const next = ran(["tick"]);
  assert.deepEqual(startedIssues(next.out), [5]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
});

test("tick starts no orphan another machine announced, silent or not", () => {
  for (const agoMs of [1_000, STALE_AGO]) {
    setup({
      terminals: [drive()],
      issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
      notes: [
        note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO),
        note(2, 50, "rival", taking(heartbeatBody("rival", []), 5, ME), agoMs),
      ],
    });
    const got = ran(["tick"]);
    assert.deepEqual(hcCalls(got.calls, "run"), []);
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.match(ownComment(), /^Issues: #5$/mu);
    assert.deepEqual(
      ((got.out["digest"] as Json)["waits"] as readonly Json[]).filter((w) => w["why"] === "taken"),
      [{ why: "taken", url: issueUrl(5), prs: [] }],
    );
  }
});

test("tick announces a takeover before it removes the dead assignee, and its last heartbeat drops the line", () => {
  afterDeps(deadHolder());
  const got = ran(["tick"]);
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

test("tick edits its machine comment before it reads the comments and then the assignees it decides from", () => {
  const issuesRead = (line: string): boolean => line.includes("refs(refPrefix");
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
  const known = ghLines(ran(["tick"]).calls);
  inOrder(orderOf(known, `${edit}1 `));
  assert.ok(!known.some((line) => line.includes("\nTaking over: ")));
  afterDeps({ issues });
  const first = ghLines(ran(["tick"]).calls);
  const post = "api repos/o/r/issues/50/comments -f body=**[ex-drive]** Machine: me";
  inOrder(orderOf(first, post));
  assert.equal(first.filter((line) => line.startsWith(post)).length, 1);
  assert.ok(first.some((line) => line.startsWith(`${edit}${heartbeatOf(ME)?.id} `)));
});

test("tick keeps an announced issue whose tab was closed and starts it only once the announcement is gone", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, false, null)],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [
      note(1, 50, ME, heartbeatBody(ME, [5]), STALE_AGO),
      note(2, 50, "paused", taking(heartbeatBody("paused", []), 5, ME), STALE_AGO),
    ],
  });
  const first = ran(["tick"]);
  assert.deepEqual(writesTo(first.calls, 5), []);
  assert.deepEqual(hcCalls(first.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.match(ownComment(), /^Issues: #5$/mu);
  const waiting = ran(["tick"]);
  assert.deepEqual(hcCalls(waiting.calls, "run"), []);
  assert.deepEqual(writesTo(waiting.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
  assert.match(ownComment(), /^Issues: #5$/mu);
  assert.deepEqual(
    ((waiting.out["digest"] as Json)["waits"] as readonly Json[]).filter(
      (w) => w["why"] === "taken",
    ),
    [{ why: "taken", url: issueUrl(5), prs: [] }],
  );
  const gone = fakeState();
  saveFake({ ...gone, notes: gone.notes.filter((n) => n.login !== "paused") });
  assert.deepEqual(startedIssues(ran(["tick"]).out), [5]);
});

test("tick writes nothing on an issue another machine announces as its give-back starts, and keeps it listed", () => {
  for (const terminal of [
    child("t3", "run", 5, true, "blocked"),
    child("t3", "run", 5, false, null),
  ]) {
    setup({
      terminals: [drive(), terminal],
      tabs: { "ex-drive": ["t1"], ...(terminal.state === "live" ? { "#5": ["t3"] } : {}) },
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
    const got = ran(["tick"]);
    assert.ok(ghLines(got.calls).some((line) => line.includes("\nGiving back: #5\n")));
    assert.deepEqual(writesTo(got.calls, 5), []);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
    assert.deepEqual(got.out["returned"], []);
    assert.deepEqual(got.out["superseded"], [
      { kind: "workflow", issue: 5, url: issueUrl(5), terminal: "t3" },
    ]);
    assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
    assert.match(ownComment(), /^Issues: #5$/mu);
    assert.doesNotMatch(ownComment(), /^Giving back: /mu);
    const dropped = fakeState();
    saveFake({
      ...dropped,
      replies: {},
      notes: dropped.notes.map((n) =>
        n.login === "rival" ? { ...n, body: heartbeatBody("rival", []) } : n,
      ),
    });
    assert.deepEqual(startedIssues(ran(["tick"]).out), [5]);
  }
});

test("tick takes over no issue a silent machine's comment gives back, until that line is gone", () => {
  const { issues, notes } = deadHolder();
  const silent = heartbeatBody("dead", [5]);
  afterDeps({
    issues,
    notes: notes.map((n) => (n.login === "dead" ? { ...n, body: givingBack(silent, 5) } : n)),
  });
  const got = ran(["tick"]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.ok(!ghLines(got.calls).some((line) => line.includes("\nTaking over: ")));
  const cleared = fakeState();
  saveFake({
    ...cleared,
    notes: cleared.notes.map((n) => (n.login === "dead" ? { ...n, body: silent } : n)),
  });
  assert.deepEqual(startedIssues(ran(["tick"]).out), [5]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
});

test("tick of a drive that stopped in the middle of a give-back clears its line and starts the issue again", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, givingBack(heartbeatBody(ME, [5]), 5), STALE_AGO)],
  });
  assert.deepEqual(startedIssues(ran(["tick"]).out), [5]);
  assert.match(ownComment(), /^Issues: #5$/mu);
  assert.doesNotMatch(ownComment(), /^Giving back: /mu);
});

test("tick drops a takeover when the silent machine gives the issue back after the announcement", () => {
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
  const got = ran(["tick"]);
  assert.ok(ghLines(got.calls).some((line) => line.includes("\nTaking over: #5 from dead\n")));
  assert.match(heartbeatOf("dead")?.body ?? "", /^Giving back: #5$/mu);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(writesTo(got.calls, 5), []);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["dead"], ["driving"]]);
  assert.match(ownComment(), /^Issues: none$/mu);
});

test("tick keeps the run of a takeover it won while a stopped third machine still announces the issue", () => {
  const { issues, notes } = deadHolder();
  afterDeps({
    issues,
    notes: [
      ...notes,
      note(3, 50, "paused", taking(heartbeatBody("paused", []), 5, "dead"), STALE_AGO),
    ],
  });
  assert.deepEqual(startedIssues(ran(["tick"]).out), [5]);
  const next = ran(["tick"]);
  assert.deepEqual(next.out["superseded"], []);
  assert.deepEqual(hcCalls(next.calls, "kill"), []);
  assert.match(ownComment(), /^Issues: #5$/mu);
});

test("tick shows an announced issue with its pull requests, labelled doing or not", () => {
  const url = "https://github.com/o/r/pull/9";
  for (const labels of [["doing"], []]) {
    setup({
      terminals: [drive()],
      issues: judged([
        plain(5, { labels, prs: [{ url, isDraft: false, state: "OPEN" }] }),
        dashboardIssue(50),
      ]),
      notes: [
        note(1, 50, ME, heartbeatBody(ME, []), 60_000),
        note(2, 50, "paused", taking(heartbeatBody("paused", []), 5, "dead"), STALE_AGO),
      ],
    });
    const { waits } = ran(["tick"]).out["digest"] as { readonly waits: readonly Json[] };
    assert.deepEqual(
      waits.filter((w) => w["why"] === "taken"),
      [{ why: "taken", url: issueUrl(5), prs: [{ url, draft: false, state: "OPEN" }] }],
    );
  }
});
