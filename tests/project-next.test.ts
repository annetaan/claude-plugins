import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { codesOf } from "./lint-codes.ts";

const script = join(import.meta.dirname, "../plugins/annetaan/scripts/project.sh");

const tmp = mkdtempSync(join(tmpdir(), "project-next-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const work = join(tmp, "work");
const issuesJson = join(tmp, "issues.json");
const branchesJson = join(tmp, "branches.json");
const prsJson = join(tmp, "prs.json");
const setPrs = (merged: readonly number[]): void => {
  writeFileSync(
    prsJson,
    `${JSON.stringify(
      merged.map((n) => ({
        number: 100 + n,
        state: "MERGED",
        isDraft: false,
        url: `https://github.com/test/repo/pull/${100 + n}`,
        body: `Implements #${n}\nPart of #1\n`,
      })),
    )}\n`,
  );
};
setPrs([]);
mkdirSync(home);
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
if [ "$1 $2" = "pr list" ]; then
  cat '${prsJson}'
  exit 0
fi
if [ "$1 $2" = "api graphql" ]; then
  for arg in "$@"; do
    case "$arg" in
      query=*"updatedAt body"*) cat '${issuesJson}'; exit 0 ;;
      query=*"ro: ref("*) cat '${branchesJson}'; exit 0 ;;
    esac
  done
  echo "fake gh: unexpected query" >&2
  exit 1
fi
echo "fake gh: unexpected call" >&2
exit 1
`,
  { mode: 0o755 },
);
const setBranches = (status: string, po: readonly object[]): void => {
  writeFileSync(
    branchesJson,
    `${JSON.stringify({ data: { repository: { ro: { compare: { status } }, mo: { totalCount: 0 }, po: { nodes: po } } } })}\n`,
  );
};
setBranches("IDENTICAL", []);
const env = {
  ...process.env,
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const git = (cwd: string, ...args: readonly string[]): void => {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
};

git(tmp, "init", "-q", "-b", "main", "work");
git(tmp, "init", "-q", "--bare", "origin.git");
mkdirSync(join(work, "src"));
writeFileSync(join(work, "src/app.ts"), "export function foo() {}\n");
git(work, "add", "src/app.ts");
git(work, "commit", "-q", "-m", "init");
git(work, "remote", "add", "origin", "../origin.git");
git(work, "push", "-q", "origin", "main", "main:refs/heads/pj/1");

const run = (args: readonly string[]) =>
  spawnSync("bash", [script, ...args], { cwd: work, env, encoding: "utf8" });

const json = (result: ReturnType<typeof run>) => {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const project = (...numbers: readonly number[]): string =>
  `From: \`main\`\n\n## Goal\n\nx\n\n## Order\n\n${numbers.map((n, i) => `${i + 1}. #${n}\n`).join("")}`;

const decisionsOf = (decision: string): string => {
  const box = decision === "open" ? " " : decision === "none" ? null : "x";
  if (box === null) {
    return "None.\n";
  }
  const second = decision === "contradictory" ? "x" : " ";
  return `### D1. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- [${box}] \`bar\` (recommended)\n  - the export is \`bar\`\n- [${second}] \`baz\`\n  - the export is \`baz\`\n`;
};

const issue = (
  number: number,
  labels: string,
  decision: string,
  ...blockers: readonly number[]
) => ({
  number,
  url: `https://github.com/test/repo/issues/${number}`,
  title: `Task ${number}`,
  state: "OPEN",
  stateReason: null as string | null,
  updatedAt: "2000-01-01T00:00:00Z",
  body: `## Goal\n\nRename foo.\n\n## Design\n\n- \`src/app.ts\` (changed): rename \`foo\`.\n\n## Acceptance criteria\n\n- \`foo\` is renamed.\n\n## Decisions\n\n${decisionsOf(decision)}\n## Out of scope\n\nNothing.\n`,
  labels: {
    nodes: labels
      .split(",")
      .filter((l) => l !== "none")
      .map((name) => ({ name })),
  },
  blockedBy: { nodes: blockers.map((b) => ({ number: b, state: "OPEN", parent: { number: 1 } })) },
  blocking: { nodes: [] },
});

const setGraph = (
  parentBody: string,
  subs: readonly ReturnType<typeof issue>[],
  parentBlockedBy: readonly object[] = [],
  parentBlocking: readonly object[] = [],
): void => {
  const parent = {
    number: 1,
    url: "https://github.com/test/repo/issues/1",
    title: "Project",
    state: "OPEN",
    stateReason: null,
    updatedAt: "2000-01-01T00:00:00Z",
    body: parentBody,
    labels: { nodes: [] },
    blockedBy: { nodes: parentBlockedBy },
    blocking: { nodes: parentBlocking },
    subIssues: { totalCount: subs.length, nodes: subs },
  };
  writeFileSync(issuesJson, `${JSON.stringify({ data: { repository: { issue: parent } } })}\n`);
};

const next = () => json(run(["-R", "test/repo", "1", "--next"]));
const view = () => json(run(["-R", "test/repo", "1"]));
const verdict = (d: { next: string; why: string; issues: readonly number[] }) => [
  d.next,
  d.why,
  d.issues,
];

test("an issue stopped on a decision goes to the user, then to the doctor", () => {
  setGraph(project(2, 3), [issue(2, "none", "open"), issue(3, "ready", "none", 2)]);
  assert.deepEqual(verdict(next()), ["user", "decisions", [2]]);
  setGraph(project(2, 3), [issue(2, "none", "ticked"), issue(3, "ready", "none", 2)]);
  assert.deepEqual(verdict(next()), ["doctor", "not-ready", [2]]);
});

test("independent ready issues of the run order come out together, the blocked one left out", () => {
  setGraph(project(2, 3, 4), [
    issue(2, "ready", "none"),
    issue(3, "ready", "none", 2),
    issue(4, "ready", "none"),
  ]);
  assert.deepEqual(verdict(next()), ["issue", "workable", [2, 4]]);
});

test("the batch stops at stopAt, so a ready issue after it waits", () => {
  setGraph(project(2, 3, 4), [
    issue(2, "ready", "none"),
    issue(3, "none", "none"),
    issue(4, "ready", "none"),
  ]);
  assert.deepEqual(verdict(next()), ["issue", "workable", [2]]);
});

test("every open issue with a merged pull request comes out for close-merged, smallest first", () => {
  setGraph(project(4, 2, 3), [
    issue(2, "ready", "none"),
    issue(3, "ready", "none"),
    issue(4, "ready", "none"),
  ]);
  setPrs([4, 2]);
  try {
    assert.deepEqual(verdict(next()), ["issue", "close-merged", [2, 4]]);
  } finally {
    setPrs([]);
  }
});

test("a parent with no sub-issue and an open decision reads user / decisions", () => {
  const parentBody = (decision: string): string =>
    `From: \`main\`\n\n## Goal\n\nx\n\n## Design\n\ny\n\n## Decisions\n\n${decisionsOf(decision)}\n## Out of scope\n\nz\n`;
  setGraph(parentBody("open"), []);
  const d = next();
  assert.deepEqual([d.next, d.why, d.issues, d.url], ["user", "decisions", [1], null]);
  setGraph(parentBody("ticked"), []);
  assert.deepEqual(verdict(next()), ["split", "file", []]);
});

const nextExpress = () => json(run(["-R", "test/repo", "1", "--next", "--express"]));

test("with --express, an open decision holds back only its issue and the issues that wait on it", () => {
  setGraph(project(2, 3, 4), [
    issue(2, "ready", "open"),
    issue(3, "ready", "none", 2),
    issue(4, "ready", "none"),
  ]);
  const d = nextExpress();
  assert.deepEqual(verdict(d), ["issue", "workable", [4]]);
  assert.deepEqual(d.held, [
    { number: 2, why: "decisions", on: [] },
    { number: 3, why: "behind", on: [2] },
  ]);
  assert.deepEqual(json(run(["-R", "test/repo", "1", "--express"])).parent.held, d.held);
  const plain = next();
  assert.deepEqual(verdict(plain), ["user", "decisions", [2]]);
  assert.deepEqual(plain.held, []);
});

test("with --express, a project whose open issues all wait on the user reads user / held", () => {
  setGraph(project(2, 3), [issue(2, "ready", "open"), issue(3, "ready", "none", 2)]);
  assert.deepEqual(verdict(nextExpress()), ["user", "held", [2]]);
});

test("with --express, a contradictory decision is held too", () => {
  setGraph(project(2, 3), [issue(2, "ready", "contradictory"), issue(3, "ready", "none")]);
  const d = nextExpress();
  assert.deepEqual(verdict(d), ["issue", "workable", [3]]);
  assert.deepEqual(d.held, [{ number: 2, why: "contradictory", on: [] }]);
});

test("with --express, a held issue does not hide a stub later in the order", () => {
  setGraph(project(2, 3), [
    issue(2, "ready", "open"),
    { ...issue(3, "ready", "none"), body: "## Goal\n\nx\n\n## Design\n\nTo be drawn.\n" },
  ]);
  assert.deepEqual(verdict(nextExpress()), ["doctor", "stub", [3]]);
});

test("with --express, a parent's open decision still reads user / decisions", () => {
  setGraph(
    `From: \`main\`\n\n## Goal\n\nx\n\n## Design\n\ny\n\n## Decisions\n\n${decisionsOf("open")}\n## Out of scope\n\nz\n`,
    [],
  );
  assert.deepEqual(verdict(nextExpress()), ["user", "decisions", [1]]);
});

test("--express goes only with the parent and --next", () => {
  const result = run(["-R", "test/repo", "1", "--order", "--express"]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "project: --express goes only with <parent> and --next\n");
});

test("an issue stopped on a detail goes to the doctor", () => {
  setGraph(project(2, 3), [issue(2, "blocker", "none"), issue(3, "ready", "none", 2)]);
  assert.deepEqual(verdict(next()), ["doctor", "blocker", [2]]);
});

test("a ready issue with its decisions settled is workable", () => {
  setGraph(project(2, 3), [issue(2, "ready", "none"), issue(3, "ready", "none", 2)]);
  assert.deepEqual(verdict(next()), ["issue", "workable", [2]]);
});

test("the project shows workable, runOrder, stopAt and waiting", () => {
  setGraph(project(2, 3, 4, 5), [
    issue(2, "ready", "none"),
    issue(3, "ready", "none", 2),
    issue(4, "none", "none"),
    issue(5, "ready", "none"),
  ]);
  const shown = view();
  assert.deepEqual(
    shown.issues.map((i: { workable: boolean }) => i.workable),
    [true, false, false, true],
  );
  assert.deepEqual(shown.parent.runOrder, [2, 3]);
  assert.deepEqual(shown.parent.stopAt, { number: 4, why: "not-ready" });
  assert.deepEqual(shown.parent.waiting, [5]);
  assert.deepEqual(verdict(next()), ["issue", "workable", [2]]);
});

test("every sub-issue closed with a conflicting project pull request reads project-pr conflict", () => {
  const pull = { url: "https://github.com/test/repo/pull/7", number: 7, mergeable: "CONFLICTING" };
  setGraph(project(2), [
    { ...issue(2, "ready", "none"), state: "CLOSED", stateReason: "COMPLETED" },
  ]);
  setBranches("BEHIND", [pull]);
  try {
    assert.deepEqual(view().parent.projectPr, pull);
    const d = next();
    assert.deepEqual([d.next, d.why, d.url], ["project-pr", "conflict", pull.url]);
  } finally {
    setBranches("IDENTICAL", []);
  }
});

test("the parent carries its lint", () => {
  const parentBody =
    "From: `main`\n\n## Order\n\n1. #2\n\n## Goal\n\nx\n\n## Design\n\ny\n\n## Decisions\n\nNone.\n";
  setGraph(parentBody, [issue(2, "ready", "none")]);
  const parentFile = join(tmp, "parent.md");
  writeFileSync(parentFile, parentBody);
  const lint = view().parent.lint;
  assert.deepEqual(lint, json(run(["--parent-lint", parentFile])));
  assert.deepEqual(codesOf(lint.reasons), ["sections"]);
});

test("the parent, each issue and each project it waits on carry a url", () => {
  const earlier = {
    number: 9,
    url: "https://github.com/test/repo/issues/9",
    title: "Earlier",
    state: "CLOSED",
    stateReason: "COMPLETED",
    body: "From: `main`\n\n## Goal\n\nx\n",
    labels: { nodes: [{ name: "project" }] },
  };
  setGraph(project(2, 3), [issue(2, "ready", "none"), issue(3, "ready", "none", 2)], [earlier]);
  const d = view();
  assert.equal(d.parent.url, "https://github.com/test/repo/issues/1");
  assert.deepEqual(
    d.issues.map((i: { url: string }) => i.url),
    ["https://github.com/test/repo/issues/2", "https://github.com/test/repo/issues/3"],
  );
  assert.equal(d.parent.waitsOn[0].url, "https://github.com/test/repo/issues/9");
  assert.ok(d.parent.waitsOn[0].merged);
});

const blocker = (
  number: number,
  state: string,
  body: string,
  labels: readonly string[],
  stateReason: string | null = null,
) => ({
  number,
  url: `https://github.com/test/repo/issues/${number}`,
  title: `Project ${number}`,
  state,
  stateReason,
  body,
  labels: { nodes: labels.map((name) => ({ name })) },
});

const oldBody = "Base: `pj/9` from `main`\n\n## Goal\n\nx\n";

test("a parent whose first line is Base: fails with has no From: line", () => {
  setGraph("Base: `pj/1` from `main`\n\n## Goal\n\nx\n\n## Order\n\n1. #2\n", [
    issue(2, "ready", "none"),
  ]);
  const result = run(["-R", "test/repo", "1"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /#1 has no From: line/u);
});

test("an open blocker with no From: line is no project", () => {
  setGraph(project(2), [issue(2, "ready", "none")], [blocker(9, "OPEN", oldBody, ["project"])]);
  const result = run(["-R", "test/repo", "1"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /#1 is blocked by #9, which is no project/u);
});

const unsplit =
  "From: `main`\n\n## Goal\n\nx\n\n## Design\n\ny\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nz\n";

test("an open blocker without the project label is a wait", () => {
  setGraph(unsplit, [], [blocker(9, "OPEN", "Fix the parser.\n", [])]);
  writeFileSync(
    branchesJson,
    `${JSON.stringify({ data: { repository: { ro: null, mo: { totalCount: 0 }, po: { nodes: [] } } } })}\n`,
  );
  try {
    const { parent } = view();
    assert.deepEqual(
      [parent.waitsOn[0].project, parent.waitsOn[0].base, parent.waitsOn[0].merged],
      [false, null, false],
    );
    assert.equal(parent.startable, false);
    const result = run(["-R", "test/repo", "1", "--next"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /"next":"user"/u);
    assert.match(result.stdout, /"why":"waits"/u);
  } finally {
    setBranches("IDENTICAL", []);
  }
});

test("a plain blocker closed as completed lets the project split", () => {
  setGraph(unsplit, [], [blocker(9, "CLOSED", "Fix the parser.\n", [], "COMPLETED")]);
  writeFileSync(
    branchesJson,
    `${JSON.stringify({ data: { repository: { ro: null, mo: { totalCount: 0 }, po: { nodes: [] } } } })}\n`,
  );
  try {
    const result = run(["-R", "test/repo", "1", "--next"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /"next":"split"/u);
  } finally {
    setBranches("IDENTICAL", []);
  }
});

test("--order takes an open plain blocker as a leaf and reads no query for it", () => {
  setGraph(project(2), [issue(2, "ready", "none")], [blocker(9, "OPEN", "Fix the parser.\n", [])]);
  const result = run(["-R", "test/repo", "1", "--order"]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).list, [2]);
});

test("an open blocker that is a sub-issue of a project fails with is blocked by #9, a sub-issue of #8", () => {
  setGraph(
    project(2),
    [issue(2, "ready", "none")],
    [
      {
        ...blocker(9, "OPEN", "## Goal\n\nx\n", []),
        parent: { number: 8, labels: { nodes: [{ name: "project" }] } },
      },
    ],
  );
  const result = run(["-R", "test/repo", "1"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /#1 is blocked by #9, a sub-issue of #8/u);
});

test("an open blocker that is a sub-issue of a plain issue is a wait", () => {
  setGraph(
    unsplit,
    [],
    [
      {
        ...blocker(9, "OPEN", "Fix the parser.\n", []),
        parent: { number: 8, labels: { nodes: [] } },
      },
    ],
  );
  writeFileSync(
    branchesJson,
    `${JSON.stringify({ data: { repository: { ro: null, mo: { totalCount: 0 }, po: { nodes: [] } } } })}\n`,
  );
  try {
    const result = run(["-R", "test/repo", "1", "--next"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /"why":"waits"/u);
  } finally {
    setBranches("IDENTICAL", []);
  }
});

test("a closed blocker is taken as it is", () => {
  setGraph(
    project(2),
    [issue(2, "ready", "none")],
    [blocker(9, "CLOSED", oldBody, [], "COMPLETED")],
  );
  assert.equal(view().parent.waitsOn[0].merged, true);
});

test("a blocker closed as not planned is no merge", () => {
  setGraph(project(), [], [blocker(9, "CLOSED", oldBody, [], "NOT_PLANNED")]);
  const { parent } = view();
  assert.equal(parent.waitsOn[0].merged, false);
  assert.equal(parent.startable, false);
});

test("--order reads no query for a closed blocker", () => {
  setGraph(
    project(2),
    [issue(2, "ready", "none")],
    [blocker(9, "CLOSED", "From: `main`\n\n## Goal\n\nx\n", [], "COMPLETED")],
  );
  const result = run(["-R", "test/repo", "1", "--order"]);
  assert.equal(result.status, 0, result.stderr);
});

test("waitedOnBy holds the parents labelled project", () => {
  setGraph(
    project(2),
    [issue(2, "ready", "none")],
    [],
    [
      { number: 10, labels: { nodes: [{ name: "project" }] } },
      { number: 11, labels: { nodes: [] } },
    ],
  );
  assert.deepEqual(view().parent.waitedOnBy, [10]);
});

test("base is pj/<number> on the parent and on each project it waits on", () => {
  setGraph(
    project(2),
    [issue(2, "ready", "none")],
    [blocker(9, "OPEN", "From: `develop`\n\n## Goal\n\nx\n", ["project"])],
  );
  const { parent } = view();
  assert.deepEqual([parent.base, parent.from], ["pj/1", "main"]);
  assert.equal(parent.waitsOn[0].base, "pj/9");
});
