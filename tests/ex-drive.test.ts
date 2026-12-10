import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprintOf, renderRecord } from "../plugins/annetaan/scripts/pure/deps-record.ts";
import {
  childRun,
  driveLabels,
  serveArgv,
  WAIT_SECONDS,
  type Start,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/herdr.ts";
import { staleHashOf } from "../plugins/annetaan/skills/ex-drive/scripts/pure/pick.ts";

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
    found.labels[k] = v;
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
} else if (command === "wait") {
  const parent = args[3];
  const answer = state.waits[parent] ?? "empty";
  if (answer === "not_found") fail("not_found", "no terminal " + parent);
  const children = answer === "empty" ? [] : [{ terminal: "t3", reason: answer === "news" ? "status" : "running" }];
  out({ children, reason: answer === "timeout" ? "timeout" : "children", terminal: parent });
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
if (said === "auth status") {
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
      closedByPullRequestsReferences: { nodes: i.prs } };
  }
  out({ data: { repository } });
} else if (args[0] === "api" && query.includes("updatedAt body")) {
  out({ data: { repository: { issue: state.project } } });
} else if (args[0] === "api" && query.includes("ro: ref(")) {
  out({ data: { repository: { ro: { compare: { status: "IDENTICAL" } }, mo: { totalCount: 0 }, po: { nodes: [] } } } });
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
  parent?: string | null;
};

type FakeIssue = {
  number: number;
  title: string;
  body: string;
  labels: string[];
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

const drive = (runs = 2): Terminal => ({
  address: "t1",
  agent: "claude-code",
  state: "live",
  status: { state: "idle" },
  status_ms: CREATED,
  created_ms: CREATED,
  labels: Object.fromEntries(driveLabels(work, runs).map((l) => l.split(/=(.*)/su).slice(0, 2))),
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

const setup = (more: {
  readonly tabs?: Readonly<Record<string, readonly string[]>>;
  readonly terminals?: readonly Terminal[];
  readonly issues?: readonly FakeIssue[];
  readonly project?: unknown;
  readonly merged?: unknown;
  readonly decisions?: unknown;
  readonly auth?: boolean;
  readonly waits?: Readonly<Record<string, "news" | "empty" | "timeout" | "not_found">>;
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

const runArgs = (start: Start): readonly string[] => withJson(childRun(work, SPACE, start));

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
    ["label", "--json", "t9", ...driveLabels(work, 2)],
  ]);
  setup({ tabs: { main: ["t0"] } });
  assert.equal(ran(["start", "--runs", "3"], "t0").out["runs"], 3);
});

test("start with a live drive reports running and sets runs", () => {
  setup({ tabs: { main: ["t0"], "ex-drive": ["t1"] }, terminals: [drive()] });
  const plainStart = ran(["start"], "t0");
  assert.deepEqual(plainStart.out, { status: "running", terminal: "t1", space: "proj", runs: 2 });
  assert.deepEqual(hcCalls(plainStart.calls, "label"), []);
  const more = ran(["start", "--runs", "3"], "t0");
  assert.deepEqual(more.out, { status: "running", terminal: "t1", space: "proj", runs: 3 });
  assert.deepEqual(hcCalls(more.calls, "label"), [
    ["label", "--json", "t1", "annetaan.ex-drive.runs=3"],
  ]);
  assert.equal(
    more.calls.some((call) => call[1] === "do"),
    false,
  );
});

test("tick starts ex-deps first", () => {
  setup({ terminals: [drive()], issues: judged([plain(5), plain(6)]) });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  assert.deepEqual(got.out["started"], [
    { kind: "deps", issue: null, url: null, terminal: "t20", session: "proj: ex-deps" },
  ]);
  assert.deepEqual(hcCalls(got.calls, "run"), [runArgs({ kind: "deps", issue: null, url: null })]);
  assert.ok(hcCalls(got.calls, "run")[0]?.includes("--no-notify"));
  assert.deepEqual(hcCalls(got.calls, "label"), [
    ["label", "--json", "t1", `annetaan.ex-drive.stale=${staleHashOf([])}`],
  ]);
});

test("tick after deps starts runs with hc run --outlive-parent and the herdr.space label", () => {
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
    assert.ok(args.includes("--outlive-parent"));
    assert.ok(args.includes("--no-notify"));
    assert.ok(args.includes("herdr.space=s1"));
  }
  assert.deepEqual(runs[0]?.slice(-5, -1), ["claude", "--remote-control", "proj: #5", "--"]);
  assert.equal(runs[0]?.at(-1), "/annetaan:ex-workflow https://github.com/o/r/issues/5");
  assert.deepEqual(hcCalls(got.calls, "kill"), [["kill", "--json", "t2"]]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t2"]]);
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
    { kind: "deps", issue: null, url: null, terminal: "t20", session: "proj: ex-deps" },
  ]);
});

