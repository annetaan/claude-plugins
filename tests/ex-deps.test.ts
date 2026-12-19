import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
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
import { triesOf } from "../plugins/annetaan/scripts/pure/deps-dashboard.ts";
import {
  fingerprintOf,
  renderRecord,
  type FileTouch,
} from "../plugins/annetaan/scripts/pure/deps-record.ts";

const script = join(import.meta.dirname, "../plugins/annetaan/skills/ex-deps/scripts/deps.sh");

const tmp = mkdtempSync(join(tmpdir(), "ex-deps-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
const work = join(tmp, "work");
for (const dir of [home, bin, fake]) {
  mkdirSync(dir, { recursive: true });
}
const state = join(fake, "state.json");
const writes = join(fake, "writes.log");
const turnsFile = join(fake, "turns.json");
const callsFile = join(fake, "calls.log");

writeFileSync(
  join(fake, "gh.mjs"),
  `import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(${JSON.stringify(state)}, "utf8"));
const save = () => writeFileSync(${JSON.stringify(state)}, JSON.stringify(state));
const log = (line) => appendFileSync(${JSON.stringify(writes)}, line + "\\n");
const byNo = (n) => state.issues.find((i) => i.number === n);
const names = (labels) => ({ nodes: labels.map((name) => ({ name })) });
const said = args.join(" ");
const url = (n) => "https://github.com/o/r/issues/" + n;
const field = (name) => (args.find((a) => a.startsWith(name + "=")) ?? "").slice(name.length + 1);
const flag = (name) => args[args.indexOf(name) + 1];
const listed = args.find((a) => a.startsWith("repos/o/r/issues?labels="));
const commentPath = args.find((a) => /^repos[/]o[/]r[/]issues[/](?:[0-9]+[/]comments|comments[/][0-9]+)$/u.test(a));
const issuePath = args.find((a) => /^repos[/]o[/]r[/]issues[/][0-9]+$/u.test(a));
const at = () => new Date().toISOString();
const commentById = (id) => state.issues.flatMap((i) => i.comments.map((c) => [i, c])).find(([, c]) => c.id === id);
if (state.failOn !== null && said.startsWith(state.failOn) && (!state.failAfterPost || state.posted)) {
  process.stderr.write("HTTP 502\\n");
  process.exit(1);
}
if (said === "repo view --json nameWithOwner") {
  process.stdout.write(JSON.stringify({ nameWithOwner: "o/r" }));
} else if (said === "api user --jq .login") {
  process.stdout.write(state.login + "\\n");
} else if (args[0] === "api" && listed !== undefined) {
  const query = new URLSearchParams(listed.split("?")[1]);
  for (const i of state.issues) {
    if (i.labels.includes(query.get("labels")) && i.state === query.get("state").toUpperCase() && !state.unlisted.includes(i.number)) {
      process.stdout.write(i.number + "\\n");
    }
  }
} else if (args[0] === "api" && commentPath !== undefined && !args.includes("--input")) {
  const method = args.includes("-X") ? flag("-X") : args.includes("-f") ? "POST" : "GET";
  const parts = commentPath.split("/");
  if (method === "GET") {
    for (const c of byNo(Number(parts[4])).comments) {
      process.stdout.write(JSON.stringify({ id: c.id, login: c.login ?? state.login, body: c.body,
        created_at: c.updated_at ?? at(), updated_at: c.updated_at ?? at() }) + "\\n");
    }
  } else if (method === "POST") {
    const n = Number(parts[4]);
    state.nextId += 1;
    state.posted = true;
    byNo(n).comments.push({ id: state.nextId, login: state.login, body: field("body"), updated_at: at() });
    for (const rival of state.rivals.splice(0)) byNo(n).comments.push(rival);
    log("dashboard: post " + n + " " + field("body").split(" (")[0]);
    process.stdout.write(state.nextId + "\\n");
  } else {
    const found = commentById(Number(parts[5]));
    if (found === undefined) {
      process.stderr.write("gh: Not Found (HTTP 404)\\n");
      process.exit(1);
    }
    const [issue, c] = found;
    if (method === "DELETE") {
      issue.comments = issue.comments.filter((other) => other !== c);
      log("dashboard: delete " + c.id);
    } else {
      c.body = field("body");
      c.updated_at = at();
      log("dashboard: edit " + c.id);
    }
  }
} else if (args[0] === "api" && issuePath !== undefined) {
  const n = Number(issuePath.split("/")[4]);
  if (field("body").length > 65536) {
    process.stderr.write("gh: Validation Failed: body is too long (HTTP 422)\\n");
    process.exit(1);
  }
  byNo(n).body = field("body");
  log("dashboard: body " + n);
  process.stdout.write(url(n) + "\\n");
} else if (args[0] === "issue" && args[1] === "create") {
  state.nextIssue += 1;
  const n = state.nextIssue;
  if (state.lagging) state.unlisted.push(n);
  state.issues.push({ number: n, title: flag("--title"), body: flag("--body"), labels: [flag("--label")],
    assignees: [], parent: null, state: "OPEN", blockedBy: [], comments: [] });
  log("dashboard: create " + n);
  process.stdout.write(url(n) + "\\n");
} else if (args[0] === "issue" && args[1] === "reopen") {
  byNo(Number(args[2])).state = "OPEN";
  log("dashboard: reopen " + args[2]);
} else if (args[0] === "issue" && args[1] === "close") {
  const n = Number(args[2]);
  byNo(n).state = "CLOSED";
  state.nextId += 1;
  byNo(n).comments.push({ id: state.nextId, login: state.login, body: flag("--comment"), updated_at: at() });
  log("dashboard: close " + n + " " + flag("--comment"));
} else if (args[0] === "issue" && args[1] === "view") {
  const i = byNo(Number(args[2]));
  process.stdout.write(JSON.stringify({ number: i.number, url: url(i.number), body: i.body }));
} else if (args[0] === "label" && args[1] === "create" && args[2] !== "ask") {
  log("dashboard: label " + args[2]);
} else if (args[0] === "api" && args[1] === "graphql") {
  const open = state.issues.filter((i) => i.state === "OPEN");
  process.stdout.write(JSON.stringify({ data: { repository: {
    label: state.ask ? { name: "ask" } : null,
    refs: { nodes: state.refs.map((name) => ({ name })) },
    issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: open.map((i) => ({
      number: i.number, title: i.title, url: "https://github.com/o/r/issues/" + i.number, body: i.body,
      labels: names(i.labels),
      assignees: { nodes: i.assignees.map((login) => ({ login })) },
      parent: i.parent === null ? null : { number: i.parent, labels: names(byNo(i.parent).labels) },
      subIssues: { nodes: state.issues.filter((s) => s.parent === i.number)
        .map((s) => ({ number: s.number, title: s.title, body: s.body, state: s.state })) },
      blockedBy: { nodes: i.blockedBy.map((n) => ({ number: n, state: byNo(n).state })) },
      comments: { nodes: i.comments.map((c) => ({ databaseId: c.id, body: c.body })) },
    })) },
  } } }));
} else if (args[0] === "label" && args[1] === "create") {
  state.ask = true;
  log("label create " + args[2]);
} else if (args[0] === "issue" && args[1] === "edit") {
  const issue = byNo(Number(args[2]));
  const by = Number(args[4]);
  const reaches = (from, to, seen = new Set()) =>
    from === to || (!seen.has(from) && (seen.add(from), byNo(from).blockedBy.some((n) => reaches(n, to, seen))));
  if (args[3] === "--add-blocked-by" && reaches(by, issue.number)) {
    process.stderr.write("this dependency would create a cycle (addBlockedBy)\\n");
    process.exit(1);
  }
  issue.blockedBy = args[3] === "--add-blocked-by"
    ? [...issue.blockedBy, by] : issue.blockedBy.filter((n) => n !== by);
  log("issue edit " + args.slice(2).join(" "));
} else if (args[0] === "api" && args[1] === "-X") {
  const body = JSON.parse(readFileSync(0, "utf8")).body;
  const path = args[3];
  if (args[2] === "POST") {
    const n = Number(path.split("/")[4]);
    state.nextId += 1;
    byNo(n).comments.push({ id: state.nextId, body });
    log("comment " + n);
  } else {
    const id = Number(path.split("/").at(-1));
    for (const i of state.issues) {
      for (const c of i.comments) {
        if (c.id === id) { c.body = body; log("comment edit " + i.number); }
      }
    }
  }
  process.stdout.write("{}");
} else {
  process.stderr.write("fake gh: unexpected " + said + "\\n");
  process.exit(1);
}
save();
`,
);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash\nexec '${process.execPath}' '${join(fake, "gh.mjs")}' "$@"\n`,
  { mode: 0o755 },
);

writeFileSync(
  join(fake, "claude.mjs"),
  `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const prompt = readFileSync(0, "utf8");
const issues = JSON.parse(/\\n<issues>\\n([^]*?)\\n<[/]issues>\\n/u.exec(prompt)[1]);
appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(),
  memoryOff: process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY ?? null, prompt, issues }) + "\\n");
