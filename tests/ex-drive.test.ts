import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addWorktree } from "../plugins/annetaan/scripts/worktrees.ts";
import { fingerprintOf, renderRecord } from "../plugins/annetaan/scripts/pure/deps-record.ts";
import {
  childRun,
  DEFAULT_RUNS,
  DRIVE_BASH_MAX_MS,
  driveLabels,
  POLL_SECONDS,
  serveArgv,
  WAIT_CEILING_SECONDS,
  type Start,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/herdr.ts";
import { attempted, triesOf, withStale } from "../plugins/annetaan/scripts/pure/deps-dashboard.ts";
import type { MacSleep } from "../plugins/annetaan/scripts/pmset.ts";
import {
  heartbeatAt,
  renderHeartbeat,
  type HeartbeatInput,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/dashboard.ts";
import type { LabelEvent } from "../plugins/annetaan/skills/ex-drive/scripts/pure/label-repair.ts";
import type { LetGo } from "../plugins/annetaan/skills/ex-drive/scripts/pure/let-go.ts";
import type { Weekly } from "../plugins/annetaan/skills/ex-drive/scripts/pure/deal.ts";
import { OVERTAKEN_LIMIT_MS } from "../plugins/annetaan/skills/ex-drive/scripts/pure/pick.ts";
import {
  STOP_MEANINGS,
  stopMessage,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/report.ts";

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
const letGoFile = join(tmp, "work/.git/annetaan-let-go.json");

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
  const queued = state.lsErrors;
  const error = Array.isArray(queued) ? (queued.shift() ?? null) : queued;
  if (error !== null) {
    process.stdout.write(JSON.stringify({ error }, null, 2) + "\\n");
    save();
    process.exit(1);
  }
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
if (state.hcText !== null) { process.stdout.write(state.hcText); process.exit(0); }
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
if (state.releaseApplied !== null && said === "issue edit 5 --remove-assignee me --remove-label driving") {
  if (state.releaseApplied !== "driving") byNo(5).assignees = [];
  if (state.releaseApplied !== "assignee") byNo(5).labels = byNo(5).labels.filter((l) => l !== "driving");
  state.releaseApplied = null;
  process.stderr.write("HTTP 502\\n");
  save();
  process.exit(1);
}
const hit = (call) => {
  const [start, ...held] = call.split("*");
  return held.length === 0 ? said === call : said.startsWith(start) && held.every((text) => said.includes(text));
};
const once = [state.failsOnce ?? []].flat();
if (once.some(hit) || [state.failsAlways ?? []].flat().some(hit)) {
  state.failsOnce = once.filter((call) => !hit(call));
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
  const missing = [];
  for (const m of query.matchAll(/i([0-9]+): issue/gu)) {
    const i = byNo(Number(m[1]));
    if (i === undefined) { missing.push({ type: "NOT_FOUND", path: ["repository", "i" + m[1]] }); repository["i" + m[1]] = null; continue; }
    repository["i" + m[1]] = { number: i.number, url: url(i.number), state: i.state, closedAt: i.closedAt,
      assignees: { nodes: i.assignees.map((login) => ({ login })) },
      labels: names(i.labels),
      closedByPullRequestsReferences: { nodes: i.prs } };
  }
  if (missing.length > 0) { out({ data: { repository }, errors: missing }); save(); process.exit(1); }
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
    for (const e of (args.at(-1).includes('"labeled"') ? state.labelEvents : state.timeline)[n] ?? []) out(e);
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
  out(state.openPrs.filter((pr) => pr.state === "OPEN" && pr.headRefName === args[args.indexOf("--head") + 1]));
} else if (args[0] === "pr" && args[1] === "close") {
  state.openPrs.find((pr) => pr.number === Number(args[2])).state = "CLOSED";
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
  TZ: "UTC",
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
git("remote", "add", "origin", join(realpathSync(tmp), "origin.git"));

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
  turn?: number;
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

const judged = (
  issues: readonly FakeIssue[],
  filesOf: Readonly<Record<number, readonly string[]>> = {},
): FakeIssue[] =>
  issues.map((i) => {
    const subIssues = i.labels.includes("project")
      ? issues
          .filter((s) => s.parent === i.number && s.state === "OPEN")
          .map((s) => ({ number: s.number, title: s.title, body: s.body }))
      : [];
    const fingerprint = fingerprintOf({ title: i.title, body: i.body, subIssues });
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

type OpenPr = {
  readonly number: number;
  readonly url: string;
  readonly headRefName: string;
  readonly headRefOid: string;
  readonly isCrossRepository: boolean;
  readonly state: "OPEN" | "CLOSED";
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
  readonly failsOnce?: string | readonly string[];
  readonly failsAlways?: string | readonly string[];
  readonly releaseApplied?: "assignee" | "driving" | "both";
  readonly hcText?: string;
  readonly lsErrors?: string | null | readonly (string | null)[];
  readonly timeline?: Readonly<Record<number, readonly AssignedEvent[]>>;
  readonly labelEvents?: Readonly<Record<number, readonly LabelEvent[]>>;
  readonly openPrs?: readonly OpenPr[];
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
      labelEvents: more.labelEvents ?? {},
      openPrs: more.openPrs ?? [],
      unlisted: more.unlisted ?? [],
      rivalDashboard: more.rivalDashboard ?? null,
      rivals: more.rivals ?? {},
      replies: more.replies ?? {},
      changesAfter: more.changesAfter ?? {},
      failsOnce: more.failsOnce ?? null,
      failsAlways: more.failsAlways ?? null,
      releaseApplied: more.releaseApplied ?? null,
      hcText: more.hcText ?? null,
      lsErrors: more.lsErrors ?? null,
    }),
  );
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

const ANSWERED = "annetaan.ex-drive.answered";

const changed = (address: string, change: (terminal: Terminal) => Terminal): void => {
  const state = fakeState();
  saveFake({
    ...state,
    terminals: state.terminals.map((t) => (t.address === address ? change(t) : t)),
  });
};

const serveAsked = (self: string | null = "t1"): ReturnType<typeof ran> => {
  changed(self ?? "", (t) => ({ ...t, turn: (t.turn ?? 0) + 1 }));
  return ran(["serve"], self);
};

const serveAnswered = (self: string | null = "t1"): ReturnType<typeof ran> => {
  changed(self ?? "", (t) => ({
    ...t,
    labels: { ...t.labels, [ANSWERED]: String(t.turn ?? "none") },
  }));
  return ran(["serve"], self);
};

const reportOf = (out: Json): string => {
  assert.equal(typeof out["report"], "string", JSON.stringify(out));
  return out["report"] as string;
};

const KINDS: Readonly<Record<string, string>> = {
  "ex-workflow": "workflow",
  "ex-pj-auto": "pj-auto",
  "ex-deps": "deps",
};

const ON_ISSUE = String.raw`(?: on https://github\.com/o/r/issues/(?<issue>[0-9]+))?`;

const EVENT_PATTERNS = {
  started: new RegExp(String.raw`^- Started /annetaan:(?<kind>\S+)${ON_ISSUE} as `, "gmu"),
  closed: new RegExp(
    String.raw`^- /annetaan:(?<kind>\S+)${ON_ISSUE} finished, and its tab is closed\.$`,
    "gmu",
  ),
  returned: new RegExp(
    String.raw`^- Handed back the run${ON_ISSUE} with the label ask: (?<kind>.+)\.$`,
    "gmu",
  ),
  superseded: new RegExp(String.raw`^- Closed the tab${ON_ISSUE} because`, "gmu"),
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
  openPrs: OpenPr[];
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

const goingRun = (issue: number): HeartbeatInput["going"][number] => ({
  kind: "workflow",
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
    runs: 2,
    free: 2,
    heldUntil: null,
    weekly: null,
    going: runs.map(goingRun),
    passed: new Map(),
    overtaken: new Map(),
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

const EXPRESS_OFF = stopMessage("express-off", "start", "");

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
    assert.match(EXPRESS_OFF, /express: true and decisions: issue or pr/u);
    assert.match(EXPRESS_OFF, /run \/annetaan:ex-drive again/u);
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

test("a round with express true and decisions pr goes on", () => {
  setup({ terminals: [drive()], issues: judged([plain(5), plain(6)]) });
  setExpress(true, "pr");
  try {
    const got = serveAsked();
    assert.equal(got.out["status"], "going");
    assert.notEqual(got.out["reason"], "express-off");
  } finally {
    setExpress(true);
  }
});

test("start opens the ex-drive tab with the restricted serve argv", () => {
  setup({ tabs: { main: ["t0"] } });
  const got = ran(["start"], "t0");
  assert.deepEqual(Object.keys(got.out), ["status", "report"]);
  assert.equal(got.out["status"], "started");
  const told = reportOf(got.out);
  assert.match(told, /^The drive runs in the tab ex-drive, terminal t9, with 3 runs at once\.$/mu);
  assert.match(told, /20% of the 5-hour usage window and 10% of the 7-day one stay unused/u);
  assert.match(told, /in the Claude app as "proj: ex-drive" within seconds/u);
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
    ["label", "--json", "t9", ...driveLabels(work, 3, 10)],
  ]);
  assert.ok(
    !childRun(work, SPACE, { kind: "workflow", issue: 5, url: "u" }, env.PATH).some((arg) =>
      arg.includes("BASH_MAX_TIMEOUT_MS"),
    ),
  );
});

test("start without runs labels the drive with 3 runs", () => {
  assert.equal(DEFAULT_RUNS, 3);
  setup({ tabs: { main: ["t0"] } });
  assert.ok(hcCalls(ran(["start"], "t0").calls, "label")[0]?.includes("annetaan.ex-drive.runs=3"));
});

test("start takes runs=<n> and keep=<n> in any order", () => {
  for (const words of [
    ["runs=4", "keep=20"],
    ["keep=20", "runs=4"],
  ]) {
    setup({ tabs: { main: ["t0"] } });
    const got = ran(["start", ...words], "t0");
    assert.deepEqual(hcCalls(got.calls, "label"), [
      ["label", "--json", "t9", ...driveLabels(work, 4, 20)],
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
      [/its Claude Code had ended/u, /^sudo pmset -c sleep 1$/mu],
    ],
    ["running", { sleep: 0, power: "ac" }, [drive()], [/keep the machine online/u]],
  ];
  for (const [status, mac, terminals, told] of cases) {
    setup({ tabs: { main: ["t0"], "ex-drive": ["t1"] }, terminals, mac });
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
  setup({ tabs: { main: ["t0"], "ex-drive": ["t1"] }, terminals: [drive()] });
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

test("a round starts ex-deps with no lock comment and picks nothing while ex-deps's lock is live, whoever holds it", () => {
  setup({ terminals: [drive()], issues: [plain(5), plain(6)] });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(eventsOf(got.out).started, ["deps"]);
  assert.match(
    reportOf(got.out),
    /^- Started \/annetaan:ex-deps as "proj: ex-deps" in the Claude app\.$/mu,
  );
  assert.match(reportOf(got.out), /^Dashboard: https:\/\/github\.com\/o\/r\/issues\/100$/mu);
  assert.deepEqual(hcCalls(got.calls, "run"), [runArgs({ kind: "deps", issue: null, url: null })]);
  assert.ok(hcCalls(got.calls, "run")[0]?.includes("--no-notify"));
  assert.deepEqual(labelCalls(got.calls), []);
  assert.deepEqual(lockNotes(), []);
  assert.ok(
    commentWrites(got.calls).every((line) => line.includes("Machine: ")),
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
  const lapsed = serveAsked();
  assert.deepEqual(startedIssues(lapsed.out), [5, 6]);
  assert.deepEqual(
    lockNotes().map((n) => n.id),
    [1],
  );
});

test("flow 1: a failed judgement is tried once more, and the drive then goes on picking the other issues and names the one ex-deps gave up", () => {
  const [other] = judged([plain(6)]);
  assert.ok(other !== undefined);
  setup({
    terminals: [drive()],
    issues: [plain(5), other, dashboardIssue(50), depsDashboardIssue(60)],
  });
  const deps = [runArgs({ kind: "deps", issue: null, url: null })];
  const fingerprint = fingerprintOf({ title: "Issue 5", body: "Body of 5.", subIssues: [] });
  const round = () => {
    const got = serveAsked();
    assert.deepEqual(labelCalls(got.calls), []);
    return { out: got.out, runs: hcCalls(got.calls, "run") };
  };
  const depsFails = (): void => {
    const s = fakeState();
    for (const i of s.issues.filter((found) => found.number === 60)) {
      i.body = withStale(i.body, attempted([{ number: 5, fingerprint }], triesOf(i.body)));
    }
    for (const t of s.terminals.filter((found) => found.labels["annetaan.ex-drive"] === "deps")) {
      t.status = { state: "done" };
    }
    saveFake(s);
  };
  assert.deepEqual(round().runs, deps);
  depsFails();
  const closing = round();
  assert.deepEqual(eventsOf(closing.out).closed, ["deps"]);
  assert.deepEqual(startedIssues(closing.out), [6]);
  assert.deepEqual(round().runs, deps);
  depsFails();
  assert.deepEqual(eventsOf(round().out).closed, ["deps"]);
  assert.deepEqual(round().runs, []);
  const merged = fakeState();
  for (const i of merged.issues.filter((found) => found.number === 6)) {
    i.state = "CLOSED";
    i.closedAt = "2026-12-01T00:00:00Z";
  }
  for (const t of merged.terminals.filter((found) => found.address !== "t1")) {
    t.state = "finished";
  }
  saveFake(merged);
  const idle = round();
  assert.equal(idle.out["status"], "idle");
  assert.deepEqual(idle.runs, []);
  assert.ok(
    reportOf(idle.out).includes(
      "- ex-deps tried 2 times to judge each of these and failed: https://github.com/o/r/issues/5\n",
    ),
    reportOf(idle.out),
  );
  const edited = fakeState();
  for (const i of edited.issues.filter((found) => found.number === 5)) {
    i.body = "Rewritten.";
  }
  saveFake(edited);
  assert.deepEqual(round().runs, deps);
});

test("a round that closes its ex-deps terminal under another run's live lock starts nothing until the lock is free", () => {
  for (const status of ["done", "blocked"] as const) {
    setup({
      terminals: [drive(), child("t2", "deps", null, true, status)],
      tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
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

test("a round edits the dashboard body with no lock comment while another run holds ex-deps's lock", () => {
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

test("a round after deps claims and starts runs that end with the drive, with the herdr.space label", () => {
  setup({
    terminals: [drive(), child("t2", "deps", null, true, "done")],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
    issues: judged([plain(5), plain(6), plain(7)]),
  });
  const got = serveAsked();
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
test("a round kills and removes a finished run", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "done", Date.parse("2026-12-02T00:00:10Z"))],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" }), plain(6)]),
  });
  const got = serveAsked();
  assert.deepEqual(eventsOf(got.out).closed, ["workflow 5"]);
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t3"]]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.deepEqual(eventsOf(got.out).started, ["workflow 6"]);
  assert.match(
    reportOf(got.out),
    /^- Started \/annetaan:ex-workflow on https:\/\/github\.com\/o\/r\/issues\/6 as "proj: #6" in the Claude app\.$/mu,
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

test("a round releases a run tab closed by hand with one edit that takes the login and driving off, and drops it from the heartbeat", () => {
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

test("a round reads a parent's next with express and starts ex-pj-auto on user held only when another step is named", () => {
  const issues = judged([
    plain(7, { labels: ["project"], body: "From: `main`\n\n## Goal\n\nx\n\n## Order\n\n1. #8\n" }),
    plain(8, { parent: 7, labels: ["ready"] }),
  ]);
  const terminals = [drive(), child("t2", "deps", null, true, "done")];
  setup({ terminals, issues, project: projectOf("open"), tabs: { "ex-drive": ["t1"] } });
  const held = serveAsked();
  assert.equal(held.out["status"], "idle");
  assert.deepEqual(hcCalls(held.calls, "run"), []);
  assert.match(
    reportOf(held.out),
    /^Waits on you:\n- The project https:\/\/github\.com\/o\/r\/issues\/7 waits on you for "held"\.\n {2}Its issues: https:\/\/github\.com\/o\/r\/issues\/8\nThe drive goes on/mu,
  );
  setup({ terminals, issues, project: projectOf("none"), tabs: { "ex-drive": ["t1"] } });
  const going = serveAsked();
  assert.deepEqual(hcCalls(going.calls, "run"), [
    runArgs({ kind: "pj-auto", issue: 7, url: "https://github.com/o/r/issues/7" }),
  ]);
  assert.equal(hcCalls(going.calls, "run")[0]?.at(-1), "/annetaan:ex-pj-auto 7");
});

test("a round with a malformed exclude-labels beside express: true stops settings and starts nothing", () => {
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  setExpress(true, "issue", "exclude-labels: idea\nmerge-resolver: bash resolve.sh\n");
  try {
    const got = serveAsked();
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "settings",
      message: stopMessage(
        "settings",
        "serve",
        ".claude/annetaan-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]",
      ),
    });
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  } finally {
    setExpress(true);
  }
});

test("a round starts an issue that shares only a file merge-resolver-files settles with a running one, and not one that shares another file too", () => {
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
    tabs: { "ex-drive": ["t1"] },
  });
  setExpress(true, "issue", "merge-resolver-files: [plugins/*/plugin.json]\n");
  try {
    const got = serveAsked();
    assert.deepEqual(hcCalls(got.calls, "run"), [
      runArgs({ kind: "workflow", issue: 6, url: "https://github.com/o/r/issues/6" }),
    ]);
  } finally {
    setExpress(true);
  }
});

test("a round with a malformed merge-resolver-files stops settings and starts nothing", () => {
  setup({ terminals: [drive()], issues: judged([plain(5)]) });
  setExpress(true, "issue", "merge-resolver-files: plugins/a/plugin.json\n");
  try {
    const got = serveAsked();
    assert.deepEqual(got.out, {
      status: "stop",
      reason: "settings",
      message: stopMessage(
        "settings",
        "serve",
        ".claude/annetaan-settings.md: merge-resolver-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]",
      ),
    });
    assert.deepEqual(hcCalls(got.calls, "run"), []);
  } finally {
    setExpress(true);
  }
});

test("an idle round prints the digest", () => {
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
  const got = serveAsked();
  assert.deepEqual(Object.keys(got.out), ["status", "report"]);
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(eventsOf(got.out), {
    started: [],
    closed: ["deps"],
    returned: [],
    superseded: [],
  });
  assert.equal(
    reportOf(got.out),
    [
      "Nothing works and nothing can start.",
      "- /annetaan:ex-deps finished, and its tab is closed.",
      "Merged in the last 24 hours:",
      '- https://github.com/o/r/pull/40 "Done"',
      "  It closes https://github.com/o/r/issues/4",
      '- https://github.com/o/r/pull/42 "Reported"',
      '  Read its decisions in its ## Run decisions section: "Keep Redis", "Three retries"',
      "Decisions opened in the last 24 hours. Read each and close it, or change the code:",
      '- https://github.com/o/r/issues/41 "A decision"',
      "Waits on you:",
      "- https://github.com/o/r/issues/9 holds back https://github.com/o/r/issues/6",
      "  Answer it and close it.",
      "- No drive runs https://github.com/o/r/issues/5 because it is labelled doing and unassigned, assigned to you, or announced by another machine.",
      "  Its pull request https://github.com/o/r/pull/50 is open, as a draft.",
      "  Finish or close the work, or take yourself and doing off the issue to give it to the drives. When a Machine: comment on the dashboard says Taking over: with its number, another machine is taking it over: leave it, or delete that comment when its machine is gone for good.",
      "The drive goes on looking every 2 minutes.",
      "Dashboard: https://github.com/o/r/issues/100",
    ].join("\n"),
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

test("serve outside the drive terminal stops not-drive", () => {
  setup({ terminals: [drive(), child("t3", "run", 5, true, "working")] });
  for (const self of [null, "t3"]) {
    const got = serveAnswered(self);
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

test("serve on news runs one round as the drive and prints a report that states what the last one stated as empty", () => {
  setup({
    terminals: [drive(), child("t3", "run", 6, true, "working")],
    tabs: { "ex-drive": ["t1"], "#6": ["t3"] },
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

test("serve runs silent rounds while the report stays the same, each with its heartbeat", () => {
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
  assert.deepEqual(claudeCalls(got.calls), []);
  assert.equal(shownNow(), shown);
});

test("serve on a message runs a full round and tells it, also when the report states what the last one stated", () => {
  idleDrive();
  serveAsked();
  const shown = shownNow();
  waitingWith("message");
  const got = serveAnswered();
  assert.equal(got.out["status"], "idle");
  assert.match(reportOf(got.out), /^Nothing works and nothing can start\.$/mu);
  assert.equal(hcCalls(got.calls, "wait").length, 1);
  assert.ok(ghLines(got.calls).some((line) => line.includes("refs(refPrefix")));
  assert.equal(commentPatches(got.calls), 2);
  assert.equal(shownNow(), shown);
});

test("serve in a new turn runs a round at once and tells it in full, and in the same turn looks first", () => {
  idleDrive();
  changed("t1", (t) => ({ ...t, turn: 1 }));
  const first = ran(["serve"]);
  assert.deepEqual(hcCalls(first.calls, "wait"), []);
  assert.match(reportOf(first.out), /^Nothing works and nothing can start\.$/mu);
  assert.equal(dashboardOf(first.out), issueUrl(100));
  assert.equal(driveLabelsNow()[ANSWERED], "1");
  waitingWith("news");
  const second = ran(["serve"]);
  assert.equal(hcCalls(second.calls, "wait").length, 1);
  assert.deepEqual(second.out, { status: "idle", report: "" });
});

test("serve without a turn from herdr-core runs its first round at once and then looks first", () => {
  idleDrive();
  assert.deepEqual(hcCalls(ran(["serve"]).calls, "wait"), []);
  assert.equal(driveLabelsNow()[ANSWERED], "none");
  waitingWith("news");
  assert.equal(hcCalls(ran(["serve"]).calls, "wait").length, 1);
});

test("serve after a stop tells a full report in the next turn", () => {
  idleDrive();
  serveAsked();
  setExpress(false);
  try {
    assert.equal(serveAsked().out["reason"], "express-off");
  } finally {
    setExpress(true);
  }
  const got = serveAsked();
  assert.equal(got.out["status"], "idle");
  assert.match(reportOf(got.out), /^Nothing works and nothing can start\.$/mu);
  assert.deepEqual(hcCalls(got.calls, "wait"), []);
});

test("serve prints a round with a closed entry after a timeout as that one line", () => {
  idleDrive();
  serveAsked();
  const state = fakeState();
  waitingWith("timeout", {
    terminals: [...state.terminals, child("t2", "deps", null, true, "done")],
  });
  const got = serveAnswered();
  assert.deepEqual(got.out, {
    status: "idle",
    report: "- /annetaan:ex-deps finished, and its tab is closed.",
  });
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "120"]]);
});

test("the first round of a drive terminal names the dashboard, the next round does not, and a serve with one closed run tells that line", () => {
  const working = [
    drive(),
    child("t3", "run", 6, true, "working"),
    child("t4", "run", 7, true, "working"),
  ];
  setup({
    terminals: working,
    tabs: { "ex-drive": ["t1"], "#6": ["t3"], "#7": ["t4"] },
    issues: judged([
      plain(6, { labels: ["driving"], assignees: [ME] }),
      plain(7, { labels: ["driving"], assignees: [ME] }),
    ]),
  });
  assert.equal(shownNow(), undefined);
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  assert.match(reportOf(first.out), /^Dashboard: https:\/\/github\.com\/o\/r\/issues\/100$/mu);
  const second = serveAsked();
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
    "- /annetaan:ex-workflow on https://github.com/o/r/issues/6 finished, and its tab is closed.",
  );
});

test("serve prints a round whose digest changed in full and keeps its key", () => {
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
  const again = serveAsked();
  assert.deepEqual(
    labelCalls(again.calls, true).filter((call) => call.some((l) => l.startsWith(`${SHOWN}=`))),
    [],
  );
  assert.equal(shownNow(), after);
});

test("serve reads its own terminal without an identity before each look", () => {
  idleDrive();
  waitingWith("message");
  const got = serveAnswered();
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

test("the Bash timeout of drive.sh serve in the serve section is above serve's ceiling", () => {
  const skill = readFileSync(join(plugin, "skills/ex-drive/SKILL.md"), "utf8");
  const found =
    /`timeout` set to (?<ms>[0-9]+):\n\n```bash\n\$DRIVE\/scripts\/drive\.sh serve\n```/u.exec(
      skill,
    );
  assert.ok(
    found?.groups !== undefined,
    "the serve section names no Bash timeout for drive.sh serve",
  );
  assert.equal(Number(found.groups["ms"]), DRIVE_BASH_MAX_MS);
  assert.ok(DRIVE_BASH_MAX_MS >= (WAIT_CEILING_SECONDS + POLL_SECONDS) * 1000);
});

test("the Stops part of drive.sh --help names each stop reason once and nothing else", () => {
  const result = spawnSync(script, ["--help"], { cwd: work, env, encoding: "utf8" });
  const help = `${result.stdout}${result.stderr}`;
  const stops = help
    .slice(help.indexOf("\nStops: ") + 1)
    .split("\n")
    .slice(1);
  const named = stops
    .filter((line) => line.trim() !== "" && !line.startsWith("drive: "))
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

const HELD = "annetaan.ex-drive.held";
const LOCAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/u;

const claudeCalls = (calls: readonly (readonly string[])[]) =>
  calls.filter((call) => call[0] === "claude");

const labelCalls = (calls: readonly (readonly string[])[], withShown = false) =>
  hcCalls(calls, "label")
    .map((call) => call.slice(2))
    .map(([address = "", ...labels]) => [
      address,
      ...labels.filter(
        (l) => !l.startsWith(`${ANSWERED}=`) && (withShown || !l.startsWith(`${SHOWN}=`)),
      ),
    ])
    .filter((call) => call.length > 1);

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

test("a round with room starts the planned runs after one room check with the drive's keep", () => {
  const roomAtKeep5: Usage = { used: 10, resetsIn: 3600, weekUsed: 86, weekResetsIn: 86_400 };
  afterDeps({
    terminals: [drive({}, 5), child("t2", "deps", null, true, "done")],
    usage: roomAtKeep5,
  });
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.equal(hcCalls(got.calls, "run").length, 2);
  const claude = claudeCalls(got.calls);
  assert.equal(claude.length, 1);
  assert.ok(claude[0]?.join(" ").includes("--model haiku"));
  afterDeps({ usage: roomAtKeep5 });
  const atDefault = serveAsked();
  assert.equal(atDefault.out["status"], "held");
  assert.match(reportOf(atDefault.out), /and 10% of the 7-day one unused\.$/mu);
});

const untilLine = (until: string): string =>
  `No run starts until ${until.slice(0, 10)} ${until.slice(11, 16)}.`;

test("a round without room starts nothing and reports held with the reason and until", () => {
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
      "- /annetaan:ex-deps finished, and its tab is closed.",
      "Dashboard: https://github.com/o/r/issues/100",
    ].join("\n"),
  );
  assert.ok(Math.abs(Date.parse(String(kept["readAt"])) - Date.now()) < 60_000);
});

test("a round on a plan with no 5-hour limit goes by the 7-day window alone", () => {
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

test("a round holds the ex-deps start too when there is no room", () => {
  setup({ terminals: [drive()], issues: [plain(5), plain(6)], usage: FULL });
  const got = serveAsked();
  assert.equal(got.out["status"], "held");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(lockNotes(), []);
});

test("a round with unreadable usage reports held unread", () => {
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

test("a round with room removes the held label", () => {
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

test("a round reports a held line younger than 10 minutes as kept, and reads the usage again once it is 10 minutes old", () => {
  const until = Date.now() + 3_600_000;
  const label = heldLabel(until, Date.now() - 60_000);
  afterDeps({
    terminals: [drive({ [HELD]: label }), child("t2", "deps", null, true, "done")],
    usage: FULL,
  });
  const kept = serveAsked();
  assert.deepEqual(claudeCalls(kept.calls), []);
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
  assert.equal(claudeCalls(read.calls).length, 1);
  assert.equal(read.out["status"], "held");
  const readAt = Date.parse(
    String((JSON.parse(driveLabelsNow()[HELD] ?? "null") as Json)["readAt"]),
  );
  assert.ok(Math.abs(readAt - Date.now()) < 60_000, `readAt ${readAt}`);
});

test("start keep=<n> on a live held drive removes the held label", () => {
  setup({
    tabs: { main: ["t0"], "ex-drive": ["t1"] },
    terminals: [drive({ [HELD]: heldLabel(Date.now() + 3_600_000, Date.now()) })],
  });
  ran(["start", "keep=20"], "t0");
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

test("an idle round removes a held label with a future time", () => {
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

test("a held round still closes finished runs and lists going ones", () => {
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
  const got = serveAsked();
  assert.equal(got.out["status"], "held");
  assert.deepEqual(eventsOf(got.out).closed, ["deps", "workflow 5"]);
  assert.match(reportOf(got.out), /^The runs going go on\.$/mu);
  assert.deepEqual(hcCalls(got.calls, "kill"), [
    ["kill", "--json", "t2"],
    ["kill", "--json", "t3"],
  ]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
});

test("a round with nothing to start checks no usage and goes idle with the digest", () => {
  nothingToStart();
  const got = serveAsked();
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(Object.keys(got.out), ["status", "report"]);
  assert.match(reportOf(got.out), /^Nothing waits on you\.$/mu);
  assert.deepEqual(claudeCalls(got.calls), []);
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
    ["label", "--json", "t9", ...driveLabels(work, 3, 5)],
  ]);
  assert.ok(driveLabels(work, 2, 5).includes("annetaan.ex-drive.keep=5"));
  setup({ tabs: { main: ["t0"] } });
  const both = ran(["start", "keep=0", "runs=3"], "t0");
  assert.deepEqual([runsOf(both.out), keptOf(both.out)], ["3", "0"]);
  setup({ tabs: { main: ["t0"] } });
  assert.equal(keptOf(ran(["start"], "t0").out), "10");
});

test("start keep=<n> on a running drive relabels its keep", () => {
  setup({
    tabs: { main: ["t0"], "ex-drive": ["t1"] },
    terminals: [drive()],
    issues: judged([plain(5), plain(6)]),
    usage: FULL,
  });
  const got = ran(["start", "keep=20"], "t0");
  assert.equal(got.out["status"], "running");
  assert.deepEqual([runsOf(got.out), keptOf(got.out)], ["2", "20"]);
  assert.match(reportOf(got.out), /in terminal t1 of the space "proj"/u);
  assert.deepEqual(labelCalls(got.calls), [["t1", "annetaan.ex-drive.keep=20", `${HELD}=`]]);
  assert.equal(keptOf(ran(["start"], "t0").out), "20");
  const round = serveAsked();
  assert.equal(round.out["status"], "held");
  assert.match(reportOf(round.out), /and 20% of the 7-day one unused\.$/mu);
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
    ["--runs", "3"],
    ["3"],
  ]) {
    const result = spawnSync(script, ["start", ...args], {
      cwd: work,
      env: { ...env, HC_TERMINAL_ID: "t0" },
      encoding: "utf8",
    });
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /^drive: .*runs=<n>.*keep=<n>/mu, args.join(" "));
  }
});

test("serve with a held time a few seconds ahead and no runs prints the round at that time", () => {
  const held = Date.now() + 3_000;
  setup({ terminals: [drive({ [HELD]: heldLabel(held, Date.now()) })] });
  serveAsked();
  saveFake({
    ...fakeState(),
    terminals: [drive({ [HELD]: heldLabel(held, Date.now()), [SHOWN]: shownNow() ?? "" })],
  });
  const got = serveAnswered();
  assert.deepEqual(got.out, { status: "idle", report: "" });
  assert.ok(Date.now() >= held, "wait returned before the held time");
});

test("serve with a held time already past runs the round at once", () => {
  setup({
    terminals: [
      drive({ [HELD]: heldLabel(Date.now() - 60_000, Date.now() - 120_000) }),
      child("t3", "run", 6, true, "working"),
    ],
    tabs: { "ex-drive": ["t1"], "#6": ["t3"] },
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

test("a round claims before opening a tab, ends the claim with driving, and opens no tab when another login wins the claim", () => {
  afterDeps({ rivals: { 5: "rival" } });
  const got = serveAsked();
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
  assert.deepEqual(startedIssues(got.out), [6]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [["rival"], []]);
  assert.match(heartbeatOf(ME)?.body ?? "", /^Issues: #6$/mu);
});

const STALE_AGO = 20 * 60_000;

test("a round takes over an issue of a stale heartbeat by removing the dead assignee", () => {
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
    runArgs({ kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5" }),
  ]);
  assert.deepEqual(issueNow(5)?.assignees, [ME]);
  assert.deepEqual(writesTo(got.calls, 6), []);
});

test("a round starts an issue labelled driving, assigned to the own login, that the own machine comment does not list", () => {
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

test("a round takes over an issue labelled driving that its silent machine's comment does not list", () => {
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

test("a round writes nothing on an orphan the fresh read no longer shows, and opens no tab", () => {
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

test("a round leaves an own orphan waiting in a held round and starts it in the next one with room", () => {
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

test("a round returns a stopped run with a comment, ask, and no assignee or driving, then removes its tab", () => {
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
    const got = serveAsked();
    assert.deepEqual(eventsOf(got.out).returned, ["the run asked a question 5"]);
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

test("a round reports a stopped run as superseded and writes nothing when another login won its issue first", () => {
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

test("a round shows an issue whose claim was cut short after its assignment, with its pull requests", () => {
  const url = "https://github.com/o/r/pull/9";
  for (const labels of [[], ["project"]]) {
    setup({
      terminals: [drive()],
      issues: judged([plain(5, { labels, prs: [{ url, isDraft: true, state: "OPEN" }] })]),
      project: projectOf("none"),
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

test("a round leaves an interrupted return alone and starts it once ask is gone", () => {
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

test("a round kills a superseded run and writes nothing to GitHub", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "working"),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"], "#5": ["t3"] },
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

test("a round writes the dashboard body with project waits while no slot is free", () => {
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
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  const body = issueNow(50)?.body ?? "";
  assert.match(body, /^- project: https:\/\/github\.com\/o\/r\/issues\/7 waits on you: held$/mu);
  assert.match(body, /^- #5 Issue 5 \(`me`\)$/mu);
  assert.deepEqual(lockNotes(), []);
  assert.match(heartbeatOf(ME)?.body ?? "", /^Runs: 2 going, 0 of 2 free$/mu);
});

test("a round edits the dashboard body only when it changed", () => {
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

test("a round goes on with the dashboard it just created while the issue list does not show it yet", () => {
  afterDeps({ unlisted: [100] });
  const first = serveAsked();
  assert.equal(first.out["status"], "going");
  assert.equal(dashboardOf(first.out), issueUrl(100));
  saveFake({ ...fakeState(), unlisted: [] });
  const second = serveAsked();
  assert.equal(dashboardOf(second.out), null);
  assert.ok(
    ghLines(second.calls).some((line) =>
      line.startsWith("api --paginate repos/o/r/issues/100/comments"),
    ),
  );
  const created = ghLines([...first.calls, ...second.calls]).filter((line) =>
    line.startsWith("issue create"),
  );
  assert.equal(created.length, 1);
});

test("a round closes the dashboard it just created when another machine created a lower one meanwhile", () => {
  afterDeps({ unlisted: [100], rivalDashboard: dashboardIssue(99) });
  const got = serveAsked();
  assert.equal(dashboardOf(got.out), issueUrl(99));
  assert.equal(issueNow(99)?.state, "OPEN");
  assert.equal(issueNow(100)?.state, "CLOSED");
});

test("a round reopens a closed dashboard and closes a duplicate", () => {
  afterDeps({
    issues: judged([
      plain(9, { labels: ["ask"] }),
      dashboardIssue(52, { state: "CLOSED" }),
      dashboardIssue(51, { state: "CLOSED" }),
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
      "issue close 61 --reason not planned --comment **[ex-drive]** Closed as a duplicate of #60.",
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

const ownNote = (runs: readonly number[], more: Partial<HeartbeatInput> = {}): Note =>
  note(1, 50, ME, heartbeatBody(ME, runs, more), 60_000);

const issueUrl = (n: number): string => `https://github.com/o/r/issues/${n}`;

const startedIssues = (out: Json): readonly (number | null)[] =>
  eventsOf(out).started.map((s) => {
    const issue = s.split(" ")[1];
    return issue === undefined ? null : Number(issue);
  });

const ownComment = (): string => heartbeatOf(ME)?.body ?? "";

const READ_SIXTY = /^Weekly: used 60%, resets \S+Z, keep 10, spare \d+\.\d{2}%\/h \(read \S+Z\)$/mu;

test("a round leaves every issue to the member with more to spare, writes its reading and reports waiting without a digest", () => {
  withMembers([member("rival", { weekly: usedNow(30) })]);
  const got = serveAsked();
  assert.deepEqual(got.out, {
    status: "waiting",
    report: [
      "This drive has room for a run but started nothing: every issue it could start is left to another member.",
      "- /annetaan:ex-deps finished, and its tab is closed.",
      `- Left ${issueUrl(5)} to the member "rival", who has more weekly usage to spare.`,
      `- Left ${issueUrl(6)} to the member "rival", who has more weekly usage to spare.`,
      `Dashboard: ${issueUrl(50)}`,
    ].join("\n"),
  });
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.equal(claudeCalls(got.calls).length, 1);
  assert.ok(!ghLines(got.calls).some((line) => line.includes("--label decision")));
  assert.match(ownComment(), READ_SIXTY);
  assert.match(ownComment(), /^Left to others: #5 \(since [^)]+\), #6 \(since [^)]+\)$/mu);
  assert.match(ownComment(), /^Runs: 0 going, 2 of 2 free$/mu);
  const first = /^Left to others: .*$/mu.exec(ownComment())?.[0];
  serveAsked();
  assert.equal(/^Left to others: .*$/mu.exec(ownComment())?.[0], first);
});

test("a round starts issues while another member has no reading", () => {
  const older = heartbeatBody("rival", [], { weekly: usedNow(30) }).replace(
    /^Weekly: .*$/mu,
    `Weekly left: 70% (read ${new Date(Date.now() - 60_000).toISOString()})`,
  );
  const unread = heartbeatBody("rival", []);
  assert.match(unread, /^Weekly: not read$/mu);
  for (const body of [unread, older]) {
    withMembers([note(2, 50, "rival", body, 60_000)]);
    const got = serveAsked();
    assert.equal(got.out["status"], "going");
    assert.deepEqual(startedIssues(got.out), [5, 6]);
    assert.ok(!reportOf(got.out).includes("- Left "));
    assert.match(ownComment(), READ_SIXTY);
  }
});

test("a round starts the issues dealt to it and leaves the rest to the other member", () => {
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

test("a round refreshes its reading while another machine runs ex-deps", () => {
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
  assert.equal(claudeCalls(refreshed.calls).length, 1);
  assert.match(ownComment(), READ_SIXTY);
  const again = serveAsked();
  assert.deepEqual(claudeCalls(again.calls), []);
  assert.match(ownComment(), READ_SIXTY);
  depsElsewhere({}, FULL);
  const over = serveAsked();
  assert.equal(over.out["status"], "idle");
  assert.deepEqual(labelCalls(over.calls), []);
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
  assert.match(ownComment(), /^Weekly: used 0%, /mu);
  const held = serveAsked();
  assert.deepEqual(claudeCalls(held.calls), []);
  assert.match(ownComment(), /^Runs: 0 going, held until /mu);
});

test("a round takes the issue when the member with more to spare is full", () => {
  withMembers([member("rival", { free: 0, weekly: usedNow(30) })]);
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [5, 6]);
  assert.deepEqual(leftOf(got.out), []);
});

test("an idle round keeps the held time that is still ahead in the machine comment", () => {
  const heldAt = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/u, "+00:00");
  const idleWith = (heldUntil: string): string => {
    withMembers([ownNote([], { heldUntil, weekly: usedNow(95) })], {
      issues: judged([plain(9, { labels: ["ask"] }), dashboardIssue(50)]),
    });
    const got = serveAsked();
    assert.equal(got.out["status"], "idle");
    assert.deepEqual(claudeCalls(got.calls), []);
    assert.match(ownComment(), /^Weekly: used 95%, /mu);
    return ownComment();
  };
  const ahead = heldAt(Date.now() + 3_600_000);
  assert.ok(idleWith(ahead).split("\n").includes(`Runs: 0 going, held until ${ahead}`));
  assert.match(idleWith(heldAt(Date.now() - 60_000)), /^Runs: 0 going, 2 of 2 free$/mu);
});

test("a round takes an issue it left 15 minutes ago", () => {
  withMembers([
    ownNote([], {
      passed: new Map([
        [5, Date.now() - 14 * 60_000],
        [6, Date.now() - 15 * 60_000],
      ]),
    }),
    member("rival", { weekly: usedNow(30) }),
  ]);
  const got = serveAsked();
  assert.equal(got.out["status"], "going");
  assert.deepEqual(startedIssues(got.out), [6]);
  assert.deepEqual(leftOf(got.out), ['5 "rival"']);
  assert.match(ownComment(), /^Left to others: #5 \(since [^)]+\)$/mu);
});

const HUB_FILES = { 5: ["a", "b"], 6: ["a"], 7: ["b"] };

const hubIssues = (): FakeIssue[] =>
  judged([plain(5), plain(6), plain(7), dashboardIssue(50)], HUB_FILES);

const overtakenLine = (): string | undefined => /^Overtaken: .*$/mu.exec(ownComment())?.[0];

test("a round writes the issues it overtook into its machine comment and keeps the first time in the next round", () => {
  withMembers([], { issues: hubIssues() });
  const before = Date.now();
  assert.deepEqual(startedIssues(serveAsked().out), [6, 7]);
  const first = overtakenLine();
  const since = /^Overtaken: #5 \(since ([^)]+)\)$/u.exec(first ?? "")?.[1];
  ranBetween(Date.parse(since ?? ""), before, Date.now(), 0);
  serveAsked();
  assert.equal(overtakenLine(), first);
});

test("a round starts first an issue another machine's comment shows as overtaken 12 hours ago", () => {
  const rival = (agoMs: number): Note =>
    member("rival", { free: 0, overtaken: new Map([[5, Date.now() - agoMs]]) });
  withMembers([rival(OVERTAKEN_LIMIT_MS)], { issues: hubIssues() });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.equal(overtakenLine(), undefined);
  withMembers([rival(OVERTAKEN_LIMIT_MS - 60_000)], { issues: hubIssues() });
  assert.deepEqual(startedIssues(serveAsked().out), [6, 7]);
});

test("a round held for usage and a round while ex-deps runs keep the overtaken issues and add none", () => {
  const overtaken = new Map([[5, Date.now() - 3_600_000]]);
  const kept = `Overtaken: #5 (since ${new Date(overtaken.get(5) ?? 0).toISOString()})`;
  const issues = judged([plain(4), plain(5), plain(6), plain(7), dashboardIssue(50)], {
    ...HUB_FILES,
    4: ["a", "b"],
  });
  withMembers([ownNote([], { overtaken })], { issues, usage: FULL });
  assert.equal(serveAsked().out["status"], "held");
  assert.equal(overtakenLine(), kept);
  withMembers([ownNote([], { overtaken }), depsLock(3, 60, "rival", 60_000)], {
    issues: [...issues, depsDashboardIssue(60)],
  });
  assert.deepEqual(startedIssues(serveAsked().out), []);
  assert.equal(overtakenLine(), kept);
});

test("a round starts its orphan at once while another member has more to spare", () => {
  const issues = judged([
    plain(5),
    plain(6, { assignees: [ME], labels: ["driving"] }),
    dashboardIssue(50),
  ]);
  withMembers([ownNote([6]), member("rival", { weekly: usedNow(30) })], { issues });
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [6]);
  assert.deepEqual(leftOf(got.out), ['5 "rival"']);
});

test("a round leaves a silent machine's issue to the member with more to spare", () => {
  const silent = note(3, 50, "dead", heartbeatBody("dead", [5]), STALE_AGO);
  const issues = judged([
    plain(5, { assignees: ["dead"], labels: ["driving"] }),
    dashboardIssue(50),
  ]);
  withMembers([silent, member("rival", { weekly: usedNow(30) })], { issues });
  const got = serveAsked();
  assert.equal(got.out["status"], "waiting");
  assert.deepEqual(leftOf(got.out), ['5 "rival"']);
  assert.deepEqual(writesTo(got.calls, 5), []);
  withMembers([silent, member("rival", { weekly: usedNow(80) })], { issues });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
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

test("a round drops a takeover when the silent machine came back after the announcement and writes nothing on the issue", () => {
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

test("a round undoes a claim on an issue another drive returns as the claim lands, and opens no tab", () => {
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

test("a round leaves an issue a person takes by hand during the claim to that person, and opens no tab", () => {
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

test("a round drops a takeover when a person takes the issue by hand after the round read it, and leaves them the assignee", () => {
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

test("a round assigns itself to no free issue a person labels doing by hand after the round read it", () => {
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

test("a round leaves a claim that finds itself unassigned as it is, and opens no tab", () => {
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

test("a round closes the tab when a person takes the issue of a working run, and leaves them the assignee and doing", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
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

test("a round writes nothing on an issue a person takes as its give-back starts, and the next round takes driving off", () => {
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

test("a round claims a parent with driving, keeps its run once the split adds doing, and returns it with doing left", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(7, { labels: ["project"] }), dashboardIssue(50)]),
    project: projectOf("none"),
  });
  assert.deepEqual(startedIssues(serveAsked().out), [7]);
  assert.deepEqual([issueNow(7)?.assignees, issueNow(7)?.labels], [[ME], ["project", "driving"]]);
  const split = fakeState();
  saveFake({
    ...split,
    issues: split.issues.map((i) =>
      i.number === 7 ? { ...i, labels: [...i.labels, "doing"] } : i,
    ),
  });
  const working = serveAsked();
  assert.equal(working.out["status"], "going");
  assert.match(reportOf(working.out), /^1 of 2 runs are going\.$/mu);
  assert.deepEqual(eventsOf(working.out), {
    started: [],
    closed: [],
    returned: [],
    superseded: [],
  });
  assert.deepEqual(writesTo(working.calls, 7), []);
  const blocked = fakeState();
  saveFake({
    ...blocked,
    terminals: blocked.terminals.map((t) =>
      t.address === "t1" ? t : { ...t, status: { state: "blocked" } },
    ),
  });
  const back = serveAsked();
  assert.deepEqual(eventsOf(back.out).returned, ["the run asked a question 7"]);
  assert.deepEqual(
    writesTo(back.calls, 7).filter((line) => line.startsWith("issue edit ")),
    ["issue edit 7 --add-label ask", "issue edit 7 --remove-assignee me --remove-label driving"],
  );
  assert.deepEqual(
    [issueNow(7)?.assignees, issueNow(7)?.labels],
    [[], ["project", "doing", "ask"]],
  );
});

test("a round closes a run on an issue another machine announced and writes nothing on it, and starts it again once the announcement is gone", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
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

test("a round starts no orphan another machine announced, silent or not", () => {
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

test("a round announces a takeover before it removes the dead assignee, and its last heartbeat drops the line", () => {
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

test("a round edits its machine comment before it reads the comments and then the assignees it decides from", () => {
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
  const known = ghLines(serveAsked().calls);
  inOrder(orderOf(known, `${edit}1 `));
  assert.ok(!known.some((line) => line.includes("\nTaking over: ")));
  afterDeps({ issues });
  const first = ghLines(serveAsked().calls);
  const post = "api repos/o/r/issues/50/comments -f body=**[ex-drive]** Machine: me";
  inOrder(orderOf(first, post));
  assert.equal(first.filter((line) => line.startsWith(post)).length, 1);
  assert.ok(first.some((line) => line.startsWith(`${edit}${heartbeatOf(ME)?.id} `)));
});

test("a round keeps an announced issue whose tab was closed and starts it only once the announcement is gone", () => {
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

test("a round writes nothing on an issue another machine announces as its give-back starts, and starts it again once the announcement is gone", () => {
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

test("a round takes over no issue a silent machine's comment gives back, until that line is gone", () => {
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

test("a round of a drive that stopped in the middle of a give-back clears its line and starts the issue again", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    notes: [note(1, 50, ME, givingBack(heartbeatBody(ME, [5]), 5), STALE_AGO)],
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.match(ownComment(), /^Issues: #5$/mu);
  assert.doesNotMatch(ownComment(), /^Giving back: /mu);
});

test("a round drops a takeover when the silent machine gives the issue back after the announcement", () => {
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

test("a round keeps the run of a takeover it won while a stopped third machine still announces the issue", () => {
  const { issues, notes } = deadHolder();
  afterDeps({
    issues,
    notes: [
      ...notes,
      note(3, 50, "paused", taking(heartbeatBody("paused", []), 5, "dead"), STALE_AGO),
    ],
  });
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  const next = serveAsked();
  assert.deepEqual(eventsOf(next.out).superseded, []);
  assert.deepEqual(hcCalls(next.calls, "kill"), []);
  assert.match(ownComment(), /^Issues: #5$/mu);
});

test("a round shows an announced issue with its pull requests, labelled doing or not", () => {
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
    assert.deepEqual(takenOf(serveAsked().out), [`${issueUrl(5)} ${url} open`]);
  }
});

const FAILING = "annetaan.ex-drive.failing";
const SILENT = "the window did not answer";
const LOGIN_CALL = "api user --jq .login";
const FIRST_ERROR = "gh api user: HTTP 500";

const ghWrites = (calls: readonly (readonly string[])[]): readonly string[] =>
  ghLines(calls).filter((line) =>
    /^(?:issue (?:edit|create|reopen|close) |label create |api -X (?:PATCH|DELETE) |api repos\/\S+ -f )/u.test(
      line,
    ),
  );

const appLooks = (calls: readonly (readonly string[])[]): number =>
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

test("serve goes on after a round whose gh call failed once", () => {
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
  assert.match(written?.[1] ?? "", /^annetaan\.ex-drive\.failing=\{.*HTTP 502/u);
  assert.deepEqual(removed, ["t1", `${FAILING}=`]);
  assert.deepEqual(more, []);
  assert.equal(failingNow(), null);
  assert.equal(shownNow(), shown);
});

test("serve stops failing once the rounds have failed for 30 minutes", () => {
  const long = failingSince(31 * 60_000);
  setup({ terminals: [drive(long)], waits: { t1: "timeout" }, failsAlways: LOGIN_CALL });
  const stopped = serveAnswered();
  assert.deepEqual([stopped.out["status"], stopped.out["reason"]], ["stop", "failing"]);
  const message = String(stopped.out["message"]);
  assert.match(message, /its rounds have failed for 30 minutes/u);
  const { since } = JSON.parse(long[FAILING] ?? "null") as { readonly since: string };
  assert.ok(message.includes(`${FIRST_ERROR} (since ${utcTimeAfter(since)})`), message);
  assert.equal(failingNow(), null);
  setup({ terminals: [drive(failingSince(29 * 60_000))], failsAlways: LOGIN_CALL });
  assert.equal(serveAsked().out["status"], "failing");
  assert.equal(failingNow()?.["error"], FIRST_ERROR);
});

test("a stop failing tells the run its last round started", () => {
  afterDeps({
    terminals: [drive(failingSince(31 * 60_000))],
    failsOnce: MERGED_LIST,
  });
  const got = serveAsked();
  assert.equal(got.out["reason"], "failing");
  assert.match(String(got.out["message"]), /^- Started \/annetaan:ex-workflow on \S+\/5 as /mu);
});

test("a message while rounds fail tells since when, the first error and when the drive stops, and the next good round is told in full with the dashboard", () => {
  idleDrive();
  serveAsked();
  const label = failingSince(5 * 60_000);
  changed("t1", (t) => ({ ...t, labels: { ...t.labels, ...label } }));
  waitingWith("message", { failsAlways: LOGIN_CALL });
  const got = serveAnswered();
  const { since } = JSON.parse(label[FAILING] ?? "null") as { readonly since: string };
  assert.deepEqual(got.out, {
    status: "failing",
    report: [
      `The drive's rounds have failed since ${utcTimeAfter(since)}. The first error: "${FIRST_ERROR}"`,
      `The drive tries again every 2 minutes, and stops at ${utcTimeAfter(since, 30 * 60_000)} when they still fail.`,
      "The runs going go on.",
    ].join("\n"),
  });
  assert.equal(failingNow()?.["since"], since);
  assert.equal(shownNow(), undefined);
  waitingWith("timeout", { failsAlways: null });
  const good = serveAnswered();
  assert.equal(good.out["status"], "idle");
  assert.match(reportOf(good.out), /^Nothing works and nothing can start\.$/mu);
  assert.equal(dashboardOf(good.out), issueUrl(100));
  assert.equal(failingNow(), null);
});

test("a round whose window does not answer fails, refreshes only its heartbeat and starts, closes and reads nothing else", () => {
  afterDeps({
    issues: judged([plain(5), plain(6), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, []), 60_000)],
    lsErrors: SILENT,
  });
  const before = Date.now();
  const got = serveAsked();
  const after = Date.now();
  assert.equal(got.out["status"], "failing");
  assert.match(reportOf(got.out), /The first error: "herdr-app ls: the window did not answer"$/mu);
  ranBetween(Date.parse(String(failingNow()?.["since"])), before, after, 0);
  assert.deepEqual(
    ghWrites(got.calls).map((line) => line.split(" -f ")[0]),
    ["api -X PATCH repos/o/r/issues/comments/1"],
  );
  for (const command of ["run", "kill", "rm"]) {
    assert.deepEqual(hcCalls(got.calls, command), []);
  }
  assert.deepEqual(claudeCalls(got.calls), []);
  assert.ok(!ghLines(got.calls).some((line) => line.includes("refs(refPrefix")));
});

test("serve with an origin that does not answer fails the round, refreshes its heartbeat and does not stop express-off", () => {
  setup({
    terminals: [drive()],
    issues: judged([plain(5), dashboardIssue(50)]),
    notes: [note(1, 50, ME, heartbeatBody(ME, []), 60_000)],
  });
  const origin = gitOut(work, "remote", "get-url", "origin");
  gitOut(work, "remote", "set-url", "origin", "https://127.0.0.1:1/x.git");
  try {
    const got = serveAsked();
    assert.equal(got.out["status"], "failing");
    assert.match(reportOf(got.out), /The first error: "cannot read origin's default branch: /u);
    assert.deepEqual(
      ghWrites(got.calls).map((line) => line.split(" -f ")[0]),
      ["api -X PATCH repos/o/r/issues/comments/1"],
    );
    const start = spawnSync(script, ["start"], {
      cwd: work,
      env: { ...env, HC_TERMINAL_ID: "t0" },
      encoding: "utf8",
    });
    assert.equal(start.status, 1, start.stdout);
    assert.match(start.stderr, /^drive: cannot read origin's default branch: /mu);
  } finally {
    gitOut(work, "remote", "set-url", "origin", origin);
  }
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
});

test("a round that fails after it started a run tells the start, and the next round tells nothing twice", () => {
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
        (n) =>
          `- Started /annetaan:ex-workflow on ${issueUrl(n)} as "proj: #${n}" in the Claude app.`,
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
      /^- Could not (?<what>.+) https:\/\/github\.com\/o\/r\/issues\/(?<issue>[0-9]+) this time, and the drive tries again (?:in every round|whenever it can start a run): ".*HTTP 502/gmu,
    ),
  ].map((found) => `${found.groups?.["what"]} ${found.groups?.["issue"]}`);

const stoppedRun = (more: Partial<Parameters<typeof setup>[0]> = {}): void => {
  setup({
    terminals: [
      drive(),
      { ...child("t3", "run", 5, true, "blocked"), created_ms: Date.now() - 600_000 },
    ],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
    issues: judged([plain(5, { assignees: [ME], labels: ["driving"] }), dashboardIssue(50)]),
    failsOnce: ASK_EDIT,
    ...more,
  });
};

const RETURN = "**[ex-drive]** Returned: the workflow run stopped.";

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

test("a return whose release edit was applied only in part is finished and told in the next round", () => {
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

test("a round goes on with the next issue when one return fails: another is returned and a third starts", () => {
  stoppedRun({
    terminals: [drive(), stoppedAgo("t3", 5), stoppedAgo("t4", 6)],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"], "#6": ["t4"] },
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

test("an issue that keeps failing is told once, again when asked, and once more when it is over", () => {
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

test("a release whose edit failed keeps its terminal and is finished in the next round", () => {
  for (const releaseApplied of [undefined, "assignee", "driving", "both"] as const) {
    stoppedRun({
      terminals: [drive(), child("t3", "run", 5, false, null)],
      tabs: { "ex-drive": ["t1"] },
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
    const rounds = [failed, next, later].map((round) => eventsOf(round.out));
    assert.deepEqual(
      rounds.flatMap((events) => [...events.superseded, ...events.returned]),
      [],
      releaseApplied,
    );
    assert.deepEqual([...startedIssues(next.out), ...startedIssues(later.out)], [5]);
    assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
  }
});

const UNSTARTED = "annetaan.ex-drive.unstarted";
const DRIVING_EDIT = "issue edit 5 --add-label driving";

test("a claim that fails after its assignment takes the login off and starts in the next round", () => {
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

test("a takeover that fails after it took the dead login off is taken up in the next round", () => {
  afterDeps({ ...deadHolder(), failsOnce: "issue edit 5 --add-assignee me" });
  const failed = serveAsked();
  assert.equal(failed.out["status"], "going");
  assert.deepEqual(couldNot(failed.out), ["start a run on 5"]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[], ["driving"]]);
  assert.doesNotMatch(ownComment(), /^Taking over: /mu);
  assert.deepEqual(startedIssues(serveAsked().out), [5]);
  assert.deepEqual([issueNow(5)?.assignees, issueNow(5)?.labels], [[ME], ["driving"]]);
});

test("with one slot, an issue whose claim always fails lets the next one start in the second round", () => {
  afterDeps({
    terminals: [drive({ "annetaan.ex-drive.runs": "1" })],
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

test("a lost run whose tab could not be closed gets no second run on its issue, and the next round closes it", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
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
    terminals: [drive({ "annetaan.ex-drive.runs": "1" })],
    failsOnce: DRIVING_EDIT,
  });
  serveAsked();
  const got = serveAsked();
  assert.deepEqual(startedIssues(got.out), [5]);
  assert.deepEqual(writesTo(got.calls, 6), []);
});

test("a failed label repair, a failed driving removal and a failed clean-up each leave the round going", () => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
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
    kind: "workflow",
    issue: 7,
    createdMs: 1,
    owned: null,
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

test("a round whose last heartbeat fails after an issue failed is failing and names both when asked", () => {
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

test("serve waits a full poll after a failed round while a held time is past", () => {
  const past = { [HELD]: heldLabel(Date.now() - 60_000, Date.now() - 120_000) };
  setup({ terminals: [drive(past)], waits: { t1: "timeout" }, lsErrors: [SILENT] });
  const got = serveAnswered();
  assert.equal(got.out["status"], "idle");
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "120"]]);
  assert.equal(appLooks(got.calls), 2);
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
  setup({ terminals: [drive()], lsErrors: "the window hung up" });
  const got = serveAsked();
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "herdr"]);
  assert.equal(failingNow(), null);
  assert.deepEqual(ghWrites(got.calls), []);
});

test("start stops herdr when the window does not answer", () => {
  setup({ tabs: { main: ["t0"] }, lsErrors: SILENT });
  const got = ran(["start"], "t0");
  assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "herdr"]);
  assert.deepEqual(hcCalls(got.calls, "run"), []);
  assert.deepEqual(hcCalls(got.calls, "label"), []);
});

test("a second drive takes over nothing from a drive whose rounds have failed for 20 minutes", () => {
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
  setExpress(false);
  try {
    assert.equal(serveAsked().out["reason"], "express-off");
  } finally {
    setExpress(true);
  }
  assert.equal(failingNow(), null);
  saveFake({ ...fakeState(), lsErrors: SILENT });
  assert.equal(serveAsked().out["status"], "failing");
  waitingWith("not_found");
  assert.equal(serveAnswered().out["reason"], "herdr");
  assert.equal(failingNow(), null);
});

test("serve with express turned off stops express-off while the window does not answer, and writes nothing", () => {
  setup({ terminals: [drive()], lsErrors: SILENT });
  setExpress(false);
  try {
    const got = serveAsked();
    assert.deepEqual([got.out["status"], got.out["reason"]], ["stop", "express-off"]);
    assert.deepEqual(ghWrites(got.calls), []);
    assert.equal(appLooks(got.calls), 0);
  } finally {
    setExpress(true);
  }
});

writeFileSync(join(work, ".git/info/exclude"), "work-reports/\n.claude/worktrees/\n");

const gitOut = (where: string, ...args: readonly string[]): string => {
  const result = spawnSync("git", args, { cwd: where, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

const onOrigin = (branch: string): string =>
  gitOut(work, "ls-remote", "--heads", "origin", `refs/heads/${branch}`).split("\t")[0] ?? "";

const hasLocal = (branch: string): boolean => gitOut(work, "branch", "--list", branch) !== "";

type Made = { readonly name: string; readonly path: string; readonly tip: string };

const madeBy = (terminal: string, prefix: string, branch: string | null): Made => {
  process.env["HC_TERMINAL_ID"] = terminal;
  const { name, path } = addWorktree(work, prefix, "refs/remotes/origin/main");
  delete process.env["HC_TERMINAL_ID"];
  if (branch !== null) {
    gitOut(path, "switch", "-q", "-c", branch);
    writeFileSync(join(path, "change"), `${branch}\n`);
    gitOut(path, "add", "change");
    gitOut(path, "commit", "-q", "-m", branch);
    gitOut(path, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);
  }
  mkdirSync(join(path, "work-reports", `report-${name}`), { recursive: true });
  writeFileSync(join(path, "work-reports", `report-${name}`, "log.md"), "log\n");
  writeFileSync(join(path, "uncommitted"), "x\n");
  return { name, path, tip: gitOut(path, "rev-parse", "HEAD") };
};

const reportIn = (made: Made): boolean =>
  existsSync(join(work, "work-reports", `report-${made.name}`, "log.md"));

const prFrom = (number: number, branch: string, oid: string, fork = false): OpenPr => ({
  number,
  url: `https://github.com/o/r/pull/${number}`,
  headRefName: branch,
  headRefOid: oid,
  isCrossRepository: fork,
  state: "OPEN",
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
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
    issues: judged([
      plain(5, { assignees: ["rival"], labels: ["driving"], ...more.issue }),
      dashboardIssue(50),
    ]),
    notes: more.notes ?? [ownNote([5]), member("rival", { going: [goingRun(5)] })],
    openPrs: more.openPrs,
  });
};

test("a run another machine took leaves no tab, worktree, branch or open pull request, and its report is in the main clone", () => {
  const made = madeBy("t3", "run", "feat/own");
  const other = madeBy("t4", "run", "feat/other");
  letGoRun({ openPrs: [prFrom(9, "feat/own", made.tip), prFrom(10, "feat/other", other.tip)] });
  const first = serveAsked();
  assert.deepEqual(eventsOf(first.out).superseded, ["5"]);
  assert.deepEqual(hcCalls(first.calls, "rm"), [["rm", "--json", "t3"]]);
  assert.ok(existsSync(made.path), "the round that closes the tab deletes nothing");
  assert.deepEqual(openNow(), [9, 10]);
  assert.deepEqual(
    letGoes().map((entry) => [entry.terminal, entry.kind, entry.issue, entry.owned]),
    [["t3", "workflow", 5, null]],
  );
  const second = serveAsked();
  assert.equal(CLEANED.exec(reportOf(second.out))?.[1], issueUrl(5));
  assert.ok(
    reportOf(second.out).includes("  Closed its pull request https://github.com/o/r/pull/9"),
  );
  assert.ok(!existsSync(made.path));
  assert.equal(onOrigin("feat/own"), "");
  assert.equal(hasLocal("feat/own"), false);
  assert.ok(reportIn(made));
  assert.ok(
    ghLines(second.calls).includes(
      "pr close 9 --comment **[ex-drive]** Closed: another machine runs #5 now.",
    ),
  );
  assert.deepEqual(writesTo([...first.calls, ...second.calls], 5), []);
  assert.deepEqual(letGoes(), []);
  assert.deepEqual(openNow(), [10]);
  assert.ok(existsSync(other.path) && hasLocal("feat/other"));
  assert.equal(onOrigin("feat/other"), other.tip);
  const third = serveAsked();
  assert.doesNotMatch(reportOf(third.out), CLEANED);
});

test("a run whose terminal ended while the machine was down is cleaned after start", () => {
  const made = madeBy("t3", "run", "feat/down");
  setup({
    tabs: { main: ["t0"], "ex-drive": ["t9"] },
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
  assert.ok(!existsSync(made.path) && !hasLocal("feat/down") && reportIn(made));
  assert.equal(onOrigin("feat/down"), "");
  assert.deepEqual(openNow(), []);
});

test("a run that stops after another machine closed its issue is told as lost and cleaned", () => {
  const made = madeBy("t3", "run", "feat/late");
  letGoRun({
    issue: { state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" },
    terminal: child("t3", "run", 5, true, "done", Date.parse("2026-12-02T00:00:10Z")),
    openPrs: [prFrom(9, "feat/late", made.tip)],
  });
  const first = serveAsked();
  assert.deepEqual(eventsOf(first.out).superseded, ["5"]);
  assert.deepEqual(eventsOf(first.out).closed, []);
  assert.match(reportOf(serveAsked().out), CLEANED);
  assert.ok(!existsSync(made.path) && !hasLocal("feat/late") && reportIn(made));
  assert.equal(onOrigin("feat/late"), "");
  assert.deepEqual(openNow(), []);
});

test("a run a person took with doing keeps its worktree, branch and pull request", () => {
  for (const [i, login] of [ME, "ann", "rival"].entries()) {
    const branch = `feat/person-${i}`;
    const made = madeBy("t3", "run", branch);
    letGoRun({
      issue: { assignees: [login], labels: ["driving", "doing"] },
      openPrs: [prFrom(9, branch, made.tip)],
    });
    assert.deepEqual(eventsOf(serveAsked().out).superseded, ["5"], login);
    assert.equal(letGoes().length, 1);
    serveAsked();
    assert.deepEqual(letGoes(), []);
    assert.ok(existsSync(join(made.path, "uncommitted")) && hasLocal(branch));
    assert.equal(onOrigin(branch), made.tip);
    assert.deepEqual(openNow(), [9]);
    assert.equal(gitOut(made.path, "status", "--porcelain"), "?? uncommitted");
  }
});

test("cleaning a pj run keeps pj/<n>, its pull request and the worktrees of other runs", () => {
  const open = madeBy("t3", "pj-5-6", "feat/6");
  const ended = madeBy("t3", "pj-5-7", "feat/7");
  const base = madeBy("t3", "pj-5-sync", "pj/5");
  const earlier = madeBy("t4", "pj-5-8", "feat/8");
  const project = madeBy("t3", "pj-50-9", "feat/9");
  const plainRun = madeBy("t3", "run", "feat/plain");
  const run = spawnSync(
    join(plugin, "skills/pj-auto/scripts/run.sh"),
    ["end", "5", ended.name, "--since", "origin/main"],
    { cwd: work, env, encoding: "utf8" },
  );
  assert.equal((JSON.parse(run.stdout) as Json)["status"], "kept", run.stdout + run.stderr);
  assert.equal(hasLocal("feat/7"), false);
  letGoRun({
    issue: { labels: ["project", "driving", "doing"] },
    terminal: child("t3", "run", 5, true, "working", 1000, "/annetaan:ex-pj-auto 5"),
    openPrs: [
      prFrom(6, "feat/6", open.tip),
      prFrom(7, "feat/7", ended.tip),
      prFrom(5, "pj/5", base.tip),
      prFrom(8, "feat/8", earlier.tip),
    ],
  });
  serveAsked();
  assert.match(reportOf(serveAsked().out), CLEANED);
  for (const made of [open, ended, base]) {
    assert.ok(!existsSync(made.path) && reportIn(made), made.name);
  }
  for (const made of [earlier, project, plainRun]) {
    assert.ok(existsSync(made.path), made.name);
  }
  assert.deepEqual([onOrigin("feat/6"), onOrigin("feat/7")], ["", ""]);
  assert.equal(hasLocal("feat/6"), false);
  assert.equal(onOrigin("pj/5"), base.tip);
  assert.ok(hasLocal("pj/5"));
  assert.equal(onOrigin("feat/8"), earlier.tip);
  assert.deepEqual(openNow(), [5, 8]);
});

test("cleaning leaves a branch of the same name whose commit on origin is not the run's", () => {
  const made = madeBy("t3", "run", "feat/same");
  const theirs = gitOut(
    work,
    "commit-tree",
    "origin/main^{tree}",
    "-p",
    "origin/main",
    "-m",
    "theirs",
  );
  gitOut(work, "push", "-q", "--force", "origin", `${theirs}:refs/heads/feat/same`);
  letGoRun({
    openPrs: [
      prFrom(9, "feat/same", theirs),
      prFrom(10, "feat/same", made.tip, true),
      prFrom(11, "feat/same", "0123456789012345678901234567890123456789"),
    ],
  });
  serveAsked();
  serveAsked();
  assert.equal(onOrigin("feat/same"), theirs);
  assert.deepEqual(openNow(), [9, 10, 11]);
  assert.ok(!existsSync(made.path) && !hasLocal("feat/same"));
  assert.deepEqual(letGoes(), []);
});

const resolvingBy = (terminal: string, branch: string, pr: number): Made => {
  const made = madeBy(terminal, "run", null);
  gitOut(made.path, "checkout", "-q", "--detach", `refs/remotes/origin/${branch}`);
  const entry = ["--entry", "pr", "--base", "main", "--pr", String(pr), "--head", branch];
  pluginRun(
    "scripts/flow.sh",
    "begin",
    made.path,
    ...entry,
    "--level",
    "standard",
    "--source",
    "file",
  );
  rmSync(join(made.path, "uncommitted"));
  return made;
};

const resolvedBy = (terminal: string, branch: string, pr: number): Made => {
  const made = resolvingBy(terminal, branch, pr);
  const base = gitOut(work, "commit-tree", "origin/main^{tree}", "-p", "origin/main", "-m", "base");
  gitOut(made.path, "merge", "-q", "--no-ff", "-m", "bring the base in", base);
  gitOut(made.path, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);
  return { ...made, tip: gitOut(made.path, "rev-parse", "HEAD") };
};

const pluginRun = (path: string, ...args: readonly string[]): void => {
  const result = spawnSync(join(plugin, path), args, { cwd: work, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const { status } = JSON.parse(result.stdout) as Json;
  assert.ok(status === "ok" || status === "done", result.stdout);
};

test("cleaning a lost run whose conflicts were resolved in a second worktree leaves no pull request, branch or worktree", () => {
  for (const removed of [true, false]) {
    const branch = `feat/resolved-${removed}`;
    const made = madeBy("t3", "run", branch);
    const second = resolvedBy("t3", branch, 9);
    if (removed) {
      pluginRun("scripts/cleanup.sh", "run", second.name);
      assert.ok(!existsSync(second.path));
    }
    letGoRun({ openPrs: [prFrom(9, branch, second.tip)] });
    serveAsked();
    assert.match(reportOf(serveAsked().out), CLEANED, branch);
    assert.deepEqual(openNow(), [], branch);
    assert.equal(onOrigin(branch), "", branch);
    assert.equal(hasLocal(branch), false, branch);
    assert.ok(!existsSync(made.path) && !existsSync(second.path), branch);
    assert.deepEqual(letGoes(), []);
  }
});

test("cleaning a lost run whose conflicts were resolved twice leaves no pull request or branch", () => {
  const branch = "feat/resolved-twice";
  madeBy("t3", "run", branch);
  const first = resolvedBy("t3", branch, 9);
  pluginRun("scripts/cleanup.sh", "run", first.name);
  const second = resolvedBy("t3", branch, 9);
  pluginRun("scripts/cleanup.sh", "run", second.name);
  letGoRun({ openPrs: [prFrom(9, branch, second.tip)] });
  serveAsked();
  serveAsked();
  assert.deepEqual({ open: openNow(), origin: onOrigin(branch) }, { open: [], origin: "" });
});

test("cleaning a lost run keeps the pull request and the branch a person pushed to before its conflicts were resolved", () => {
  for (const pushed of [true, false]) {
    for (const removed of [true, false]) {
      const branch = `feat/person-${pushed}-${removed}`;
      const made = madeBy("t3", "run", branch);
      const persons = gitOut(
        work,
        "commit-tree",
        `${made.tip}^{tree}`,
        "-p",
        made.tip,
        "-m",
        "a person's fix",
      );
      gitOut(work, "push", "-q", "origin", `${persons}:refs/heads/${branch}`);
      gitOut(work, "fetch", "-q", "origin");
      const second = (pushed ? resolvedBy : resolvingBy)("t3", branch, 9);
      const origin = pushed ? second.tip : persons;
      if (removed) {
        pluginRun("scripts/cleanup.sh", "run", second.name);
      }
      letGoRun({ openPrs: [prFrom(9, branch, origin)] });
      serveAsked();
      serveAsked();
      assert.deepEqual(
        { open: openNow(), origin: onOrigin(branch) },
        { open: [9], origin },
        branch,
      );
      assert.ok(!existsSync(made.path) && !existsSync(second.path), branch);
    }
  }
});

test("cleaning a lost run keeps another pull request whose conflicts its terminal was resolving", () => {
  for (const pushed of [true, false]) {
    const mine = `feat/mine-${pushed}`;
    const theirs = `feat/theirs-${pushed}`;
    const made = madeBy("t3", "run", mine);
    const commit = gitOut(
      work,
      "commit-tree",
      "origin/main^{tree}",
      "-p",
      "origin/main",
      "-m",
      "theirs",
    );
    gitOut(work, "push", "-q", "origin", `${commit}:refs/heads/${theirs}`);
    gitOut(work, "fetch", "-q", "origin");
    const second = (pushed ? resolvedBy : resolvingBy)("t3", theirs, 10);
    const origin = pushed ? second.tip : commit;
    letGoRun({ openPrs: [prFrom(9, mine, made.tip), prFrom(10, theirs, origin)] });
    serveAsked();
    serveAsked();
    assert.deepEqual({ open: openNow(), origin: onOrigin(theirs) }, { open: [10], origin }, theirs);
    assert.ok(!existsSync(made.path) && !existsSync(second.path), theirs);
  }
});

test("a second worktree is removed when the directory of the run's own worktree is gone", () => {
  const made = madeBy("t3", "run", "feat/gone");
  const second = resolvedBy("t3", "feat/gone", 9);
  rmSync(made.path, { recursive: true, force: true });
  pluginRun("scripts/cleanup.sh", "run", second.name);
  assert.ok(!existsSync(second.path));
  gitOut(work, "worktree", "prune");
});

test("cleaning a lost run keeps the pull request and the branch another terminal's worktree pushed to", () => {
  for (const removed of [true, false]) {
    const branch = `feat/pushed-${removed}`;
    const made = madeBy("t3", "run", branch);
    const second = resolvedBy("t4", branch, 9);
    if (removed) {
      pluginRun("scripts/cleanup.sh", "run", second.name);
    }
    letGoRun({ openPrs: [prFrom(9, branch, second.tip)] });
    serveAsked();
    serveAsked();
    assert.deepEqual(openNow(), [9], branch);
    assert.equal(onOrigin(branch), second.tip, branch);
    assert.ok(!existsSync(made.path), branch);
    assert.equal(existsSync(second.path), !removed, branch);
  }
});

test("a cleaning that failed partway is finished on a later round and told once", () => {
  const made = madeBy("t3", "run", "feat/partway");
  letGoRun({ openPrs: [prFrom(9, "feat/partway", made.tip)] });
  serveAsked();
  const origin = join(tmp, "origin.git");
  gitOut(origin, "config", "receive.denyDeletes", "true");
  try {
    const failed = reportOf(serveAsked().out);
    assert.match(failed, NOT_CLEANED);
    assert.match(failed, /deletion prohibited/u);
    assert.deepEqual(openNow(), []);
    assert.ok(existsSync(made.path));
    assert.equal(letGoes()[0]?.owned?.[0]?.tip, made.tip);
    const again = reportOf(serveAsked().out);
    assert.doesNotMatch(again, NOT_CLEANED);
    assert.doesNotMatch(again, CLEANED);
  } finally {
    gitOut(origin, "config", "--unset", "receive.denyDeletes");
  }
  assert.match(reportOf(serveAsked().out), CLEANED);
  assert.ok(!existsSync(made.path) && !hasLocal("feat/partway") && reportIn(made));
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
  labelEvent("commented", "rival", { body: "**[ex-drive]** Returned: the workflow run stopped." }),
  labelEvent("commented", "ann", { body: "hello" }),
  labelEvent("labeled", "rival", { label: "ask" }),
  labelEvent("unlabeled", "rival", { label: "driving" }),
];

const heldRun = (labels: readonly string[], events: readonly LabelEvent[]): void => {
  setup({
    terminals: [drive(), child("t3", "run", 5, true, "working")],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"] },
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

test("a dropped takeover deletes nothing and the issue starts again", () => {
  const made = madeBy("t3", "run", "feat/dropped");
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

test("an issue GitHub no longer has leaves its entry waiting and stops no round", () => {
  letGoRun({ openPrs: [] });
  serveAsked();
  const now = fakeState();
  saveFake({ ...now, issues: now.issues.filter((i) => i.number !== 5) });
  assert.equal(serveAsked().out["status"], "idle");
  assert.equal(letGoes().length, 1);
});