test("tick removes a killed run no tab shows and starts its issue again", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, false, null),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"] },
    issues: judged([plain(5)]),
  });
  const got = ran(["tick"]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [
    ["rm", "--json", "t2"],
    ["rm", "--json", "t3"],
  ]);
  assert.deepEqual(got.out["closed"], [{ kind: "deps", issue: null, url: null, terminal: "t2" }]);
  assert.deepEqual(hcCalls(got.calls, "run"), [
    runArgs({ kind: "workflow", issue: 5, url: "https://github.com/o/r/issues/5" }),
  ]);
});

test("tick keeps an exited run a tab still shows and holds its issue", () => {
  setup({
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, false, null),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"], "#5": ["t3"] },
    issues: judged([plain(5), plain(6)]),
  });
  const got = ran(["tick"]);
  assert.deepEqual(hcCalls(got.calls, "rm"), [["rm", "--json", "t2"]]);
  assert.deepEqual(hcCalls(got.calls, "run"), [
    runArgs({ kind: "workflow", issue: 6, url: "https://github.com/o/r/issues/6" }),
  ]);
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
    terminals: [
      drive(),
      child("t2", "deps", null, true, "done"),
      child("t3", "run", 5, true, "blocked"),
    ],
    tabs: { "ex-drive": ["t1"], "ex-deps": ["t2"], "#5": ["t3"] },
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
  const got = ran(["tick"]);
  assert.deepEqual(got.out, {
    status: "idle",
    runs: 2,
    started: [],
    closed: [{ kind: "deps", issue: null, url: null, terminal: "t2" }],
    digest: {
      since: "2026-12-01T00:00:00.000Z",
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
          why: "asks",
          url: "https://github.com/o/r/issues/5",
          terminal: "t3",
          session: "proj: #5",
          prs: [{ url: "https://github.com/o/r/pull/50", draft: true, state: "OPEN" }],
        },
        {
          why: "hold",
          url: "https://github.com/o/r/issues/9",
          blocks: ["https://github.com/o/r/issues/6"],
        },
      ],
    },
  });
  const merged = got.calls.find((call) => call[0] === "gh" && call[1] === "pr");
  assert.ok(merged?.includes("merged:>=2026-12-01T00:00:00.000Z"));
  assert.ok(merged?.includes("main"));
});

const runOf = (
  address: string,
  parent: string,
  live: boolean,
  status: string | null,
  issue = 5,
): Terminal => ({
  ...child(address, "run", issue, live, status),
  parent,
});

const waitsOf = (ids: readonly (readonly (string | null)[])[]) =>
  ids
    .filter((call) => call[1] === "wait")
    .map(([id, , , , parent, , timeout]) => [id, parent, timeout]);