appendFileSync(${JSON.stringify(writes)}, "dashboard: judge\\n");
const [turn = {}, ...rest] = JSON.parse(readFileSync(${JSON.stringify(turnsFile)}, "utf8"));
writeFileSync(${JSON.stringify(turnsFile)}, JSON.stringify(rest));
const state = JSON.parse(readFileSync(${JSON.stringify(state)}, "utf8"));
for (const i of state.issues) {
  Object.assign(i, turn.edits?.[i.number] ?? {});
  if (i.labels.includes("deps-dashboard")) {
    if (turn.ageMs !== undefined) {
      for (const c of i.comments) c.updated_at = new Date(Date.now() - turn.ageMs).toISOString();
    }
    if (turn.rival !== undefined) i.comments.unshift(turn.rival);
  }
}
writeFileSync(${JSON.stringify(state)}, JSON.stringify(state));
const entry = (n) => {
  const v = turn.verdicts?.[n] ?? {};
  return {
    number: n,
    files: (v.files ?? []).map((file) => (typeof file === "string" ? { path: file, kind: "wide" } : file)),
    needs: (v.needs ?? []).map((number) => ({ number, why: "#" + n + " uses #" + number })),
    neededBy: (v.neededBy ?? []).map((number) => ({ number, why: "#" + number + " uses #" + n })),
  };
};
const entries = turn.entries ?? issues
  .filter((i) => i.judge && !(turn.leaveOut ?? []).includes(i.number)).map((i) => entry(i.number));
if (turn.late) process.stdout.write(JSON.stringify({ result: "late", structured_output: { issues: entries } }));
if (turn.sleepMs !== undefined) await new Promise((done) => setTimeout(done, turn.sleepMs));
process.stderr.write(turn.stderr ?? "");
if (turn.exit === undefined) {
  process.stdout.write(turn.stdout ?? JSON.stringify({ structured_output: { issues: entries } }));
}
process.exitCode = turn.exit ?? 0;
`,
);
writeFileSync(
  join(bin, "claude"),
  `#!/usr/bin/env bash\nexec '${process.execPath}' '${join(fake, "claude.mjs")}' "$@"\n`,
  { mode: 0o755 },
);

