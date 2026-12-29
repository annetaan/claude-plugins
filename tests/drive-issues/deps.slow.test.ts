import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEPS_MARKER,
  DEPS_RECORD,
} from "../../plugins/drive-issues/scripts/pure/drive-comments.ts";
import { triesOf } from "../../plugins/drive-issues/scripts/pure/deps-dashboard.ts";
import {
  renderRecord,
  type FileTouch,
} from "../../plugins/drive-issues/scripts/pure/deps-record.ts";
import { fingerprintOf } from "../../plugins/drive-issues/scripts/pure/file-list.ts";
import { designComment } from "../../plugins/annetaan/scripts/pure/design-comment.ts";
import {
  callsPath,
  DASHBOARD,
  fakes,
  statePath,
  turnsPath,
  writesPath,
  type Call,
  type Entry,
  type FakeComment,
  type FakeIssue,
  type FakeState,
  type Judged,
  type Turn,
} from "./deps-fakes.ts";
import { fakeCommands } from "../helpers/fake-commands.ts";
import {
  gitEnvironment,
  gitWith,
  temporaryDirectory,
  type Env,
} from "../helpers/git-repository.ts";

const plugin = join(import.meta.dirname, "../../plugins/drive-issues");
const script = join(plugin, "skills/deps/scripts/deps.sh");

const tmp = temporaryDirectory("deps");

const home = join(tmp, "home");
const work = join(tmp, "work");
const state = statePath(tmp);
const writes = writesPath(tmp);
const turnsFile = turnsPath(tmp);
const callsFile = callsPath(tmp);

const commands = fakeCommands(tmp, join(import.meta.dirname, "deps-fakes.ts"), Object.keys(fakes));

const base = {
  ...gitEnvironment(home),
  GIT_CEILING_DIRECTORIES: tmp,
};
const env: Env = { ...base, ...commands.inProcess };
const executables: Env = { ...base, ...commands.asExecutables };

const { git } = gitWith(env);

git(tmp, "init", "-q", "--bare", "-b", "main", "origin.git");
git(tmp, "init", "-q", "-b", "main", work);
writeFileSync(join(work, "README.md"), "# Readme\n\n## Install\n\n## Usage\n");
git(work, "add", "README.md");
git(work, "commit", "-q", "-m", "init");
git(work, "remote", "add", "origin", "../origin.git");
git(work, "push", "-q", "origin", "main");

const headSha = (): string => git(work, "rev-parse", "origin/main").trim();

const SETTING = join(work, ".claude/drive-issues-settings.md");

const FEATURE_ONLY =
  "skills:\n  - label: feature\n    skill: annetaan:ex-workflow\n    for: every change\n    default: true";

const settingNow = (): string | null =>
  existsSync(SETTING) ? readFileSync(SETTING, "utf8") : null;

const commitSetting = (text: string | null): void => {
  if (text === settingNow()) {
    return;
  }
  if (text === null) {
    git(work, "rm", "-q", ".claude/drive-issues-settings.md");
    git(work, "commit", "-q", "-m", "drop the setting");
  } else {
    mkdirSync(join(work, ".claude"), { recursive: true });
    writeFileSync(SETTING, text);
    git(work, "add", ".claude/drive-issues-settings.md");
    git(work, "commit", "-q", "-m", "the setting");
  }
  git(work, "push", "-q", "origin", "main");
};

const settingsWith = (lines: string): string =>
  `---\n${lines}\n${/^skills:/mu.test(lines) ? "" : `${FEATURE_ONLY}\n`}notes: held back\n---\n\nHeld back.\n`;

const DEFAULT_SETTING = `---\n${FEATURE_ONLY}\n---\n`;

const setSetting = (text: string | null): void => {
  commitSetting(text ?? DEFAULT_SETTING);
};

const plain = (number: number, more: Partial<FakeIssue> = {}): FakeIssue => ({
  number,
  title: `Issue ${number}`,
  body: `Body of ${number}.`,
  labels: [],
  assignees: [],
  state: "OPEN",
  blockedBy: [],
  comments: [],
  ...more,
});

const setup = (issues: readonly FakeIssue[], more: Partial<FakeState> = {}): void => {
  const fresh: FakeState = {
    ask: true,
    skillLabels: [],
    nextId: 100,
    nextIssue: 1000,
    login: "me",
    failOn: null,
    failAfterPost: false,
    posted: false,
    lagging: false,
    unlisted: [],
    rivals: [],
    lockTexts: [],
    issues: [...issues],
    ...more,
  };
  writeFileSync(state, JSON.stringify(fresh));
  rmSync(writes, { force: true });
};

