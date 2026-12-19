import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const out = join(tmp, "out");
for (const dir of [home, bin, fake]) {
  mkdirSync(dir, { recursive: true });
}
const state = join(fake, "state.json");
const writes = join(fake, "writes.log");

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
writeFileSync(join(work, "README.md"), "readme\n");
git("add", "README.md");
git("commit", "-q", "-m", "init");
git("remote", "add", "origin", "../origin.git");
git("push", "-q", "origin", "main");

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
  rmSync(out, { recursive: true, force: true });
};

const fakeState = (): Fake => JSON.parse(readFileSync(state, "utf8")) as Fake;
const setFake = (more: Partial<Fake>): void => {
  writeFileSync(state, JSON.stringify({ ...fakeState(), ...more }));
};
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

const depsRun = (command: string): SpawnSyncReturns<string> => {
  if (command === "read") {
    rmSync(out, { recursive: true, force: true });
  }
  return spawnSync(script, [command, "--out", out], { cwd: work, env, encoding: "utf8" });
};

const deps = (command: string): Json => {
  const result = depsRun(command);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Json;
};

type Judged = {
  files?: readonly (string | FileTouch)[];
  needs?: readonly number[];
  neededBy?: readonly number[];
};

const judge = (verdicts: Readonly<Record<number, Judged>>): void => {
  const read = JSON.parse(readFileSync(join(out, "issues.json"), "utf8")) as {
    issues: { number: number; fingerprint: string; stale: boolean }[];
  };
  const issues = read.issues
    .filter((i) => i.stale)
    .map((i) => {
      const v = verdicts[i.number] ?? {};
      return {
        number: i.number,
        fingerprint: i.fingerprint,
        files: (v.files ?? []).map((file) =>
          typeof file === "string" ? { path: file, kind: "wide" } : file,
        ),
        needs: (v.needs ?? []).map((number) => ({ number, why: `#${i.number} uses #${number}` })),
        neededBy: (v.neededBy ?? []).map((number) => ({
          number,
          why: `#${number} uses #${i.number}`,
        })),
      };
    });
  writeFileSync(join(out, "judgement.json"), JSON.stringify({ issues }));
};

const run = (verdicts: Readonly<Record<number, Judged>>): Json => {
  deps("read");
  judge(verdicts);
  return deps("apply");
};

const blockedBy = (n: number): readonly number[] =>
  fakeState().issues.find((i) => i.number === n)?.blockedBy ?? [];

const recordOf = (n: number): string =>
  fakeState()
    .issues.find((i) => i.number === n)
    ?.comments.at(-1)?.body ?? "";

const pairsOf = (value: unknown): readonly (readonly [number, number])[] =>
  (value as readonly { blocked: number; by: number }[]).map((e) => [e.blocked, e.by] as const);

test("read leaves decision issues, ask issues and sub-issues of a project out of the set", () => {
  setSetting(null);
  setup([
    plain(1),
    plain(2, { labels: ["decision"] }),
    plain(3, { labels: ["ask"] }),
    plain(4, { labels: ["project"], body: "From: `main`\n\n## Goal\n" }),
    plain(5, { parent: 4 }),
    plain(6, { parent: 1 }),
  ]);
  const read = deps("read");
  assert.deepEqual([read["set"], read["stale"], read["excludeLabels"]], [[1, 4, 6], [1, 4, 6], []]);
  const file = JSON.parse(readFileSync(String(read["file"]), "utf8")) as {
    issues: { number: number; project: boolean; subIssues: { number: number }[] }[];
  };
  assert.deepEqual(
    file.issues.map((i) => [i.number, i.project, i.subIssues.map((s) => s.number)]),
    [
      [1, false, []],
      [4, true, [5]],
      [6, false, []],
    ],
  );
  assert.deepEqual(written(), []);
});

test("read leaves a drive-dashboard issue out of the set, also with ask", () => {
  setSetting(null);
  setup([
    plain(1),
    plain(2, { assignees: ["alice"] }),
    plain(3, { labels: ["drive-dashboard"] }),
    plain(4, { labels: ["drive-dashboard", "ask"] }),
  ]);
  const read = deps("read");
  assert.deepEqual(read["set"], [1, 2]);
});

test("apply lists no issue blocked by a drive-dashboard issue labelled ask as waiting on you", () => {
  setSetting(null);
  setup([
    plain(1, { blockedBy: [4] }),
    plain(2, { blockedBy: [5] }),
    plain(4, { labels: ["drive-dashboard", "ask"] }),
    plain(5, { labels: ["ask"] }),
  ]);
  const applied = run({ 1: {}, 2: {} });
  assert.deepEqual(applied["waitsOnYou"], [{ number: 2, holds: [5] }]);
});