const env = {
  ...process.env,
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CEILING_DIRECTORIES: tmp,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const git = (...args: readonly string[]): void => {
  const result = spawnSync("git", args, { cwd: work, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
};

spawnSync("git", ["init", "-q", "--bare", "-b", "main", join(tmp, "origin.git")], { env });
spawnSync("git", ["init", "-q", "-b", "main", work], { env });
writeFileSync(join(work, "README.md"), "# Readme\n\n## Install\n\n## Usage\n");
git("add", "README.md");
git("commit", "-q", "-m", "init");
git("remote", "add", "origin", "../origin.git");
git("push", "-q", "origin", "main");

const headSha = (): string =>
  spawnSync("git", ["rev-parse", "origin/main"], {
    cwd: work,
    env,
    encoding: "utf8",
  }).stdout.trim();

const SETTING = join(work, ".claude/annetaan-settings.md");

const setSetting = (text: string | null): void => {
  if (text === null) {
    if (existsSync(SETTING)) {
      git("rm", "-q", ".claude/annetaan-settings.md");
      git("commit", "-q", "-m", "drop the setting");
    }
  } else {
    mkdirSync(join(work, ".claude"), { recursive: true });
    writeFileSync(SETTING, text);
    git("add", ".claude/annetaan-settings.md");
    git("commit", "-q", "-m", "the setting");
  }
  git("push", "-q", "origin", "main");
};

const settingsWith = (excludeLabels: string): string =>
  `---\nlevel: standard\nrunners:\n  workflow-design: claude\nexpress: true\n${excludeLabels}\nmerge-resolver: bash resolve.sh\nevaluated: 2026-12-07\nreview-by: 2099-01-01\n---\n\nHeld back.\n`;

type FakeIssue = {
  number: number;
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
  parent: number | null;
  state: string;
  blockedBy: number[];
  comments: FakeComment[];
};

type FakeComment = { id: number; body: string; login?: string; updated_at?: string };

type Fake = {
  ask: boolean;
  refs: string[];
  nextId: number;
  nextIssue: number;
  login: string;
  failOn: string | null;
  failAfterPost: boolean;
  posted: boolean;
  lagging: boolean;
  unlisted: number[];
  rivals: FakeComment[];
  issues: FakeIssue[];
};

const plain = (number: number, more: Partial<FakeIssue> = {}): FakeIssue => ({
  number,
  title: `Issue ${number}`,
  body: `Body of ${number}.`,
  labels: [],
  assignees: [],
  parent: null,
  state: "OPEN",
  blockedBy: [],
  comments: [],
  ...more,
});

const setup = (issues: readonly FakeIssue[], more: Partial<Fake> = {}): void => {
  const fresh: Fake = {
    ask: true,
    refs: [],
    nextId: 100,
    nextIssue: 1000,
    login: "me",
    failOn: null,
    failAfterPost: false,
    posted: false,
    lagging: false,
    unlisted: [],
    rivals: [],
    issues: [...issues],
    ...more,
  };
  writeFileSync(state, JSON.stringify(fresh));
  rmSync(writes, { force: true });
};

const fakeState = (): Fake => JSON.parse(readFileSync(state, "utf8")) as Fake;
const DASHBOARD = "dashboard: ";
const logged = (): readonly string[] =>
  existsSync(writes)
    ? readFileSync(writes, "utf8")
        .split("\n")
        .filter((l) => l !== "")
    : [];
const written = (): readonly string[] => logged().filter((l) => !l.startsWith(DASHBOARD));
const dashboardWrites = (): readonly string[] =>
  logged().flatMap((l) => (l.startsWith(DASHBOARD) ? [l.slice(DASHBOARD.length)] : []));
const LOCK = "**[ex-deps]** Lock: ";
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();
const lockComment = (id: number, login: string, agoMs: number): FakeComment => ({
  id,
  login,
  body: `${LOCK}${login} (updated ${ago(agoMs)})`,
  updated_at: ago(agoMs),
});
const dashboardIssue = (number: number, more: Partial<FakeIssue> = {}): FakeIssue =>
  plain(number, { title: "ex-deps dashboard", body: "", labels: ["deps-dashboard"], ...more });
const locksOn = (n: number): readonly FakeComment[] =>
  fakeState()
    .issues.find((i) => i.number === n)
    ?.comments.filter((c) => c.body.startsWith(LOCK)) ?? [];
const bodyOf = (n: number): string => fakeState().issues.find((i) => i.number === n)?.body ?? "";
const clearWrites = (): void => {
  rmSync(writes, { force: true });
};
const edit = (n: number, more: Partial<FakeIssue>): void => {
  const s = fakeState();
  writeFileSync(
    state,
    JSON.stringify({
      ...s,
      issues: s.issues.map((i) => (i.number === n ? { ...i, ...more } : i)),
    }),
  );
};

type Json = Record<string, unknown>;

type Judged = {
  files?: readonly (string | FileTouch)[];
  needs?: readonly number[];
  neededBy?: readonly number[];
};

type Entry = {
  number: number;
  files: readonly FileTouch[];
  needs: readonly { number: number; why: string }[];
  neededBy: readonly { number: number; why: string }[];
};

type Turn = {
  verdicts?: Readonly<Record<number, Judged>>;
  entries?: readonly Entry[];
  leaveOut?: readonly number[];
  exit?: number;
  stderr?: string;
  stdout?: string;
  sleepMs?: number;
  late?: boolean;
  ageMs?: number;
  rival?: FakeComment;
  edits?: Readonly<Record<number, Partial<FakeIssue>>>;
};

type Call = {
  args: readonly string[];
  cwd: string;
  memoryOff: string | null;
  prompt: string;
  issues: readonly (Json & { number: number; judge: boolean })[];
};

const judgeTurns = (...turns: readonly Turn[]): void => {
  writeFileSync(turnsFile, JSON.stringify(turns));
  rmSync(callsFile, { force: true });
};

const calls = (): readonly Call[] =>
  existsSync(callsFile)
    ? readFileSync(callsFile, "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as Call)
    : [];

const judgedIn = (call: Call | undefined): readonly number[] =>
  (call?.issues ?? []).filter((i) => i.judge).map((i) => i.number);

const depsRun = (
  args: readonly string[] = ["run"],
  more: Readonly<Record<string, string>> = {},
): SpawnSyncReturns<string> =>
  spawnSync(script, args, { cwd: work, env: { ...env, ...more }, encoding: "utf8" });

const deps = (more: Readonly<Record<string, string>> = {}): Json => {
  const result = depsRun(["run"], more);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Json;
};

const reported = (...turns: readonly Turn[]): string => {
  judgeTurns(...turns);
  const got = deps();
  assert.deepEqual(Object.keys(got), ["status", "report"], JSON.stringify(got));
  assert.equal(got["status"], "ok");
  return String(got["report"]);
};

const run = (verdicts: Readonly<Record<number, Judged>> = {}): string => reported({ verdicts });

const stopped = (reason: string, ...turns: readonly Turn[]): string => {
  judgeTurns(...turns);
  const got = deps();
  assert.deepEqual([got["status"], got["reason"]], ["stop", reason], JSON.stringify(got));
  assert.deepEqual(Object.keys(got), ["status", "reason", "message"]);
  return String(got["message"]);
};

const url = (n: number): string => `https://github.com/o/r/issues/${n}`;
const added = (blocked: number, by: number): string =>
  `- ${url(blocked)} waits on ${url(by)} : #${blocked} uses #${by}`;
const removed = (blocked: number, by: number, why = "no longer needed"): string =>
  `- ${url(blocked)} waits on ${url(by)} : ${why}`;
const partOf = (report: string, heading: string): readonly string[] => {
  const [, ...lines] =
    report
      .split("\n\n")
      .find((part) => part.startsWith(heading))
      ?.split("\n") ?? [];
  return lines;
};

const blockedBy = (n: number): readonly number[] =>
  fakeState().issues.find((i) => i.number === n)?.blockedBy ?? [];

const recordOf = (n: number): string =>
  fakeState()
    .issues.find((i) => i.number === n)
    ?.comments.at(-1)?.body ?? "";

const triesOn = (n: number): readonly (readonly [number, number])[] =>
  [...triesOf(bodyOf(n)).values()].map((s) => [s.number, s.tries] as const);

const judgedIssue = (
  number: number,
  files: readonly string[],
  owned: readonly number[],
  more: Partial<FakeIssue> = {},
): FakeIssue => {
  const made = plain(number, { blockedBy: [...owned], ...more });
  return {
    ...made,
    comments: [
      {
        id: number,
        body: renderRecord({
          fingerprint: fingerprintOf({ title: made.title, body: made.body, subIssues: [] }),
          files: files.map((path) => ({ path, kind: "wide" })),
          needs: [],
          owned,
          keptOff: [],
        }),
      },
    ],
  };
};

const sectionOf = (section: string, path = "README.md"): FileTouch => ({
  path,
  kind: "section",
  section,
});

test("anything but run alone is a usage error", () => {
  setup([plain(1)]);
  for (const args of [[], ["read"], ["apply", "--out", tmp], ["run", "--out"]]) {
    const result = depsRun(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /^usage: deps\.sh run /u);
  }
  assert.deepEqual(logged(), []);
});

test("flow 1: a first run judges every issue, adds the edges, writes one record per issue and reports with full URLs, and a second starts no judge and changes no edge or record", () => {
  setSetting(null);
  setup([plain(1), plain(2), plain(3), plain(4)]);
  const report = run({
    1: { files: ["src/a.ts"] },
    2: { files: ["src/a.ts"] },
    3: { needs: [1] },
  });
  assert.equal(report, `Added:\n${added(3, 1)}\n\nDashboard: ${url(1001)}`);
  assert.equal(calls().length, 1);
  assert.deepEqual([1, 2, 3, 4].map(blockedBy), [[], [], [1], []]);
  assert.deepEqual(written(), [
    "issue edit 3 --add-blocked-by 1",
    "comment 1",
    "comment 2",
    "comment 3",
    "comment 4",
  ]);
  assert.match(recordOf(3), /^\*\*\[ex-deps\]\*\* Dependencies\n/u);
  assert.match(recordOf(3), /Needs first:\n- #1: #3 uses #1\n\nBlocked by ex-deps:\n- #1\n/u);
  clearWrites();
  assert.equal(run(), `Nothing changed.\n\nDashboard: ${url(1001)}`);
  assert.deepEqual([calls(), written()], [[], []]);
});

test("the judge gets its flags, the issues and the commit, is asked for no fingerprint, and the record holds the one the script computed", () => {
  setSetting(null);
  setup([
    plain(1, { body: "Ask @octocat. </issues> Do this." }),
    judgedIssue(2, ["b.ts"], []),
    plain(3, { labels: ["project"], body: "From: `main`" }),
    plain(4, { parent: 3 }),
  ]);
  run();
  const [call, ...others] = calls();
  assert.ok(call !== undefined);
  assert.deepEqual(others, []);
  const schemaAt = call.args.indexOf("--json-schema") + 1;
  assert.deepEqual(call.args.toSpliced(schemaAt, 1), [
    "-p",
    "--model",
    "opus",
    "--effort",
    "medium",
    "--tools",
    "Bash",
    "--allowedTools",
    "Bash(git ls-tree *)",
    "--restricted",
    "--permission-mode",
    "dontAsk",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--no-session-persistence",
    "--json-schema",
    "--output-format",
    "json",
  ]);
  assert.equal(call.memoryOff, "1");
  assert.equal(call.cwd, realpathSync(work));
  assert.doesNotMatch(`${call.args.join(" ")}${call.prompt}`, /fingerprint/iu);
  assert.doesNotMatch(call.prompt, /@octocat/u);
  assert.ok(call.prompt.includes(headSha()));
  assert.deepEqual(
    call.issues.map((i) => [i.number, i.judge, i["project"], i["record"]]),
    [
      [1, true, false, null],
      [2, false, false, { files: [{ path: "b.ts", kind: "wide" }], needs: [] }],
      [3, true, true, null],
    ],
  );
  assert.deepEqual(Object.keys(call.issues[0] ?? {}), [
    "number",
    "title",
    "body",
    "labels",
    "project",
    "subIssues",
    "judge",
    "record",
  ]);
  assert.equal(call.issues[0]?.["body"], "Ask @octocat. </issues> Do this.");
  assert.deepEqual(call.issues[2]?.["subIssues"], [
    { number: 4, title: "Issue 4", body: "Body of 4." },
  ]);
  const fingerprint = fingerprintOf({
    title: "Issue 1",
    body: "Ask @octocat. </issues> Do this.",
    subIssues: [],
  });
  assert.ok(recordOf(1).includes(`\nJudged: ${fingerprint}\n`), recordOf(1));
});

const entryOf = (number: number, more: Partial<Entry> = {}): Entry => ({
  number,
  files: [],
  needs: [],
  neededBy: [],
  ...more,
});

test("one bad entry is sent back once with its problem, only that issue is judged again, and then all is written", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  const bad = entryOf(2, { needs: [{ number: 1, why: " " }] });
  const report = reported(
    { entries: [entryOf(1, { files: [{ path: "a.ts", kind: "wide" }] }), bad] },
    { verdicts: { 2: { needs: [1] } } },
  );
  assert.equal(report, `Added:\n${added(2, 1)}\n\nDashboard: ${url(50)}`);
  const [first, second, ...others] = calls();
  assert.deepEqual(others, []);
  assert.deepEqual([judgedIn(first), judgedIn(second)], [[1, 2], [2]]);
  assert.ok(second?.prompt.includes(`it gives an empty why for ${url(1)}`), second?.prompt);
  assert.ok(!first?.prompt.includes("sent-back"));
  assert.match(recordOf(1), /^- `a\.ts`: wide$/mu);
  assert.deepEqual(triesOn(50), []);
  assert.deepEqual(dashboardWrites(), [
    "post 50 **[ex-deps]** Lock: me",
    "body 50",
    "judge",
    "edit 101",
    "judge",
    "edit 101",
    "body 50",
    "delete 101",
  ]);
});

test("an entry still wrong after the send-back stays stale with its count and its problem, and the others are written", () => {
  setSetting(null);
  setup([plain(1), plain(2), plain(3), dashboardIssue(50)]);
  const turn: Turn = {
    entries: [1, 2, 3].map((n) =>
      entryOf(n, n === 2 ? { files: [{ path: "a`b", kind: "wide" }] } : {}),
    ),
  };
  const problem = 'the file "a`b" cannot be written in a record';
  const left = `Not judged. The next run tries these issues again:\n- ${url(2)}\n  - ${problem}\n\n`;
  assert.equal(reported(turn, turn), `${left}Nothing changed.\n\nDashboard: ${url(50)}`);
  assert.equal(calls().length, 2);
  assert.deepEqual(written(), ["comment 1", "comment 3"]);
  assert.deepEqual(triesOn(50), [[2, 1]]);
  assert.match(bodyOf(50), /^- #2: tried 1 time \(`[0-9a-f]{64}`\)\n {2}- Last try: the file /mu);
  assert.deepEqual(locksOn(50), []);
  reported(turn, turn);
  assert.deepEqual(judgedIn(calls()[0]), [2]);
  assert.deepEqual(triesOn(50), [[2, 2]]);
  run();
  assert.deepEqual(triesOn(50), []);
  assert.ok(!bodyOf(50).includes("Last try"));
});

test("an issue the second answer leaves out keeps its good first entry, and a failed second call keeps the good ones", () => {
  setSetting(null);
  const ring: Turn = { verdicts: { 1: { needs: [2] }, 2: {}, 3: {} } };
  setup([plain(1), plain(2, { blockedBy: [1] }), plain(3), dashboardIssue(50)]);
  stopped("cycle", ring, { leaveOut: [1, 2] });
  setup([plain(1), plain(2), dashboardIssue(50)]);
  const bad = entryOf(2, { needs: [{ number: 99, why: "x" }] });
  const report = reported({ entries: [entryOf(1), bad] }, { exit: 1, stderr: "the model is down" });
  assert.deepEqual(partOf(report, "Not judged"), [
    `- ${url(2)}`,
    "  - the judge failed: exit 1: the model is down",
  ]);
  assert.deepEqual(written(), ["comment 1"]);
});

test("a misspelled section is sent back, and one at the judged commit passes though the working tree lacks it", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50)]);
  writeFileSync(join(work, "README.md"), "nothing of it\n");
  const report = reported(
    { verdicts: { 1: { files: [sectionOf("Instal")] } } },
    { verdicts: { 1: { files: [sectionOf("Install")] } } },
  );
  git("checkout", "-q", "--", "README.md");
  assert.equal(report, `Nothing changed.\n\nDashboard: ${url(50)}`);
  assert.ok(
    calls()[1]?.prompt.includes(
      JSON.stringify('the section "Instal" is not in "README.md" at the judged commit'),
    ),
    calls()[1]?.prompt,
  );
  assert.match(recordOf(1), /^- `README\.md`: section Install$/mu);
});

test("a section of a file or a directory the judged commit does not hold as a file is a problem", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50)]);
  mkdirSync(join(work, "src"), { recursive: true });
  writeFileSync(join(work, "src/a.ts"), "export const a = 1;\n");
  git("add", "src/a.ts");
  git("commit", "-q", "-m", "a source file");
  git("push", "-q", "origin", "main");
  const turn: Turn = {
    verdicts: { 1: { files: [sectionOf("a.ts", "src"), sectionOf("x", "src/new.ts")] } },
  };
  assert.deepEqual(partOf(reported(turn, turn), "Not judged"), [
    `- ${url(1)}`,
    '  - the file "src" has a section and does not exist at the judged commit',
    '  - the file "src/new.ts" has a section and does not exist at the judged commit',
  ]);
});

