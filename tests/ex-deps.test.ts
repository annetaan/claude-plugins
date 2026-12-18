import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
if (said === "repo view --json nameWithOwner") {
  process.stdout.write(JSON.stringify({ nameWithOwner: "o/r" }));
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
  comments: { id: number; body: string }[];
};

type Fake = { ask: boolean; refs: string[]; nextId: number; issues: FakeIssue[] };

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
  writeFileSync(state, JSON.stringify({ ask: true, refs: [], nextId: 100, issues, ...more }));
  rmSync(writes, { force: true });
  rmSync(out, { recursive: true, force: true });
};

const fakeState = (): Fake => JSON.parse(readFileSync(state, "utf8")) as Fake;
const written = (): readonly string[] =>
  existsSync(writes)
    ? readFileSync(writes, "utf8")
        .split("\n")
        .filter((l) => l !== "")
    : [];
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

const deps = (command: string): Json => {
  if (command === "read") {
    rmSync(out, { recursive: true, force: true });
  }
  const result = spawnSync(script, [command, "--out", out], { cwd: work, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Json;
};

type Judged = {
  files?: readonly string[];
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
        files: v.files ?? [],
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

test("read leaves a drive-dashboard issue out of the set, also with ask, and counts an assigned issue as underway", () => {
  setSetting(null);
  setup([
    plain(1),
    plain(2, { assignees: ["alice"] }),
    plain(3, { labels: ["drive-dashboard"] }),
    plain(4, { labels: ["drive-dashboard", "ask"] }),
  ]);
  const read = deps("read");
  assert.deepEqual(read["set"], [1, 2]);
  const file = JSON.parse(readFileSync(String(read["file"]), "utf8")) as {
    issues: { number: number; underway: boolean }[];
  };
  assert.deepEqual(
    file.issues.map((i) => [i.number, i.underway]),
    [
      [1, false],
      [2, true],
    ],
  );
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
    issues: { number: number; files: string[]; needs: { number: number; why: string }[] }[];
  };
  writeFileSync(
    join(out, "judgement.json"),
    JSON.stringify({
      issues: judgement.issues.map((i) =>
        i.number === 1
          ? { ...i, needs: i.needs.map((n) => ({ ...n, why: " " })), files: ["a`b"] }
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
  assert.deepEqual(pairsOf(applied["added"]), [
    [2, 1],
    [3, 1],
  ]);
  assert.deepEqual(applied["records"], [1, 2, 3, 4]);
  assert.deepEqual(applied["stale"], []);
  assert.deepEqual([blockedBy(2), blockedBy(3)], [[1], [1]]);
  assert.match(recordOf(3), /^\*\*\[ex-deps\]\*\* Dependencies\n/u);
  assert.match(recordOf(3), /Needs first:\n- #1: #3 uses #1\n\nBlocked by ex-deps:\n- #1\n/u);
});

test("flow 2: a second apply right after the first writes nothing", () => {
  setup([plain(1), plain(2)]);
  run({ 1: { files: ["a.ts"] }, 2: { files: ["a.ts"] } });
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

test("flow 5: an ask issue holds what it blocks, and an issue that only shares files goes first", () => {
  setup([plain(1, { blockedBy: [9] }), plain(2), plain(3), plain(9, { labels: ["ask"] })]);
  const applied = run({
    1: { files: ["a.ts"] },
    2: { needs: [1] },
    3: { files: ["a.ts"] },
  });
  assert.deepEqual(pairsOf(applied["added"]), [
    [1, 3],
    [2, 1],
  ]);
  assert.deepEqual(applied["waitsOnYou"], [
    { number: 1, holds: [9] },
    { number: 2, holds: [9] },
  ]);
  assert.deepEqual(blockedBy(9), []);
});

for (const [path, turn] of [
  ["doing on the second issue", () => edit(2, { labels: ["doing"] })],
  ["a hold on the first issue", () => edit(1, { blockedBy: [9] })],
] as const) {
  test(`apply reverses a shared-files edge after ${path}, removing the old edge before adding the new one`, () => {
    setup([plain(1), plain(2), plain(9, { labels: ["ask"] })]);
    run({ 1: { files: ["a.ts"] }, 2: { files: ["a.ts"] } });
    assert.deepEqual(blockedBy(2), [1]);
    turn();
    clearWrites();
    deps("read");
    const applied = deps("apply");
    assert.deepEqual(
      [pairsOf(applied["removed"]), pairsOf(applied["added"])],
      [[[2, 1]], [[1, 2]]],
    );
    assert.ok(blockedBy(1).includes(2));
    assert.ok(!blockedBy(2).includes(1));
    const lines = written();
    const removal = lines.indexOf("issue edit 2 --remove-blocked-by 1");
    const addition = lines.indexOf("issue edit 1 --add-blocked-by 2");
    assert.ok(removal !== -1 && removal < addition, lines.join("\n"));
  });
}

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