test("read creates the ask label when it is missing, and not again", () => {
  setup([plain(1)], { ask: false });
  deps("read");
  assert.deepEqual(written(), ["label create ask"]);
  clearWrites();
  deps("read");
  assert.deepEqual(written(), []);
});

test("read leaves an issue with a label exclude-labels in .claude/annetaan-settings.md excludes out of the set, reading the file at origin's default branch", () => {
  setSetting(settingsWith("exclude-labels: [idea]"));
  writeFileSync(SETTING, settingsWith("exclude-labels: [other]"));
  setup([plain(1), plain(2, { labels: ["idea"] }), plain(3, { labels: ["other"] })]);
  const read = deps("read");
  assert.deepEqual([read["set"], read["excludeLabels"]], [[1, 3], ["idea"]]);
  git("checkout", "-q", "--", ".claude/annetaan-settings.md");
  setSetting(null);
});

test("a malformed exclude-labels in .claude/annetaan-settings.md stops read and apply with settings and writes nothing", () => {
  setSetting(settingsWith("exclude-labels: [idea]"));
  setup([plain(1)], { ask: false });
  assert.equal(deps("read")["status"], "ok");
  setSetting(settingsWith("exclude-labels: idea"));
  const sha = spawnSync("git", ["rev-parse", "origin/main"], { cwd: work, env, encoding: "utf8" });
  const issues = JSON.parse(readFileSync(join(out, "issues.json"), "utf8")) as object;
  writeFileSync(join(out, "issues.json"), JSON.stringify({ ...issues, sha: sha.stdout.trim() }));
  clearWrites();
  const applied = deps("apply");
  assert.deepEqual([applied["status"], applied["reason"]], ["stop", "settings"]);
  const read = deps("read");
  assert.deepEqual([read["status"], read["reason"]], ["stop", "settings"]);
  assert.deepEqual(read["problems"], [
    ".claude/annetaan-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]",
  ]);
  assert.deepEqual(written(), []);
  setSetting(null);
});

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

test("edges an earlier run drew for conflicts come off at one read and apply with nothing judged, and a person's edge stays", () => {
  setSetting(null);
  setup([
    judgedIssue(1, ["a.ts"], []),
    judgedIssue(2, ["a.ts", "b.ts"], [1]),
    judgedIssue(3, ["b.ts"], [2], { blockedBy: [1, 2] }),
    dashboardIssue(50),
  ]);
  assert.deepEqual(deps("read")["stale"], []);
  const applied = deps("apply");
  assert.deepEqual([applied["status"], applied["added"]], ["ok", []]);
  assert.deepEqual(pairsOf(applied["removed"]), [
    [2, 1],
    [3, 2],
  ]);
  assert.deepEqual([2, 3].map(blockedBy), [[], [1]]);
  assert.ok(
    bodyOf(50).includes(
      "## Likely to conflict\n\n- #1 and #2 both change a.ts\n- #2 and #3 both change b.ts\n",
    ),
    bodyOf(50),
  );
  clearWrites();
  assert.deepEqual(deps("read")["stale"], []);
  assert.deepEqual([deps("apply")["removed"], written()], [[], []]);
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
  deps("read");
  deps("apply");
  assert.ok(
    bodyOf(50).includes("## Likely to conflict\n\n- #1 and #3 both change src/a.ts\n\n## Stale\n"),
    bodyOf(50),
  );
  setSetting(null);
});

test("a malformed merge-resolver-files in .claude/annetaan-settings.md stops read and apply with settings and writes nothing", () => {
  setSetting(null);
  setup([plain(1)]);
  assert.equal(deps("read")["status"], "ok");
  const issues = JSON.parse(readFileSync(join(out, "issues.json"), "utf8")) as object;
  setSetting(settingsWith("merge-resolver-files: plugins/a/plugin.json"));
  const sha = spawnSync("git", ["rev-parse", "origin/main"], { cwd: work, env, encoding: "utf8" });
  writeFileSync(join(out, "issues.json"), JSON.stringify({ ...issues, sha: sha.stdout.trim() }));
  judge({});
  clearWrites();
  const problems = [
    ".claude/annetaan-settings.md: merge-resolver-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]",
  ];
  assert.deepEqual(deps("apply"), { status: "stop", reason: "settings", problems });
  assert.deepEqual(deps("read"), { status: "stop", reason: "settings", problems });
  assert.deepEqual(written(), []);
  setSetting(null);
});