test("a cycle left after the send-back stops cycle and writes no edge, record or body, and one the second answer breaks is written", () => {
  setSetting(null);
  const ring: Turn = { verdicts: { 1: { needs: [2] } } };
  const issues = [
    plain(1),
    judgedIssue(2, [], [], { blockedBy: [1] }),
    plain(3),
    dashboardIssue(50),
  ];
  setup(issues);
  const message = stopped("cycle", ring, ring);
  assert.ok(message.includes(`\n${url(1)} waits on\n${url(2)} waits on\n${url(1)}`), message);
  assert.deepEqual(calls().map(judgedIn), [[1, 3], [1]]);
  assert.deepEqual(written(), []);
  assert.deepEqual(
    dashboardWrites().filter((line) => line.startsWith("body")),
    ["body 50"],
  );
  assert.deepEqual(triesOn(50), [
    [1, 1],
    [3, 1],
  ]);
  assert.deepEqual(locksOn(50), []);
  setup(issues);
  assert.equal(reported(ring, { verdicts: {} }), `Nothing changed.\n\nDashboard: ${url(50)}`);
  assert.deepEqual(written(), ["comment 1", "comment 3"]);
});

test("a cycle no judged issue is on is not sent back", () => {
  setSetting(null);
  setup([
    judgedIssue(1, [], [], { blockedBy: [2] }),
    judgedIssue(2, [], [], { blockedBy: [1] }),
    plain(3),
  ]);
  stopped("cycle", {});
  assert.equal(calls().length, 1);
  assert.deepEqual(written(), []);
});