test("wait outside the drive terminal stops not-drive", () => {
  setup({ terminals: [drive(), runOf("t3", "t1", true, "working")] });
  for (const self of [null, "t3"]) {
    const got = ran(["wait"], self);
    assert.equal(got.out["status"], "stop");
    assert.equal(got.out["reason"], "not-drive");
    assert.deepEqual(hcCalls(got.calls, "wait"), []);
  }
});

test("wait with only its own runs makes one wait of 540 seconds as the drive", () => {
  setup({ terminals: [drive(), runOf("t3", "t1", true, "working")], waits: { t1: "news" } });
  const got = ran(["wait"]);
  assert.deepEqual(got.out, { status: "woke" });
  assert.deepEqual(hcCalls(got.calls, "wait"), [
    ["wait", "--json", "--children", "any", "t1", "--timeout", "540"],
  ]);
  assert.deepEqual(waitsOf(got.ids), [["t1", "t1", "540"]]);
});

test("wait reports timeout when hc checks in", () => {
  setup({ terminals: [drive(), runOf("t3", "t1", true, "working")], waits: { t1: "timeout" } });
  assert.deepEqual(ran(["wait"]).out, { status: "timeout" });
});

test("wait reports none when every parent returns no child", () => {
  setup({ terminals: [drive(), runOf("t3", "t1", false, null), runOf("t4", "t0x", false, null)] });
  const got = ran(["wait"]);
  assert.deepEqual(got.out, { status: "none" });
  assert.deepEqual(waitsOf(got.ids), [
    ["t1", "t1", "30"],
    ["t0x", "t0x", "30"],
  ]);
});

test("wait goes through an earlier drive's terminal as that drive", () => {
  setup({
    terminals: [drive(), runOf("t3", "t1", true, "done"), runOf("t4", "t0x", true, "working", 6)],
    waits: { t1: "timeout", t0x: "news" },
  });
  const got = ran(["wait"]);
  assert.deepEqual(got.out, { status: "woke" });
  assert.deepEqual(waitsOf(got.ids), [
    ["t1", "t1", "30"],
    ["t0x", "t0x", "30"],
  ]);
});

test("wait skips a parent that no longer exists", () => {
  setup({
    terminals: [drive(), runOf("t3", "t1", true, "done"), runOf("t4", "t0x", true, "working", 6)],
    waits: { t1: "empty", t0x: "not_found" },
  });
  const got = ran(["wait"]);
  assert.deepEqual(got.out, { status: "none" });
  assert.deepEqual(
    waitsOf(got.ids).map(([, parent]) => parent),
    ["t1", "t0x"],
  );
});

test("wait reads terminals without an identity", () => {
  setup({
    terminals: [drive(), runOf("t3", "t1", true, "done"), runOf("t4", "t0x", true, "working", 6)],
    waits: { t1: "news" },
  });
  const got = ran(["wait"]);
  const reads = got.ids.filter(([, command]) => command === "ls" || command === "get");
  assert.equal(reads.length, 4);
  for (const [id, command] of reads) {
    assert.ok(id === null || id === "", `${command ?? ""} ran as ${id ?? ""}`);
  }
});

test("tick reads an earlier drive's run again as that drive", () => {
  setup({
    terminals: [
      drive(),
      runOf("t3", "t1", true, "working"),
      runOf("t4", "t0x", true, "working", 6),
    ],
    tabs: { "ex-drive": ["t1"], "#5": ["t3"], "#6": ["t4"] },
    issues: judged([plain(5), plain(6)]),
  });
  const got = ran(["tick"]);
  assert.equal(got.out["status"], "going");
  const gets = got.ids.filter(([, command]) => command === "get");
  assert.deepEqual(
    gets.filter(([, , address]) => address === "t4").map(([id]) => id),
    ["t1", "t0x"],
  );
  assert.deepEqual(
    gets.filter(([, , address]) => address === "t3").map(([id]) => id),
    ["t1"],
  );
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
  assert.ok(Number(found.groups["ms"]) > WAIT_SECONDS * 1000);
});