test("apply with a judgement that misses a stale issue stops judgement and writes nothing", () => {
  setup([plain(1), plain(2)]);
  deps("read");
  judge({ 1: { needs: [2] } });
  const judgement = JSON.parse(readFileSync(join(out, "judgement.json"), "utf8")) as {
    issues: { number: number }[];
  };
  writeFileSync(
    join(out, "judgement.json"),
    JSON.stringify({ issues: judgement.issues.filter((i) => i.number === 1) }),
  );
  const applied = deps("apply");
  assert.deepEqual([applied["status"], applied["reason"]], ["stop", "judgement"]);
  assert.deepEqual(applied["problems"], ["#2 is stale and the judgement does not judge it"]);
  writeFileSync(join(out, "judgement.json"), "{not json");
  assert.equal(deps("apply")["reason"], "judgement");
  assert.deepEqual(written(), []);
});

test("apply with an empty why or a file a record cannot hold stops judgement and writes nothing", () => {
  setup([plain(1), plain(2)]);
  deps("read");
  judge({ 1: { needs: [2] } });
  const judgement = JSON.parse(readFileSync(join(out, "judgement.json"), "utf8")) as {
    issues: { number: number; files: FileTouch[]; needs: { number: number; why: string }[] }[];
  };
  writeFileSync(
    join(out, "judgement.json"),
    JSON.stringify({
      issues: judgement.issues.map((i) =>
        i.number === 1
          ? {
              ...i,
              needs: i.needs.map((n) => ({ ...n, why: " " })),
              files: [{ path: "a`b", kind: "wide" }],
            }
          : i,
      ),
    }),
  );
  const applied = deps("apply");
  assert.deepEqual([applied["status"], applied["reason"]], ["stop", "judgement"]);
  assert.deepEqual(applied["problems"], [
    "#1 names #2 with an empty why",
    '#1: the file "a`b" cannot be written in a record',
  ]);
  assert.deepEqual(written(), []);
});

test("apply with a file whose shape or section is wrong stops judgement and writes nothing", () => {
  const shape =
    'judgement.json does not parse: it is not {"issues":[...]} in the shape --help gives';
  const path = "a.md";
  for (const [file, problem] of [
    [path, shape],
    [{ path }, shape],
    [{ path, kind: "section" }, shape],
    [{ path, kind: "append", section: "One" }, shape],
    [{ path, kind: "wide", section: "One" }, shape],
    [{ path: "docs/", kind: "section", section: "One" }, '#1: the directory "docs/" has a section'],
    [
      { path, kind: "section", section: " \t" },
      '#1: the section " \\t" of "a.md" is not one non-empty line',
    ],
    [
      { path, kind: "section", section: "One\nTwo" },
      '#1: the section "One\\nTwo" of "a.md" is not one non-empty line',
    ],
  ] as const) {
    setup([plain(1)]);
    deps("read");
    judge({});
    const judgement = JSON.parse(readFileSync(join(out, "judgement.json"), "utf8")) as {
      issues: object[];
    };
    writeFileSync(
      join(out, "judgement.json"),
      JSON.stringify({ issues: judgement.issues.map((i) => ({ ...i, files: [file] })) }),
    );
    assert.deepEqual(
      deps("apply"),
      { status: "stop", reason: "judgement", problems: [problem] },
      JSON.stringify(file),
    );
    assert.deepEqual(written(), []);
  }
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
  assert.deepEqual(deps("read")["stale"], [1, 2]);
  const section = (name: string): FileTouch => ({
    path: "README.md",
    kind: "section",
    section: name,
  });
  judge({ 1: { files: [section("Install")] }, 2: { files: [section("Usage")] } });
  const applied = deps("apply");
  assert.deepEqual([applied["status"], applied["added"]], ["ok", []]);
  assert.deepEqual(pairsOf(applied["removed"]), [[2, 1]]);
  assert.deepEqual(blockedBy(2), []);
  assert.match(recordOf(1), /^- `README\.md`: section Install$/mu);
  assert.match(recordOf(2), /^- `README\.md`: section Usage$/mu);
  const again = deps("read");
  assert.deepEqual(again["stale"], []);
  const file = JSON.parse(readFileSync(String(again["file"]), "utf8")) as {
    issues: { record: { files: readonly FileTouch[] } }[];
  };
  assert.deepEqual(
    file.issues.map((i) => i.record.files),
    [[section("Install")], [section("Usage")]],
  );
});