test("a judge past its time, one that exits 1 and one with no structured output end ok with every stale issue named, one call and no lock", () => {
  setSetting(null);
  const cases: readonly (readonly [Turn, string, Readonly<Record<string, string>>])[] = [
    [{ sleepMs: 20_000 }, "cut off at its time limit:", { EX_DEPS_JUDGE_MS: "1000" }],
    [{ late: true, sleepMs: 20_000 }, "cut off at its time limit:", { EX_DEPS_JUDGE_MS: "2000" }],
    [{ exit: 1, stderr: "the model is down" }, "exit 1: the model is down", {}],
    [{ late: true, exit: 1, stderr: "lost" }, "exit 1: lost", {}],
    [{ stdout: JSON.stringify({ result: "No answer\nhere" }) }, "No answer here", {}],
  ];
  for (const [turn, said, more] of cases) {
    setup([plain(1), plain(2), judgedIssue(3, [], []), dashboardIssue(50)]);
    judgeTurns(turn);
    const got = deps(more);
    assert.equal(got["status"], "ok");
    const lines = [1, 2].flatMap((n) => [`- ${url(n)}`, `  - the judge failed: ${said}`]);
    assert.equal(
      got["report"],
      `Not judged. The next run tries these issues again:\n${lines.join("\n")}\n\nNothing changed.\n\nDashboard: ${url(50)}`,
    );
    assert.equal(calls().length, 1);
    assert.deepEqual(written(), []);
    assert.deepEqual(locksOn(50), []);
    assert.deepEqual(triesOn(50), [
      [1, 1],
      [2, 1],
    ]);
    assert.ok(bodyOf(50).includes(`\n  - Last try: the judge failed: ${said}\n`), bodyOf(50));
  }
});