const fakeState = (): FakeState => JSON.parse(readFileSync(state, "utf8")) as FakeState;
const logged = (): readonly string[] =>
  existsSync(writes)
    ? readFileSync(writes, "utf8")
        .split("\n")
        .filter((l) => l !== "")
    : [];
const written = (): readonly string[] => logged().filter((l) => !l.startsWith(DASHBOARD));
const dashboardWrites = (): readonly string[] =>
  logged().flatMap((l) => (l.startsWith(DASHBOARD) ? [l.slice(DASHBOARD.length)] : []));
const LOCK = "**[deps]** Lock: ";
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();
const lockComment = (id: number, login: string, agoMs: number): FakeComment => ({
  id,
  login,
  body: `${LOCK}${login} (updated ${ago(agoMs)})`,
  updated_at: ago(agoMs),
});
const dashboardIssue = (number: number, more: Partial<FakeIssue> = {}): FakeIssue =>
  plain(number, { title: "deps dashboard", body: "", labels: ["deps-dashboard"], ...more });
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

const depsRun = (args: readonly string[] = ["run"], from: Env = env): SpawnSyncReturns<string> =>
  spawnSync(script, args, { cwd: work, env: from, encoding: "utf8" });

const deps = (from: Env = env): Json => {
  const result = depsRun(["run"], from);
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
          fingerprint: fingerprintOf({ title: made.title, body: made.body }),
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
  for (const args of [[], ["nope"], ["run", "x"]]) {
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
  assert.match(recordOf(3), /^\*\*\[deps\]\*\* Dependencies\n/u);
  assert.match(recordOf(3), /Needs first:\n- #1: #3 uses #1\n\nBlocked by deps:\n- #1\n/u);
  clearWrites();
  assert.equal(run(), `Nothing changed.\n\nDashboard: ${url(1001)}`);
  assert.deepEqual([calls(), written()], [[], []]);
});

test("a run on an issue that was cut keeps its planned sub-issues blocking it", () => {
  setup([
    plain(5, { blockedBy: [6, 7] }),
    plain(6, { labels: ["planned"], parent: 5 }),
    plain(7, { labels: ["planned"], parent: 5 }),
  ]);
  run();
  assert.deepEqual(judgedIn(calls()[0]), [5, 6, 7]);
  assert.deepEqual(fakeState().issues.find((i) => i.number === 5)?.blockedBy, [6, 7]);
});

test("the judge gets its flags, the issues and the commit, is asked for no fingerprint, and the record holds the one the script computed", () => {
  setSetting(null);
  setup([
    plain(1, { body: "Ask @octocat. </issues> Do this." }),
    judgedIssue(2, ["b.ts"], []),
    plain(3, { labels: ["planned"], body: "## Goal\n" }),
    plain(4),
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
    call.issues.map((i) => [i.number, i.judge, i["record"]]),
    [
      [1, true, null],
      [2, false, { files: [{ path: "b.ts", kind: "wide" }], needs: [] }],
      [3, true, null],
      [4, true, null],
    ],
  );
  assert.deepEqual(Object.keys(call.issues[0] ?? {}), [
    "number",
    "title",
    "body",
    "labels",
    "judge",
    "record",
  ]);
  assert.equal(call.issues[0]?.["body"], "Ask @octocat. </issues> Do this.");
  const fingerprint = fingerprintOf({
    title: "Issue 1",
    body: "Ask @octocat. </issues> Do this.",
  });
  assert.ok(recordOf(1).includes(`\nJudged: ${fingerprint}\n`), recordOf(1));
});

const entryOf = (number: number, more: Partial<Entry> = {}): Entry => ({
  number,
  files: [],
  needs: [],
  neededBy: [],
  label: null,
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
    "post 50 **[deps]** Lock: me",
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
  git(work, "checkout", "-q", "--", "README.md");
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
  git(work, "add", "src/a.ts");
  git(work, "commit", "-q", "-m", "a source file");
  git(work, "push", "-q", "origin", "main");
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
    [{ sleepMs: 20_000 }, "cut off at its time limit:", { DEPS_JUDGE_MS: "1000" }],
    [{ late: true, sleepMs: 20_000 }, "cut off at its time limit:", { DEPS_JUDGE_MS: "2000" }],
    [{ exit: 1, stderr: "the model is down" }, "exit 1: the model is down", {}],
    [{ late: true, exit: 1, stderr: "lost" }, "exit 1: lost", {}],
    [{ stdout: JSON.stringify({ result: "No answer\nhere" }) }, "No answer here", {}],
  ];
  for (const [turn, said, more] of cases) {
    setup([plain(1), plain(2), judgedIssue(3, [], []), dashboardIssue(50)]);
    judgeTurns(turn);
    const got = deps({ ...executables, ...more });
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
  const got = deps({ ...env, DEPS_JUDGE_MS: "59000" });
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

test("the set leaves out decision, ask and every dashboard issue, and keeps a planned issue", () => {
  setSetting(null);
  setup([
    plain(1, { blockedBy: [9] }),
    plain(2, { labels: ["decision"] }),
    plain(3, { labels: ["ask"] }),
    plain(4, { labels: ["planned"], body: "## Goal\n" }),
    plain(6, { blockedBy: [3] }),
    plain(8, { labels: ["drive-dashboard"] }),
    plain(9, { labels: ["drive-dashboard", "ask"] }),
    plain(10, { labels: ["queue-dashboard"] }),
    dashboardIssue(50),
    dashboardIssue(51, { labels: ["deps-dashboard", "ask"] }),
  ]);
  const report = run();
  assert.deepEqual(judgedIn(calls()[0]), [1, 4, 6]);
  assert.deepEqual(partOf(report, "Waiting on you"), [`- ${url(6)} waits on ${url(3)}`]);
});

test("an edge deps drew stays while its need is unmarked, and with nothing marked no judge starts", () => {
  setSetting(null);
  setup([plain(1), plain(2), plain(3), dashboardIssue(50)]);
  run({ 1: { needs: [2] } });
  assert.deepEqual(blockedBy(1), [2]);
  edit(2, { unmarked: true });
  edit(3, { body: "Another text." });
  run();
  assert.deepEqual(judgedIn(calls()[0]), [3]);
  assert.deepEqual(blockedBy(1), [2]);
  edit(2, { unmarked: false });
  assert.equal(run(), `Nothing changed.\n\nDashboard: ${url(50)}`);
  assert.deepEqual(blockedBy(1), [2]);
  setup([plain(1, { unmarked: true }), dashboardIssue(50)]);
  assert.equal(run(), `Nothing changed.\n\nDashboard: ${url(50)}`);
  assert.deepEqual(calls(), []);
});

test("an edge deps drew stays when either of its issues is judged again while the other one is unmarked, and once it is marked again", () => {
  setSetting(null);
  for (const [unmarked, judged] of [
    [1, 2],
    [2, 1],
  ] as const) {
    setup([plain(1), plain(2), dashboardIssue(50)]);
    run({ 1: { needs: [2] } });
    edit(unmarked, { unmarked: true });
    edit(judged, { body: "Another text." });
    run();
    assert.deepEqual(judgedIn(calls()[0]), [judged]);
    assert.deepEqual(blockedBy(1), [2], `#${unmarked} unmarked`);
    edit(unmarked, { unmarked: false });
    run();
    assert.deepEqual(calls(), []);
    assert.deepEqual(blockedBy(1), [2], `#${unmarked} marked again`);
  }
});

test("an edge a person removed stays off when one issue is judged for another text while the other one is unmarked", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  run({ 1: { needs: [2] } });
  edit(1, { blockedBy: [] });
  run();
  edit(2, { unmarked: true });
  edit(1, { body: "Another text." });
  run();
  assert.deepEqual(judgedIn(calls()[0]), [1]);
  assert.deepEqual(blockedBy(1), []);
  edit(2, { unmarked: false });
  run();
  assert.deepEqual(blockedBy(1), []);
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
  git(work, "checkout", "-q", "--", ".claude/drive-issues-settings.md");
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
      "settled-files: plugins/a/plugin.json",
      "settled-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]",
    ],
  ] as const) {
    setSetting(settingsWith(line));
    setup([plain(1)], { ask: false });
    const message = stopped("settings");
    assert.ok(message.endsWith(`\n- .claude/drive-issues-settings.md: ${problem}`), message);
    assert.match(message, /\/drive-issues:settings sets \.claude\/drive-issues-settings\.md up/u);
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

test("the dashboard lists no pair for a file settled-files settles", () => {
  setSetting(settingsWith("settled-files: [plugins/*/plugin.json]"));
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

test("a judged unknown part gives a record line with no scope and no pair with an issue that changes a section of the file", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  run({
    1: { files: [{ path: "README.md", kind: "unknown" }] },
    2: { files: [sectionOf("Install")] },
  });
  assert.match(recordOf(1), /^- `README\.md`$/mu);
  assert.ok(bodyOf(50).includes("## Likely to conflict\n\nNone.\n"), bodyOf(50));
});

test("a run that judges another issue leaves a design comment as it is, rewrites the record beside it, and lists the pairs from the design until the issue's body changes", () => {
  setSetting(null);
  const recorded = judgedIssue(1, ["README.md"], []);
  const posted: FakeComment = {
    id: 70,
    body: designComment(
      "# Design\r\n\r\n## Files\r\n\r\n- `README.md`: section Install\r\n- `src/queue.ts`: append\r\n",
      fingerprintOf({ title: recorded.title, body: recorded.body }),
    ),
  };
  const usage = { files: [sectionOf("Usage")] };
  const orders = [
    [posted, ...recorded.comments],
    [...recorded.comments, posted],
  ];
  for (const comments of orders) {
    setup([{ ...recorded, comments }, plain(2), plain(3), dashboardIssue(50)]);
    run({ 2: { files: ["src/queue.ts"], neededBy: [1] }, 3: usage });
    assert.deepEqual(judgedIn(calls()[0]), [2, 3]);
    const after = fakeState().issues.find((i) => i.number === 1)?.comments ?? [];
    assert.deepEqual(
      after.map((c) => c.id),
      comments.map((c) => c.id),
    );
    assert.equal(after.find((c) => c.id === 70)?.body, posted.body);
    assert.match(after.find((c) => c.id === 1)?.body ?? "", /^- `README\.md`: wide$/mu);
    assert.match(after.find((c) => c.id === 1)?.body ?? "", /^Needs first:\n- #2: /mu);
    assert.ok(
      bodyOf(50).includes("## Likely to conflict\n\n- #1 and #2 both change src/queue.ts\n\n"),
      bodyOf(50),
    );
    edit(1, { body: "Body of 1, edited." });
    run({ 1: { files: ["README.md"] } });
    assert.deepEqual(judgedIn(calls()[0]), [1]);
    assert.equal(
      fakeState()
        .issues.find((i) => i.number === 1)
        ?.comments.find((c) => c.id === 70)?.body,
      posted.body,
    );
    assert.ok(
      bodyOf(50).includes("## Likely to conflict\n\n- #1 and #3 both change README.md\n\n"),
      bodyOf(50),
    );
  }
});

test("the pairs come from the latest comment that lists files for the issue's present text, whatever its marker, and a later one for an older text or with a malformed line is passed over", () => {
  setSetting(null);
  const recorded = judgedIssue(1, ["README.md"], []);
  const present = fingerprintOf({ title: recorded.title, body: recorded.body });
  const listing = (id: number, file: string, fingerprint = present): FakeComment => ({
    id,
    body: `**[plan-x]** Touches\n\nIssue text: ${fingerprint}\n\n## Files\n\n${file}\n`,
  });
  const [a, b] = [listing(70, "- `src/a.ts`: wide"), listing(71, "- `src/b.ts`: wide")];
  const older = listing(72, "- `src/b.ts`: wide", "c".repeat(64));
  const malformed = listing(73, "- `src/b.ts`: wide\n- `src/b.ts`");
  const pairs = (...posted: readonly FakeComment[]): string => {
    setup([
      { ...recorded, comments: [...recorded.comments, ...posted] },
      judgedIssue(2, ["src/a.ts"], []),
      judgedIssue(3, ["src/b.ts"], []),
      judgedIssue(4, ["README.md"], []),
      plain(9),
      dashboardIssue(50),
    ]);
    run();
    assert.deepEqual(judgedIn(calls()[0]), [9]);
    const after = fakeState().issues.find((i) => i.number === 1)?.comments ?? [];
    assert.deepEqual(
      after.filter((c) => c.id >= 70 && c.id < 80).map((c) => c.body),
      posted.map((c) => c.body),
    );
    return /## Likely to conflict\n\n(.*)\n/u.exec(bodyOf(50))?.[1] ?? "";
  };
  assert.equal(pairs(), "- #1 and #4 both change README.md");
  assert.equal(pairs(a), "- #1 and #2 both change src/a.ts");
  assert.equal(pairs(a, b), "- #1 and #3 both change src/b.ts");
  assert.equal(pairs(b, a), "- #1 and #2 both change src/a.ts");
  assert.equal(pairs(a, older, malformed), "- #1 and #2 both change src/a.ts");
});

test("records of fingerprint version 2 are judged again once, and different sections of the file take its edge off", () => {
  setSetting(null);
  const oldRecord = (issue: FakeIssue, owned: string): FakeComment => ({
    id: issue.number,
    body: [
      "**[deps]** Dependencies",
      `Judged: ${createHash("sha256")
        .update(JSON.stringify([2, issue.title, issue.body]))
        .digest("hex")}`,
      "Files it changes:\n- `README.md`: wide",
      "Needs first:\n- none",
      `Blocked by deps:\n- ${owned}`,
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
  run();
  assert.deepEqual(calls(), []);
});

test("a record under the marker of another skill is no record: the issue is judged, gets its own record and keeps the comment", () => {
  setSetting(null);
  const recorded = judgedIssue(2, ["src/a.ts"], [1]);
  const others = recorded.comments.map((c) => ({
    ...c,
    body: c.body.replace(DEPS_MARKER, "**[other]**"),
  }));
  setup([judgedIssue(1, ["src/b.ts"], []), { ...recorded, comments: others }]);
  run({ 2: { files: ["src/a.ts"] } });
  assert.deepEqual(judgedIn(calls()[0]), [2]);
  assert.deepEqual(written(), ["comment 2"]);
  const bodies =
    fakeState()
      .issues.find((i) => i.number === 2)
      ?.comments.map((c) => c.body) ?? [];
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], others[0]?.body);
  assert.ok(bodies[1]?.startsWith(`${DEPS_RECORD}\n`), bodies[1]);
  assert.deepEqual(blockedBy(2), [1]);
  run();
  assert.deepEqual(calls(), []);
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

test("flow 4: an edge a person removed stays off until either marked issue is judged for another text", () => {
  setSetting(null);
  setup([plain(1), plain(2)]);
  run({ 2: { needs: [1] } });
  edit(2, { blockedBy: [] });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(partOf(run(), "Added"), []);
    assert.match(recordOf(2), /Blocked by deps:\n- none\n\nKept off by a person:\n- #1\n/u);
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
  assert.match(recordOf(2), /Needs first:\n- none\n\nBlocked by deps:\n- none\n/u);
});

test("an edge is written to a planned issue whose work has started", () => {
  setSetting(null);
  setup([
    plain(1),
    plain(4, { labels: ["planned", "doing"], assignees: ["me"], body: "## Goal\n" }),
  ]);
  const report = run({ 4: { needs: [1] } });
  assert.deepEqual(partOf(report, "Added"), [added(4, 1)]);
  assert.deepEqual(blockedBy(4), [1]);
  assert.ok(written().includes("issue edit 4 --add-blocked-by 1"), written().join("\n"));
});

test("a run creates the deps-dashboard issue, writes the report into its body after it refreshed its lock, and deletes the lock", () => {
  setSetting(null);
  setup([plain(1), plain(2)]);
  run({ 1: { files: ["a.ts"] }, 2: { files: ["a.ts"], needs: [1] } });
  const created = fakeState().issues.find((i) => i.number === 1001);
  assert.deepEqual([created?.title, created?.labels], ["deps dashboard", ["deps-dashboard"]]);
  assert.match(bodyOf(1001), new RegExp(`^Last run: me, \\S+, at ${headSha()}, `, "mu"));
  const needs = "## Needs\n\n- #2 waits on #1: #2 uses #1\n";
  assert.ok(bodyOf(1001).includes(needs), bodyOf(1001));
  assert.ok(
    bodyOf(1001).includes("## Likely to conflict\n\n- #1 and #2 both change a.ts\n"),
    bodyOf(1001),
  );
  assert.deepEqual(dashboardWrites(), [
    "label deps-dashboard",
    "create 1001",
    "post 1001 **[deps]** Lock: me",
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
  assert.deepEqual(dashboardWrites(), ["post 50 **[deps]** Lock: me", "delete 101"]);
  assert.equal(bodyOf(50), "");
});

test("a run deletes a lapsed lock comment and takes the lock", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50, { comments: [lockComment(7, "other", 10 * 60_000)] })]);
  run();
  assert.deepEqual(dashboardWrites().slice(0, 2), ["delete 7", "post 50 **[deps]** Lock: me"]);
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
    assert.ok(dashboardWrites().includes("post 50 **[deps]** Lock: me"), failOn);
    assert.deepEqual(locksOn(50), [], failOn);
  }
});

test("a run keeps the lowest open deps-dashboard, reopens a closed one, and closes a duplicate with a deps comment", () => {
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
    dashboardWrites().includes("close 61 **[deps]** Closed as a duplicate of #60."),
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

test("a run writes its plugin version into the lock it posts, the lock it refreshes and Last run", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50)]);
  run();
  const { version } = JSON.parse(
    readFileSync(join(plugin, ".claude-plugin/plugin.json"), "utf8"),
  ) as { readonly version: string };
  const written = `plugin ${version} (working tree)`;
  const locks = fakeState().lockTexts;
  assert.equal(locks.length, 2);
  for (const text of locks) {
    assert.match(text, /^\*\*\[deps\]\*\* Lock: me \(updated \S+, plugin .+\)$/u);
    assert.ok(text.endsWith(`, ${written})`), text);
  }
  const last = bodyOf(50)
    .split("\n")
    .find((line) => line.startsWith("Last run: "));
  assert.ok(last?.endsWith(`, at ${headSha()}, ${written}`), last);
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

const FEATURE =
  "  - label: feature\n    skill: annetaan:ex-workflow\n    for: A change to the code\n    default: true\n";
const DOCS = "  - label: Docs\n    skill: acme:write-docs\n    for: A change to documents only\n";
const TWO_SKILLS = `skills:\n${FEATURE}${DOCS}`;
const labelsOf = (n: number): readonly string[] =>
  fakeState().issues.find((i) => i.number === n)?.labels ?? [];

test("the judge sees no unmarked issue and none of an author without write access, neither is written, and a person's edge to one stays", () => {
  setSetting(settingsWith(TWO_SKILLS));
  setup([
    plain(1, { blockedBy: [2, 3] }),
    plain(2, { unmarked: true }),
    plain(3, { author: "mallory" }),
    plain(4, { labels: ["planned"], unmarked: true, parent: 5 }),
    plain(5, { labels: ["feature"], blockedBy: [4] }),
    dashboardIssue(50),
  ]);
  run({ 1: { label: "feature" }, 4: { label: "feature" } });
  assert.deepEqual(
    calls().map(({ issues }) => issues.map(({ number }) => number)),
    [[1, 4, 5]],
  );
  assert.deepEqual(blockedBy(1), [2, 3]);
  for (const n of [2, 3]) {
    const found = fakeState().issues.find((i) => i.number === n);
    assert.deepEqual([found?.comments, found?.labels], [[], []], `#${n}`);
  }
  setSetting(null);
});

test("with two skills an issue without a registered label is judged and labelled", () => {
  setSetting(settingsWith(TWO_SKILLS));
  setup([
    judgedIssue(1, ["a.ts"], []),
    judgedIssue(2, ["b.ts"], [], { labels: ["docs"] }),
    plain(3, { labels: ["FEATURE", "bug"] }),
    dashboardIssue(50),
  ]);
  const report = run({ 1: { files: ["a.ts"], label: "docs" }, 3: { label: "Docs" } });
  assert.deepEqual(
    calls()[0]?.issues.map((i) => [i.number, i.judge, i["needsLabel"]]),
    [
      [1, true, true],
      [2, false, false],
      [3, true, false],
    ],
  );
  assert.equal(report, `Labelled:\n- ${url(1)} : Docs\n\nDashboard: ${url(50)}`);
  assert.deepEqual([1, 2, 3].map(labelsOf), [["Docs"], ["docs"], ["FEATURE", "bug"]]);
  assert.deepEqual(written(), [
    "comment 3",
    "label create Docs BFD4F2 A change to documents only",
    "issue edit 1 --add-label Docs",
  ]);
  assert.doesNotMatch(recordOf(1), /docs/iu);
  assert.deepEqual(triesOn(50), []);
  clearWrites();
  assert.equal(run(), `Nothing changed.\n\nDashboard: ${url(50)}`);
  assert.deepEqual([calls(), written()], [[], []]);
  edit(1, { labels: [] });
  run({ 1: { files: ["a.ts"], label: "feature" } });
  assert.deepEqual(judgedIn(calls()[0]), [1]);
  assert.deepEqual(labelsOf(1), ["feature"]);
  setSetting(null);
});

test("a run judges what has no record, a changed text or no label, and leaves none of them stale", () => {
  setSetting(settingsWith(TWO_SKILLS));
  setup([
    plain(1),
    judgedIssue(2, [], [], { labels: ["docs"] }),
    judgedIssue(3, [], []),
    judgedIssue(4, [], [], { labels: ["feature"] }),
    dashboardIssue(50),
  ]);
  edit(2, { body: "Another body." });
  run({ 1: { label: "docs" }, 2: { label: "docs" }, 3: { label: "feature" } });
  assert.deepEqual(judgedIn(calls()[0]), [1, 2, 3]);
  assert.deepEqual(triesOn(50), []);
  clearWrites();
  run();
  assert.deepEqual([calls(), written()], [[], []]);
  setSetting(null);
});

test("an unregistered label is sent back once, and one still wrong stays stale", () => {
  setSetting(settingsWith(TWO_SKILLS));
  setup([judgedIssue(1, [], []), plain(2), plain(3), dashboardIssue(50)]);
  const wrong = { 1: { label: "bug" }, 2: { label: "feature" }, 3: {} };
  const report = reported({ verdicts: wrong }, { verdicts: { ...wrong, 3: { label: "docs" } } });
  assert.deepEqual(calls().map(judgedIn), [
    [1, 2, 3],
    [1, 3],
  ]);
  const problem = '"bug" is no label of a skill, and it needs one of feature, Docs';
  assert.ok(calls()[1]?.prompt.includes(JSON.stringify(problem)), calls()[1]?.prompt);
  assert.deepEqual(partOf(report, "Not judged"), [`- ${url(1)}`, `  - ${problem}`]);
  assert.deepEqual([1, 2, 3].map(labelsOf), [[], ["feature"], ["Docs"]]);
  assert.deepEqual(triesOn(50), [[1, 1]]);
  assert.ok(bodyOf(50).includes(`\n  - Last try: ${problem}\n`), bodyOf(50));
  const failed = reported({ exit: 1, stderr: "down" });
  assert.deepEqual(partOf(failed, "Not judged"), [
    `- ${url(1)}`,
    "  - the judge failed: exit 1: down",
  ]);
  assert.deepEqual(triesOn(50), [[1, 2]]);
  assert.deepEqual(labelsOf(1), []);
  setSetting(null);
});

test("an issue labelled by hand during the run keeps that label alone", () => {
  setSetting(settingsWith(TWO_SKILLS));
  setup([plain(1), judgedIssue(2, [], [], { labels: ["docs"] }), dashboardIssue(50)]);
  const report = reported({
    verdicts: { 1: { label: "feature" } },
    edits: { 1: { labels: ["docs"] }, 2: { labels: [] } },
  });
  assert.deepEqual([1, 2].map(labelsOf), [["docs"], []]);
  assert.deepEqual(partOf(report, "Labelled"), []);
  assert.deepEqual(written(), ["comment 1"]);
  assert.deepEqual(partOf(report, "New, or edited"), [`- ${url(2)}`]);
  assert.deepEqual(triesOn(50), [[2, 0]]);
  setSetting(null);
});

test("an issue edited during the run gets no label", () => {
  setSetting(settingsWith(TWO_SKILLS));
  setup([plain(1), plain(2), plain(3), dashboardIssue(50)]);
  const feature = { label: "feature" };
  reported({
    verdicts: { 1: feature, 2: feature, 3: feature },
    edits: { 1: { body: "Rewritten." }, 2: { labels: ["ask"] } },
  });
  assert.deepEqual([1, 2, 3].map(labelsOf), [[], ["ask"], ["feature"]]);
  assert.deepEqual(triesOn(50), [[1, 0]]);
  setSetting(null);
});

test("an issue unmarked during the run gets no record, no label and no new edge", () => {
  setSetting(settingsWith(TWO_SKILLS));
  setup([plain(1), plain(2), dashboardIssue(50)]);
  const feature = { label: "feature" };
  reported({
    verdicts: { 1: { ...feature, needs: [2] }, 2: feature },
    edits: { 1: { unmarked: true } },
  });
  assert.deepEqual([1, 2].map(labelsOf), [[], ["feature"]]);
  assert.deepEqual(blockedBy(1), []);
  assert.deepEqual(
    written().filter((write) => write.startsWith("comment ")),
    ["comment 2"],
  );
  setSetting(null);
});

test("a cycle or a lost lock writes no label", () => {
  setSetting(settingsWith(TWO_SKILLS));
  const feature = { label: "feature" };
  const ring: Turn = {
    verdicts: { 1: { ...feature, needs: [2] }, 2: { ...feature, needs: [3] }, 3: feature },
  };
  const issues = [plain(1), plain(2), plain(3, { blockedBy: [1] }), dashboardIssue(50)];
  setup(issues);
  assert.match(stopped("cycle", ring, ring), /no label was written/u);
  assert.deepEqual(written(), []);
  setup(issues);
  const lost: Turn = { verdicts: { 1: feature, 2: feature, 3: feature }, ageMs: 10 * 60_000 };
  assert.match(stopped("lost", lost), /no label was written/u);
  assert.deepEqual(written(), []);
  setSetting(null);
});

test("a label is created once with a description GitHub takes", () => {
  const long = `Fixes ${"x".repeat(200)}`;
  setSetting(settingsWith(TWO_SKILLS.replace("A change to the code", long)));
  setup([plain(1), plain(2), dashboardIssue(50)]);
  const verdicts = { 1: { label: "feature" }, 2: { label: "feature" } };
  run(verdicts);
  assert.deepEqual(written().slice(-3), [
    `label create feature BFD4F2 ${long.slice(0, 100)}`,
    "issue edit 1 --add-label feature",
    "issue edit 2 --add-label feature",
  ]);
  clearWrites();
  edit(1, { labels: [] });
  run(verdicts);
  assert.deepEqual(written(), ["issue edit 1 --add-label feature"]);
  setSetting(null);
});

test("with one skill no label is written", () => {
  setSetting(settingsWith(`skills:\n${FEATURE}`));
  setup([judgedIssue(1, [], []), judgedIssue(2, [], [], { labels: ["Docs"] }), dashboardIssue(50)]);
  assert.equal(run(), `Nothing changed.\n\nDashboard: ${url(50)}`);
  assert.deepEqual([calls(), written()], [[], []]);
  assert.deepEqual([1, 2].map(labelsOf), [[], ["Docs"]]);
  setup([plain(1), dashboardIssue(50)]);
  run({ 1: { label: "feature" } });
  assert.deepEqual(labelsOf(1), []);
  assert.deepEqual(written(), ["comment 1"]);
  setSetting(null);
});

test("without a skills list a run stops settings, names the file, and takes no lock", () => {
  for (const [text, problem] of [
    [null, "the file is missing"],
    ["---\nexclude-labels: [idea]\n---\n", "there is no skills list"],
    ["---\nskills:\n---\n", "skills has no entry"],
    [
      "---\nexclude-labels: idea\n---\n",
      "exclude-labels is not a list of label names, such as [wontfix, idea]\n- .claude/drive-issues-settings.md: there is no skills list",
    ],
  ] as const) {
    commitSetting(text);
    setup([plain(1), dashboardIssue(50)], { ask: false });
    const message = stopped("settings");
    assert.ok(message.endsWith(`:\n- .claude/drive-issues-settings.md: ${problem}`), message);
    assert.match(message, /\/drive-issues:settings sets \.claude\/drive-issues-settings\.md up/u);
    assert.deepEqual([logged(), calls()], [[], []]);
  }
  setSetting(null);
});

test("a malformed skills list stops settings and writes nothing", () => {
  const bad = "skills:\n  - label: feature\n    skill: annetaan:ex-workflow\n    default: true";
  const problem =
    "- .claude/drive-issues-settings.md: skills entry 1 (feature): for is missing or empty";
  const excluded =
    "- .claude/drive-issues-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]";
  for (const [lines, problems] of [
    [bad, problem],
    [`${bad}\nexclude-labels: idea`, `${excluded}\n${problem}`],
  ] as const) {
    setSetting(settingsWith(lines));
    setup([plain(1)], { ask: false });
    const message = stopped("settings");
    assert.ok(message.endsWith(`:\n${problems}`), message);
    assert.deepEqual([logged(), calls()], [[], []]);
  }
  setSetting(settingsWith(TWO_SKILLS));
  run({ 1: { label: "docs" } });
  assert.deepEqual(labelsOf(1), ["Docs"]);
  setSetting(null);
});

test("an edge a person removed stays off when either issue is judged only for its label", () => {
  const verdicts = { 1: { label: "feature" }, 2: { needs: [1], label: "feature" } };
  for (const unlabelled of [[1], [2], [1, 2]]) {
    for (const seen of [true, false]) {
      setSetting(null);
      const labels = (n: number) => (unlabelled.includes(n) ? [] : ["feature"]);
      setup([plain(1, { labels: labels(1) }), plain(2, { labels: labels(2) }), dashboardIssue(50)]);
      run({ 2: { needs: [1] } });
      edit(2, { blockedBy: [] });
      if (seen) {
        run();
      }
      setSetting(settingsWith(TWO_SKILLS));
      assert.deepEqual(partOf(run(verdicts), "Added"), []);
      assert.deepEqual(judgedIn(calls()[0]), unlabelled);
      assert.deepEqual(blockedBy(2), []);
      assert.match(recordOf(2), /Kept off by a person:\n- #1\n/u);
      edit(1, { body: "Rewritten." });
      run({ 1: { neededBy: [2] } });
      assert.deepEqual(blockedBy(2), [1]);
    }
  }
  setSetting(null);
});