test("apply on a cycle stops cycle and writes nothing", () => {
  setup([plain(1), plain(2, { blockedBy: [1] })]);
  const applied = run({ 1: { needs: [2] } });
  assert.deepEqual(
    [applied["status"], applied["reason"], applied["cycle"]],
    ["stop", "cycle", [1, 2, 1]],
  );
  assert.deepEqual(written(), []);
});

test("flow 1: a first run judges every issue, adds the edges and writes one record per issue", () => {
  setup([plain(1), plain(2), plain(3), plain(4)]);
  const applied = run({
    1: { files: ["src/a.ts"] },
    2: { files: ["src/a.ts"] },
    3: { needs: [1] },
    4: {},
  });
  assert.equal(applied["status"], "ok");
  assert.deepEqual(pairsOf(applied["added"]), [[3, 1]]);
  assert.deepEqual(applied["records"], [1, 2, 3, 4]);
  assert.deepEqual(applied["stale"], []);
  assert.deepEqual([blockedBy(2), blockedBy(3)], [[], [1]]);
  assert.deepEqual(Object.keys(applied), [
    "status",
    "added",
    "removed",
    "keptOff",
    "held",
    "waitsOnYou",
    "stale",
    "records",
    "dashboard",
  ]);
  assert.match(recordOf(3), /^\*\*\[ex-deps\]\*\* Dependencies\n/u);
  assert.match(recordOf(3), /Needs first:\n- #1: #3 uses #1\n\nBlocked by ex-deps:\n- #1\n/u);
});

test("flow 2: a second apply right after the first writes nothing", () => {
  setup([plain(1), plain(2)]);
  run({ 1: { files: ["a.ts"] }, 2: { files: ["a.ts"], needs: [1] } });
  clearWrites();
  const read = deps("read");
  assert.deepEqual(read["stale"], []);
  const applied = deps("apply");
  assert.deepEqual([applied["added"], applied["removed"], applied["records"]], [[], [], []]);
  assert.deepEqual(written(), []);
});

test("flow 3: an edited issue is judged alone, and only its pairs change", () => {
  setup([plain(1), plain(2), plain(3)]);
  run({ 1: {}, 2: { needs: [1] }, 3: { needs: [1] } });
  edit(2, { body: "Body of 2, rewritten." });
  clearWrites();
  const read = deps("read");
  assert.deepEqual(read["stale"], [2]);
  judge({ 2: {} });
  const applied = deps("apply");
  assert.deepEqual([pairsOf(applied["removed"]), applied["records"]], [[[2, 1]], [2]]);
  assert.deepEqual([blockedBy(2), blockedBy(3)], [[], [1]]);
});

test("flow 4: an edge a person removed stays off until either issue is judged again", () => {
  setup([plain(1), plain(2)]);
  run({ 1: {}, 2: { needs: [1] } });
  edit(2, { blockedBy: [] });
  const again = run({});
  assert.deepEqual([again["added"], pairsOf(again["keptOff"])], [[], [[2, 1]]]);
  assert.match(recordOf(2), /Blocked by ex-deps:\n- none\n\nKept off by a person:\n- #1\n/u);
  const once = run({});
  assert.deepEqual(once["added"], []);
  edit(1, { body: "Body of 1, rewritten." });
  const judged = run({ 1: { neededBy: [2] } });
  assert.deepEqual(pairsOf(judged["added"]), [[2, 1]]);
  assert.deepEqual(blockedBy(2), [1]);
});

test("flow 5: an ask issue holds what it blocks, and an issue that only shares files with one of them waits on nothing", () => {
  setup([plain(1, { blockedBy: [9] }), plain(2), plain(3), plain(9, { labels: ["ask"] })]);
  const applied = run({
    1: { files: ["a.ts"] },
    2: { needs: [1] },
    3: { files: ["a.ts"] },
  });
  assert.deepEqual(pairsOf(applied["added"]), [[2, 1]]);
  assert.deepEqual(blockedBy(3), []);
  assert.deepEqual(applied["waitsOnYou"], [
    { number: 1, holds: [9] },
    { number: 2, holds: [9] },
  ]);
  assert.deepEqual(blockedBy(9), []);
});

test("apply turns a need round by removing the old edge before adding the new one", () => {
  setup([plain(1), plain(2)]);
  run({ 1: {}, 2: { needs: [1] } });
  assert.deepEqual(blockedBy(2), [1]);
  edit(1, { body: "Body of 1, rewritten." });
  clearWrites();
  const applied = run({ 1: { needs: [2] } });
  assert.deepEqual([pairsOf(applied["removed"]), pairsOf(applied["added"])], [[[2, 1]], [[1, 2]]]);
  assert.deepEqual([blockedBy(1), blockedBy(2)], [[2], []]);
  const lines = written();
  const removal = lines.indexOf("issue edit 2 --remove-blocked-by 1");
  const addition = lines.indexOf("issue edit 1 --add-blocked-by 2");
  assert.ok(removal !== -1 && removal < addition, lines.join("\n"));
});

test("flow 6: a blocker that closes gets no edge and leaves the records", () => {
  setup([plain(1), plain(2)]);
  run({ 1: {}, 2: { needs: [1] } });
  edit(1, { state: "CLOSED" });
  clearWrites();
  deps("read");
  const applied = deps("apply");
  assert.deepEqual([applied["added"], applied["removed"]], [[], []]);
  assert.deepEqual(written(), ["comment edit 2"]);
  assert.match(recordOf(2), /Needs first:\n- none\n\nBlocked by ex-deps:\n- none\n/u);
});

test("flow 8: an edge on a parent whose base branch exists is held, and nothing is written to it", () => {
  setup([plain(1), plain(4, { labels: ["project"], body: "From: `main`\n\n## Goal\n" })], {
    refs: ["4"],
  });
  const applied = run({ 1: {}, 4: { needs: [1] } });
  assert.deepEqual(applied["added"], []);
  assert.deepEqual(
    (applied["held"] as readonly { blocked: number; by: number; action: string }[]).map((h) => [
      h.blocked,
      h.by,
      h.action,
    ]),
    [[4, 1, "add"]],
  );
  assert.deepEqual(blockedBy(4), []);
  assert.ok(!written().some((line) => line.startsWith("issue edit")), written().join("\n"));
});

test("flow 10: an excluded label takes the issue out of the set, its edges off, and holds what it blocks", () => {
  setSetting(null);
  setup([plain(1), plain(2), plain(3)]);
  run({ 1: {}, 2: { needs: [1] }, 3: {} });
  edit(1, { labels: ["idea"], blockedBy: [] });
  edit(3, { blockedBy: [1] });
  setSetting("---\nexclude-labels: [idea]\n---\n");
  const read = deps("read");
  assert.deepEqual(read["set"], [2, 3]);
  const applied = deps("apply");
  assert.deepEqual(pairsOf(applied["removed"]), [[2, 1]]);
  assert.deepEqual(applied["waitsOnYou"], [{ number: 3, holds: [1] }]);
  assert.deepEqual([blockedBy(2), blockedBy(3)], [[], [1]]);
  setSetting("---\nexclude-labels: idea\n---\n");
  clearWrites();
  assert.equal(deps("read")["reason"], "settings");
  assert.ok(!existsSync(join(out, "issues.json")));
  assert.deepEqual(written(), []);
  setSetting(null);
});

test("read leaves a deps-dashboard issue out of the set, also with ask", () => {
  setSetting(null);
  setup([
    plain(1, { blockedBy: [4] }),
    dashboardIssue(3),
    dashboardIssue(4, { labels: ["deps-dashboard", "ask"] }),
  ]);
  const read = deps("read");
  assert.deepEqual(read["set"], [1]);
  assert.deepEqual(read["dashboard"], { number: 3, url: "https://github.com/o/r/issues/3" });
  judge({ 1: {} });
  assert.deepEqual(deps("apply")["waitsOnYou"], []);
});

test("read creates the deps-dashboard issue, takes the lock, and apply writes the report into its body and deletes the lock", () => {
  setSetting(null);
  setup([plain(1), plain(2)]);
  const read = deps("read");
  assert.deepEqual(read["dashboard"], { number: 1001, url: "https://github.com/o/r/issues/1001" });
  const created = fakeState().issues.find((i) => i.number === 1001);
  assert.deepEqual([created?.title, created?.labels], ["ex-deps dashboard", ["deps-dashboard"]]);
  assert.match(bodyOf(1001), /No ex-deps run has finished yet\./u);
  assert.deepEqual(
    locksOn(1001).map((c) => [c.id, c.login]),
    [[101, "me"]],
  );
  assert.deepEqual(JSON.parse(readFileSync(join(out, "lock.json"), "utf8")), {
    dashboard: 1001,
    comment: 101,
    applies: 0,
  });
  judge({ 1: { files: ["a.ts"] }, 2: { files: ["a.ts"], needs: [1] } });
  const applied = deps("apply");
  assert.equal(applied["status"], "ok");
  assert.deepEqual(applied["dashboard"], {
    number: 1001,
    url: "https://github.com/o/r/issues/1001",
  });
  assert.match(bodyOf(1001), /^Last run: me, \S+, at [0-9a-f]{40}$/mu);
  const needs = "## Needs\n\n- #2 waits on #1: #2 uses #1\n";
  assert.ok(bodyOf(1001).includes(needs), bodyOf(1001));
  assert.ok(
    bodyOf(1001).includes("## Likely to conflict\n\n- #1 and #2 both change a.ts\n"),
    bodyOf(1001),
  );
  assert.deepEqual(locksOn(1001), []);
  const order = dashboardWrites();
  assert.deepEqual(order.slice(-3), ["edit 101", "body 1001", "delete 101"]);
  clearWrites();
  deps("read");
  const again = deps("apply");
  assert.deepEqual([again["added"], again["status"]], [[], "ok"]);
  assert.ok(bodyOf(1001).includes(needs), bodyOf(1001));
  assert.deepEqual(locksOn(1001), []);
  assert.deepEqual(
    fakeState()
      .issues.filter((i) => i.labels.includes("deps-dashboard"))
      .map((i) => i.number),
    [1001],
  );
});

test("read stops locked, naming the holder and when the lock lapses, while another run's lock is live, also of the same login, and posts nothing", () => {
  setSetting(null);
  for (const login of ["other", "me"]) {
    setup([plain(1), dashboardIssue(50, { comments: [lockComment(7, login, 60_000)] })]);
    const read = deps("read");
    const updated = Date.parse(locksOn(50)[0]?.updated_at ?? "");
    assert.deepEqual(read, {
      status: "stop",
      reason: "locked",
      holder: login,
      lapses: new Date(updated + 10 * 60_000).toISOString(),
      url: "https://github.com/o/r/issues/50#issuecomment-7",
    });
    assert.deepEqual(dashboardWrites(), []);
    assert.deepEqual(written(), []);
    assert.ok(!existsSync(join(out, "lock.json")));
  }
});

test("read stops locked when a lower live lock shows after it posted, and deletes its own", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50)], { rivals: [lockComment(90, "other", 0)] });
  const read = deps("read");
  assert.deepEqual([read["reason"], read["holder"]], ["locked", "other"]);
  assert.deepEqual(
    locksOn(50).map((c) => c.id),
    [90],
  );
});