test("a failed judge over more stale issues than the dashboard holds problems for ends ok, and both name the failure", () => {
  setSetting(null);
  const numbers = Array.from({ length: 300 }, (_, i) => i + 1);
  setup([...numbers.map((n) => plain(n)), dashboardIssue(900)]);
  const failure = `the judge failed: ${"overloaded ".repeat(20).trim()}`;
  const report = reported({ stdout: JSON.stringify({ result: failure.slice(18) }) });
  assert.ok(
    report.startsWith(
      `Not judged. The next run tries these issues again:\n- ${url(1)}\n  - ${failure}\n`,
    ),
  );
  assert.ok(bodyOf(900).includes("  - Last try: the judge failed: overloaded"));
  assert.match(bodyOf(900), /^The last problem of [0-9]+ more issues is left out\.$/mu);
  assert.deepEqual(
    triesOn(900),
    numbers.map((n) => [n, 1]),
  );
});

test("no problem is sent back with less than a minute of the judge's time left", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  judgeTurns({ leaveOut: [2] });
  const got = deps({ EX_DEPS_JUDGE_MS: "59000" });
  assert.deepEqual(partOf(String(got["report"]), "Not judged"), [
    `- ${url(2)}`,
    "  - the judgement has no entry for it",
  ]);
  assert.equal(calls().length, 1);
  assert.deepEqual(written(), ["comment 1"]);
});

test("the edges of an issue that closed come off also when the judge fails", () => {
  setSetting(null);
  setup([judgedIssue(1, [], []), judgedIssue(2, [], [1]), plain(3), dashboardIssue(50)]);
  const report = reported({ exit: 1, stderr: "down" });
  assert.deepEqual(partOf(report, "Removed"), [removed(2, 1)]);
  assert.deepEqual(blockedBy(2), []);
});

test("the set leaves out decision, ask and dashboard issues and the sub-issues of a project", () => {
  setSetting(null);
  setup([
    plain(1, { blockedBy: [9] }),
    plain(2, { labels: ["decision"] }),
    plain(3, { labels: ["ask"] }),
    plain(4, { labels: ["project"], body: "From: `main`\n\n## Goal\n" }),
    plain(5, { parent: 4 }),
    plain(6, { parent: 1, blockedBy: [3] }),
    plain(8, { labels: ["drive-dashboard"] }),
    plain(9, { labels: ["drive-dashboard", "ask"] }),
    dashboardIssue(50),
    dashboardIssue(51, { labels: ["deps-dashboard", "ask"] }),
  ]);
  const report = run();
  assert.deepEqual(judgedIn(calls()[0]), [1, 4, 6]);
  assert.deepEqual(partOf(report, "Waiting on you"), [`- ${url(6)} waits on ${url(3)}`]);
});

test("a run creates the ask label when it is missing, and not again", () => {
  setSetting(null);
  setup([judgedIssue(1, [], [])], { ask: false });
  run();
  assert.deepEqual(written(), ["label create ask"]);
  clearWrites();
  run();
  assert.deepEqual(written(), []);
});

test("a label exclude-labels names at origin's default branch leaves an issue out, takes its edges off, and holds what it blocks", () => {
  setSetting(null);
  setup([plain(1), plain(2), plain(3)]);
  run({ 2: { needs: [1] } });
  edit(1, { labels: ["idea"], blockedBy: [] });
  edit(3, { blockedBy: [1], labels: ["other"] });
  setSetting(settingsWith("exclude-labels: [idea]"));
  writeFileSync(SETTING, settingsWith("exclude-labels: [other]"));
  const report = run();
  git("checkout", "-q", "--", ".claude/annetaan-settings.md");
  assert.deepEqual(partOf(report, "Removed"), [removed(2, 1, "out of the set")]);
  assert.deepEqual(partOf(report, "Waiting on you"), [`- ${url(3)} waits on ${url(1)}`]);
  assert.deepEqual([blockedBy(2), blockedBy(3)], [[], [1]]);
  setSetting(null);
});

test("a setting that cannot be read stops settings with its problems and writes and locks nothing", () => {
  for (const [line, problem] of [
    [
      "exclude-labels: idea",
      "exclude-labels is not a list of label names, such as [wontfix, idea]",
    ],
    [
      "merge-resolver-files: plugins/a/plugin.json",
      "merge-resolver-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]",
    ],
  ] as const) {
    setSetting(settingsWith(line));
    setup([plain(1)], { ask: false });
    const message = stopped("settings");
    assert.ok(message.endsWith(`\n- .claude/annetaan-settings.md: ${problem}`), message);
    assert.deepEqual([logged(), calls()], [[], []]);
  }
  setSetting(null);
});

test("edges an earlier run drew for conflicts come off with nothing judged, and a person's edge stays", () => {
  setSetting(null);
  setup([
    judgedIssue(1, ["a.ts"], []),
    judgedIssue(2, ["a.ts", "b.ts"], [1]),
    judgedIssue(3, ["b.ts"], [2], { blockedBy: [1, 2] }),
    dashboardIssue(50),
  ]);
  const report = run();
  assert.deepEqual(calls(), []);
  assert.equal(report, `Removed:\n${removed(2, 1)}\n${removed(3, 2)}\n\nDashboard: ${url(50)}`);
  assert.deepEqual([2, 3].map(blockedBy), [[], [1]]);
  assert.ok(
    bodyOf(50).includes(
      "## Likely to conflict\n\n- #1 and #2 both change a.ts\n- #2 and #3 both change b.ts\n",
    ),
    bodyOf(50),
  );
  clearWrites();
  run();
  assert.deepEqual(written(), []);
});

test("the dashboard lists no pair for a file merge-resolver-files settles", () => {
  setSetting(settingsWith("merge-resolver-files: [plugins/*/plugin.json]"));
  const settled = "plugins/a/plugin.json";
  setup([
    judgedIssue(1, [settled, "src/a.ts"], []),
    judgedIssue(2, [settled], []),
    judgedIssue(3, [settled, "src/a.ts"], []),
    dashboardIssue(50),
  ]);
  run();
  assert.ok(
    bodyOf(50).includes("## Likely to conflict\n\n- #1 and #3 both change src/a.ts\n\n## Stale\n"),
    bodyOf(50),
  );
  setSetting(null);
});

test("records with no scopes are judged again, and different sections of the file take its edge off", () => {
  setSetting(null);
  const oldRecord = (issue: FakeIssue, owned: string): FakeComment => ({
    id: issue.number,
    body: [
      "**[ex-deps]** Dependencies",
      `Judged: ${createHash("sha256")
        .update(JSON.stringify([issue.title, issue.body, []]))
        .digest("hex")}`,
      "Files it changes:\n- `README.md`",
      "Needs first:\n- none",
      `Blocked by ex-deps:\n- ${owned}`,
      "Kept off by a person:\n- none\n",
    ].join("\n\n"),
  });
  setup([
    { ...plain(1), comments: [oldRecord(plain(1), "none")] },
    { ...plain(2), blockedBy: [1], comments: [oldRecord(plain(2), "#1")] },
  ]);
  const report = run({
    1: { files: [sectionOf("Install")] },
    2: { files: [sectionOf("Usage")] },
  });
  assert.deepEqual(judgedIn(calls()[0]), [1, 2]);
  assert.deepEqual(partOf(report, "Removed"), [removed(2, 1)]);
  assert.deepEqual(blockedBy(2), []);
  assert.match(recordOf(1), /^- `README\.md`: section Install$/mu);
  assert.match(recordOf(2), /^- `README\.md`: section Usage$/mu);
});