test("read deletes an expired lock comment and takes the lock", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50, { comments: [lockComment(7, "other", 10 * 60_000)] })]);
  assert.equal(deps("read")["status"], "ok");
  assert.deepEqual(
    locksOn(50).map((c) => [c.id, c.login]),
    [[101, "me"]],
  );
  assert.deepEqual(dashboardWrites(), ["delete 7", "post 50 **[ex-deps]** Lock: me", "body 50"]);
});

test("apply stops lost and writes no edge, record or report when its lock lapsed or another run holds it", () => {
  setSetting(null);
  const lapsed = (): void => {
    const s = fakeState();
    setFake({
      issues: s.issues.map((i) =>
        i.number === 50
          ? { ...i, comments: i.comments.map((c) => ({ ...c, updated_at: ago(10 * 60_000) })) }
          : i,
      ),
    });
  };
  const taken = (): void => {
    const s = fakeState();
    setFake({
      issues: s.issues.map((i) =>
        i.number === 50 ? { ...i, comments: [lockComment(5, "other", 0), ...i.comments] } : i,
      ),
    });
  };
  for (const [turn, holder] of [
    [lapsed, null],
    [taken, "other"],
  ] as const) {
    setup([plain(1), plain(2), dashboardIssue(50)]);
    deps("read");
    judge({ 2: { needs: [1] } });
    const body = bodyOf(50);
    turn();
    clearWrites();
    const applied = deps("apply");
    assert.deepEqual(applied, { status: "stop", reason: "lost", holder });
    assert.deepEqual(written(), []);
    assert.deepEqual(dashboardWrites(), ["delete 101"]);
    assert.equal(bodyOf(50), body);
  }
});