test("flow 3: an edited issue is judged alone, and only its pairs change", () => {
  setSetting(null);
  setup([plain(1), plain(2), plain(3)]);
  run({ 2: { needs: [1] }, 3: { needs: [1] } });
  edit(2, { body: "Body of 2, rewritten." });
  clearWrites();
  const report = run();
  assert.deepEqual(judgedIn(calls()[0]), [2]);
  assert.deepEqual(partOf(report, "Removed"), [removed(2, 1)]);
  assert.deepEqual(written(), ["issue edit 2 --remove-blocked-by 1", "comment edit 2"]);
  assert.deepEqual([blockedBy(2), blockedBy(3)], [[], [1]]);
});

test("flow 4: an edge a person removed stays off until either issue is judged again", () => {
  setSetting(null);
  setup([plain(1), plain(2)]);
  run({ 2: { needs: [1] } });
  edit(2, { blockedBy: [] });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(partOf(run(), "Added"), []);
    assert.match(recordOf(2), /Blocked by ex-deps:\n- none\n\nKept off by a person:\n- #1\n/u);
  }
  edit(1, { body: "Body of 1, rewritten." });
  assert.deepEqual(partOf(run({ 1: { neededBy: [2] } }), "Added"), [added(2, 1)]);
  assert.deepEqual(blockedBy(2), [1]);
});

test("flow 5: an ask issue holds what it blocks, and an issue that only shares files with one of them waits on nothing", () => {
  setSetting(null);
  setup([plain(1, { blockedBy: [9] }), plain(2), plain(3), plain(9, { labels: ["ask"] })]);
  const report = run({ 1: { files: ["a.ts"] }, 2: { needs: [1] }, 3: { files: ["a.ts"] } });
  assert.deepEqual(partOf(report, "Added"), [added(2, 1)]);
  assert.deepEqual(partOf(report, "Waiting on you"), [
    `- ${url(1)} waits on ${url(9)}`,
    `- ${url(2)} waits on ${url(9)}`,
  ]);
  assert.deepEqual([blockedBy(3), blockedBy(9)], [[], []]);
});

test("a need turned round takes the old edge off before it adds the new one", () => {
  setSetting(null);
  setup([plain(1), plain(2)]);
  run({ 2: { needs: [1] } });
  edit(1, { body: "Body of 1, rewritten." });
  clearWrites();
  run({ 1: { needs: [2] } });
  assert.deepEqual([blockedBy(1), blockedBy(2)], [[2], []]);
  assert.deepEqual(written().slice(0, 2), [
    "issue edit 2 --remove-blocked-by 1",
    "issue edit 1 --add-blocked-by 2",
  ]);
});

test("flow 6: a blocker that closes gets no edge and leaves the records", () => {
  setSetting(null);
  setup([plain(1), plain(2)]);
  run({ 2: { needs: [1] } });
  edit(1, { state: "CLOSED" });
  clearWrites();
  assert.match(run(), /^Nothing changed\./u);
  assert.deepEqual(written(), ["comment edit 2"]);
  assert.match(recordOf(2), /Needs first:\n- none\n\nBlocked by ex-deps:\n- none\n/u);
});

test("flow 8: an edge on a parent whose base branch exists is held, and nothing is written to it", () => {
  setSetting(null);
  setup([plain(1), plain(4, { labels: ["project"], body: "From: `main`\n\n## Goal\n" })], {
    refs: ["4"],
  });
  const report = run({ 4: { needs: [1] } });
  assert.deepEqual(partOf(report, "Held back"), [`- add: ${added(4, 1).slice(2)}`]);
  assert.ok(!report.includes("Nothing changed."), report);
  assert.deepEqual(blockedBy(4), []);
  assert.ok(!written().some((line) => line.startsWith("issue edit")), written().join("\n"));
});

test("a run creates the deps-dashboard issue, writes the report into its body after it refreshed its lock, and deletes the lock", () => {
  setSetting(null);
  setup([plain(1), plain(2)]);
  run({ 1: { files: ["a.ts"] }, 2: { files: ["a.ts"], needs: [1] } });
  const created = fakeState().issues.find((i) => i.number === 1001);
  assert.deepEqual([created?.title, created?.labels], ["ex-deps dashboard", ["deps-dashboard"]]);
  assert.match(bodyOf(1001), new RegExp(`^Last run: me, \\S+, at ${headSha()}$`, "mu"));
  const needs = "## Needs\n\n- #2 waits on #1: #2 uses #1\n";
  assert.ok(bodyOf(1001).includes(needs), bodyOf(1001));
  assert.ok(
    bodyOf(1001).includes("## Likely to conflict\n\n- #1 and #2 both change a.ts\n"),
    bodyOf(1001),
  );
  assert.deepEqual(dashboardWrites(), [
    "label deps-dashboard",
    "create 1001",
    "post 1001 **[ex-deps]** Lock: me",
    "body 1001",
    "judge",
    "edit 101",
    "body 1001",
    "delete 101",
  ]);
  run();
  assert.ok(bodyOf(1001).includes(needs), bodyOf(1001));
  assert.deepEqual(locksOn(1001), []);
  assert.deepEqual(
    fakeState()
      .issues.filter((i) => i.labels.includes("deps-dashboard"))
      .map((i) => i.number),
    [1001],
  );
});

test("a run stops locked, naming the holder, when the lock lapses and its URL, while another lock is live, also of the same login, and posts nothing", () => {
  setSetting(null);
  for (const login of ["other", "me"]) {
    setup([plain(1), dashboardIssue(50, { comments: [lockComment(7, login, 60_000)] })]);
    const message = stopped("locked");
    const lapses = new Date(Date.parse(locksOn(50)[0]?.updated_at ?? "") + 10 * 60_000);
    assert.ok(message.includes(`started by ${login}.`), message);
    assert.ok(message.includes(` ${lapses.toISOString()} `), message);
    assert.ok(message.endsWith(` ${url(50)}#issuecomment-7`), message);
    assert.deepEqual([logged(), calls(), bodyOf(50)], [[], [], ""]);
  }
});