test("apply keeps the lock through one judgement or cycle stop and releases it at the second", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  deps("read");
  writeFileSync(join(out, "judgement.json"), "{not json");
  assert.equal(deps("apply")["reason"], "judgement");
  assert.deepEqual(
    locksOn(50).map((c) => c.id),
    [101],
  );
  assert.equal(JSON.parse(readFileSync(join(out, "lock.json"), "utf8")).applies, 1);
  assert.equal(deps("apply")["reason"], "judgement");
  assert.deepEqual(locksOn(50), []);
  setup([plain(1), plain(2, { blockedBy: [1] }), dashboardIssue(50)]);
  deps("read");
  judge({ 1: { needs: [2] } });
  assert.equal(deps("apply")["reason"], "cycle");
  assert.equal(locksOn(50).length, 1);
  judge({ 1: {} });
  assert.equal(deps("apply")["status"], "ok");
  assert.deepEqual(locksOn(50), []);
  assert.equal(deps("apply")["reason"], "lost");
});

test("apply refreshes its lock before writing and releases it on a settings stop and on a failure", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  deps("read");
  judge({ 1: {}, 2: { needs: [1] } });
  setFake({
    issues: fakeState().issues.map((i) =>
      i.number === 50
        ? { ...i, comments: i.comments.map((c) => ({ ...c, updated_at: ago(9 * 60_000) })) }
        : i,
    ),
  });
  setFake({ failOn: "issue edit" });
  clearWrites();
  const failed = depsRun("apply");
  assert.equal(failed.status, 1);
  assert.match(String(failed.stderr), /HTTP 502/u);
  assert.deepEqual(dashboardWrites(), ["edit 101", "delete 101"]);
  assert.deepEqual(locksOn(50), []);
  setFake({ failOn: null });
  deps("read");
  setSetting("---\nexclude-labels: idea\n---\n");
  const sha = spawnSync("git", ["rev-parse", "origin/main"], { cwd: work, env, encoding: "utf8" });
  const issues = JSON.parse(readFileSync(join(out, "issues.json"), "utf8")) as object;
  writeFileSync(join(out, "issues.json"), JSON.stringify({ ...issues, sha: sha.stdout.trim() }));
  clearWrites();
  assert.equal(deps("apply")["reason"], "settings");
  assert.deepEqual(dashboardWrites(), ["edit 102", "delete 102"]);
  assert.deepEqual(locksOn(50), []);
  setSetting(null);
});

test("read keeps the lowest open deps-dashboard, reopens a closed one, and closes a duplicate with an ex-deps comment", () => {
  setSetting(null);
  setup([
    plain(1),
    dashboardIssue(52, { state: "CLOSED" }),
    dashboardIssue(51, { state: "CLOSED" }),
  ]);
  assert.deepEqual((deps("read")["dashboard"] as Json)["number"], 51);
  assert.equal(fakeState().issues.find((i) => i.number === 51)?.state, "OPEN");
  assert.ok(dashboardWrites().includes("reopen 51"));
  deps("apply");
  setup([plain(1), dashboardIssue(61), dashboardIssue(60)]);
  assert.deepEqual((deps("read")["dashboard"] as Json)["number"], 60);
  assert.equal(fakeState().issues.find((i) => i.number === 61)?.state, "CLOSED");
  assert.ok(
    dashboardWrites().includes("close 61 **[ex-deps]** Closed as a duplicate of #60."),
    dashboardWrites().join("\n"),
  );
  assert.equal(locksOn(60).length, 1);
});

test("read goes on with the deps dashboard it just created while the issue list does not show it yet", () => {
  setSetting(null);
  setup([plain(1)], { lagging: true });
  const read = deps("read");
  assert.equal(read["status"], "ok");
  assert.deepEqual(read["dashboard"], { number: 1001, url: "https://github.com/o/r/issues/1001" });
  assert.deepEqual(
    fakeState()
      .issues.filter((i) => i.labels.includes("deps-dashboard"))
      .map((i) => i.number),
    [1001],
  );
  assert.deepEqual(
    locksOn(1001).map((c) => [c.id, c.login]),
    [[101, "me"]],
  );
});

test("read deletes its lock comment when a gh call fails after it posted it", () => {
  setSetting(null);
  for (const failOn of [
    "api --paginate repos/o/r/issues?labels=deps-dashboard",
    "api --paginate repos/o/r/issues/50/comments",
  ]) {
    setup([plain(1), dashboardIssue(50)], { failOn, failAfterPost: true });
    const failed = depsRun("read");
    assert.equal(failed.status, 1, failOn);
    assert.match(String(failed.stderr), /HTTP 502/u);
    assert.ok(dashboardWrites().includes("post 50 **[ex-deps]** Lock: me"), failOn);
    assert.deepEqual(locksOn(50), [], failOn);
  }
});