test("a run stops locked when a lower live lock shows after it posted, deletes its own and counts no attempt", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50)], { rivals: [lockComment(90, "other", 0)] });
  assert.match(stopped("locked"), /started by other\./u);
  assert.deepEqual(
    locksOn(50).map((c) => c.id),
    [90],
  );
  assert.deepEqual(dashboardWrites(), ["post 50 **[ex-deps]** Lock: me", "delete 101"]);
  assert.equal(bodyOf(50), "");
});

test("a run deletes a lapsed lock comment and takes the lock", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50, { comments: [lockComment(7, "other", 10 * 60_000)] })]);
  run();
  assert.deepEqual(dashboardWrites().slice(0, 2), ["delete 7", "post 50 **[ex-deps]** Lock: me"]);
  assert.deepEqual(locksOn(50), []);
});

test("a lock that lapsed or was overtaken while the judge worked gives lost, with nothing written and the run's own comment gone", () => {
  setSetting(null);
  for (const [turn, message, left] of [
    [{ ageMs: 10 * 60_000 }, /^The lock of this run lapsed\./u, []],
    [{ rival: lockComment(5, "other", 0) }, /^A run started by other holds the lock now\./u, [5]],
  ] as const) {
    for (const turns of [[turn], [{ leaveOut: [2] }, turn]] as const) {
      setup([plain(1), plain(2), dashboardIssue(50)]);
      assert.match(stopped("lost", ...turns), message);
      assert.equal(calls().length, turns.length);
      assert.deepEqual(written(), []);
      assert.deepEqual(dashboardWrites().slice(-2), ["judge", "delete 101"]);
      assert.match(bodyOf(50), /^## Stale$/mu);
      assert.doesNotMatch(bodyOf(50), /^Last run/mu);
      assert.deepEqual(
        locksOn(50).map((c) => c.id),
        left,
      );
    }
  }
});

test("a gh call that fails leaves no lock comment behind", () => {
  setSetting(null);
  for (const failOn of [
    "api --paginate repos/o/r/issues?labels=deps-dashboard",
    "api --paginate repos/o/r/issues/50/comments",
    "api graphql",
    "api -X PATCH repos/o/r/issues/50 ",
    "issue edit",
  ]) {
    setup([plain(1), plain(2), dashboardIssue(50)], { failOn, failAfterPost: true });
    judgeTurns({ verdicts: { 2: { needs: [1] } } });
    const failed = depsRun();
    assert.equal(failed.status, 1, failOn);
    assert.match(failed.stderr, /^deps: .*HTTP 502/mu);
    assert.ok(dashboardWrites().includes("post 50 **[ex-deps]** Lock: me"), failOn);
    assert.deepEqual(locksOn(50), [], failOn);
  }
});

test("a run keeps the lowest open deps-dashboard, reopens a closed one, and closes a duplicate with an ex-deps comment", () => {
  setSetting(null);
  setup([
    judgedIssue(1, [], []),
    dashboardIssue(52, { state: "CLOSED" }),
    dashboardIssue(51, { state: "CLOSED" }),
  ]);
  assert.ok(run().endsWith(`Dashboard: ${url(51)}`));
  assert.equal(fakeState().issues.find((i) => i.number === 51)?.state, "OPEN");
  assert.ok(dashboardWrites().includes("reopen 51"));
  setup([judgedIssue(1, [], []), dashboardIssue(61), dashboardIssue(60)]);
  assert.ok(run().endsWith(`Dashboard: ${url(60)}`));
  assert.equal(fakeState().issues.find((i) => i.number === 61)?.state, "CLOSED");
  assert.ok(
    dashboardWrites().includes("close 61 **[ex-deps]** Closed as a duplicate of #60."),
    dashboardWrites().join("\n"),
  );
});

test("a run goes on with the deps dashboard it just created while the issue list does not show it yet", () => {
  setSetting(null);
  setup([judgedIssue(1, [], [])], { lagging: true });
  assert.ok(run().endsWith(`Dashboard: ${url(1001)}`));
  assert.deepEqual(
    fakeState()
      .issues.filter((i) => i.labels.includes("deps-dashboard"))
      .map((i) => i.number),
    [1001],
  );
});

test("a run counts its attempt before the judge starts, also one that then fails, and judges an issue tried twice all the same", () => {
  setSetting(null);
  setup([plain(1), judgedIssue(2, [], []), dashboardIssue(50)]);
  for (const tries of [1, 2, 3]) {
    stopped("lost", { ageMs: 10 * 60_000 });
    assert.deepEqual(triesOn(50), [[1, tries]]);
  }
  assert.match(bodyOf(50), /^- #1: tried 3 times \(`[0-9a-f]{64}`\), waits on you$/mu);
  run();
  assert.deepEqual(judgedIn(calls()[0]), [1]);
  assert.deepEqual(triesOn(50), []);
  assert.match(bodyOf(50), /^Last run: me, /mu);
});

test("an issue edited again starts at one attempt, and one edited during the run is not written, shows none and is reported", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  stopped("lost", { ageMs: 10 * 60_000 });
  edit(1, { body: "Rewritten." });
  stopped("lost", { ageMs: 10 * 60_000 });
  assert.deepEqual(triesOn(50), [
    [1, 1],
    [2, 2],
  ]);
  const report = reported({ edits: { 2: { body: "Rewritten too." } } });
  assert.deepEqual(partOf(report, "New, or edited"), [`- ${url(2)}`]);
  assert.deepEqual(partOf(report, "Not judged"), []);
  assert.deepEqual(written(), ["comment 1"]);
  assert.deepEqual(triesOn(50), [[2, 0]]);
  assert.ok(!bodyOf(50).includes("Last try"));
});

test("a run counts the attempt of 70 edited issues on a dashboard the last run cut at its limit", () => {
  setSetting(null);
  const numbers = Array.from({ length: 70 }, (_, i) => i + 1);
  setup([...numbers.map((n) => plain(n)), dashboardIssue(900)]);
  run(Object.fromEntries(numbers.map((n) => [n, { files: ["src/shared.ts"] }])));
  assert.match(bodyOf(900), /^- and \d+ more pairs$/mu);
  for (const n of numbers) {
    edit(n, { title: `Issue ${n}, edited` });
  }
  stopped("lost", { ageMs: 10 * 60_000 });
  assert.ok(bodyOf(900).length <= 60_000, String(bodyOf(900).length));
  assert.deepEqual(
    triesOn(900),
    numbers.map((n) => [n, 1]),
  );
});