const triesOn = (n: number): readonly (readonly [number, number])[] =>
  [...triesOf(bodyOf(n)).values()].map((s) => [s.number, s.tries] as const);

const lapseLock = (): void => {
  setFake({
    issues: fakeState().issues.map((i) =>
      i.number === 50
        ? { ...i, comments: i.comments.map((c) => ({ ...c, updated_at: ago(10 * 60_000) })) }
        : i,
    ),
  });
};

test("read writes the attempt into the dashboard's body before issues.json, and a second read after a crash writes 2", () => {
  setSetting(null);
  setup([plain(1), judgedIssue(2, [], []), dashboardIssue(50)], {
    failOn: "api -X PATCH repos/o/r/issues/50 ",
  });
  assert.equal(depsRun("read").status, 1);
  assert.ok(existsSync(join(out, "lock.json")));
  assert.ok(!existsSync(join(out, "issues.json")));
  setFake({ failOn: null });
  deps("read");
  assert.deepEqual(triesOn(50), [[1, 1]]);
  lapseLock();
  deps("read");
  assert.deepEqual(triesOn(50), [[1, 2]]);
  assert.match(bodyOf(50), /^- #1: tried 2 times \(`[0-9a-f]{64}`\), waits on you$/mu);
});

test("a read stopped locked writes no attempt, and so does one with nothing stale", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50, { comments: [lockComment(7, "other", 60_000)] })]);
  assert.equal(deps("read")["reason"], "locked");
  assert.equal(bodyOf(50), "");
  setup([plain(1), dashboardIssue(50)], { rivals: [lockComment(90, "other", 0)] });
  assert.equal(deps("read")["reason"], "locked");
  assert.equal(bodyOf(50), "");
  setup([judgedIssue(1, [], []), dashboardIssue(50)]);
  assert.equal(deps("read")["status"], "ok");
  assert.equal(bodyOf(50), "");
});

test("flow 2: a read still lists an issue tried twice as stale, and a good apply takes it off the dashboard's Stale section", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50)]);
  deps("read");
  lapseLock();
  deps("read");
  lapseLock();
  assert.deepEqual(deps("read")["stale"], [1]);
  assert.deepEqual(triesOn(50), [[1, 3]]);
  judge({ 1: {} });
  assert.deepEqual(deps("apply")["stale"], []);
  assert.deepEqual(triesOn(50), []);
  assert.match(bodyOf(50), /^Last run: me, /mu);
});

test("an issue edited again starts at one attempt, and one edited during the run shows none", () => {
  setSetting(null);
  setup([plain(1), plain(2), dashboardIssue(50)]);
  deps("read");
  lapseLock();
  edit(1, { body: "Rewritten." });
  deps("read");
  assert.deepEqual(triesOn(50), [
    [1, 1],
    [2, 2],
  ]);
  judge({ 1: {}, 2: {} });
  edit(2, { body: "Rewritten too." });
  assert.deepEqual(deps("apply")["stale"], [2]);
  assert.deepEqual(triesOn(50), [[2, 0]]);
});

test("a judgement stop leaves the body as read wrote it, and the second apply counts nothing", () => {
  setSetting(null);
  setup([plain(1), dashboardIssue(50)]);
  deps("read");
  const body = bodyOf(50);
  for (let i = 0; i < 2; i++) {
    assert.equal(deps("apply")["reason"], "judgement");
    assert.equal(bodyOf(50), body);
  }
});

test("read counts the attempt of 70 edited issues on a dashboard the last apply cut at its limit", () => {
  setSetting(null);
  const numbers = Array.from({ length: 70 }, (_, i) => i + 1);
  setup([...numbers.map((n) => plain(n)), dashboardIssue(900)]);
  run(Object.fromEntries(numbers.map((n) => [n, { files: ["src/shared.ts"] }])));
  assert.match(bodyOf(900), /^- and \d+ more pairs$/mu);
  for (const n of numbers) {
    edit(n, { title: `Issue ${n}, edited` });
  }
  assert.equal(deps("read")["status"], "ok");
  assert.ok(bodyOf(900).length <= 60_000, String(bodyOf(900).length));
  assert.deepEqual(
    triesOn(900),
    numbers.map((n) => [n, 1]),
  );
});
