import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { SPLIT_SECTIONS_FIX } from "../plugins/annetaan/scripts/pure/split-file.ts";

const script = join(import.meta.dirname, "../plugins/annetaan/scripts/project.sh");

const tmp = mkdtempSync(join(tmpdir(), "project-split-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const work = join(tmp, "work");
const issuesJson = join(tmp, "issues.json");
mkdirSync(home);
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
if [ "$1 $2" = "pr list" ]; then
  echo '[]'
  exit 0
fi
if [ "$1 $2" = "api graphql" ]; then
  for arg in "$@"; do
    case "$arg" in
      query=*"updatedAt body"*) cat '${issuesJson}'; exit 0 ;;
      query=*"ro: ref("*) echo '{"data":{"repository":{"ro":{"compare":{"status":"IDENTICAL"}},"mo":{"totalCount":0},"po":{"nodes":[]}}}}'; exit 0 ;;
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
writeFileSync(join(work, "README.md"), "x\n");
git(work, "add", "README.md");
git(work, "commit", "-q", "-m", "init");
git(work, "remote", "add", "origin", "../origin.git");
git(work, "push", "-q", "origin", "main", "main:refs/heads/pj/1");

const run = (args: readonly string[], input?: string) =>
  spawnSync("bash", [script, ...args], { cwd: work, env, encoding: "utf8", input });

const PARENT_BODY =
  "From: `main`\n\n## Goal\n\nRename foo.\n\n## Design\n\nOld design.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n";

const decision = (n: number, box: string): string =>
  `### D${n}. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- [${box}] \`bar\` (recommended)\n  - the export is \`bar\`\n- [ ] \`baz\`\n  - the export is \`baz\`\n`;

const FENCED =
  "## Goal\n\nRename foo.\n\n## Design\n\nNew design.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.";

const split = (tasks: string, decisions: string): string =>
  `## Tasks\n\n${tasks}\n\n## Parent\n\n\`\`\`\`markdown\n${FENCED}\n\`\`\`\`\n\n## Edges\n\nNone.\n\n## Roadmap\n\nNo roadmap task.\n\n## Decisions\n\n${decisions}\n`;

const TASKS = split("### T1. Rename foo\n\nAfter: none\nJudged alone: the rename.\n", "None.");

const DECIDE = split("None.\n\nThe rename turns on the name.", decision(1, " "));

const setGraph = (body: string): void => {
  const parent = {
    number: 1,
    url: "https://github.com/test/repo/issues/1",
    title: "Project",
    state: "OPEN",
    stateReason: null,
    updatedAt: "2000-01-01T00:00:00Z",
    body,
    labels: { nodes: [{ name: "project" }] },
    blockedBy: { nodes: [] },
    blocking: { nodes: [] },
    subIssues: { totalCount: 0, nodes: [] },
  };
  writeFileSync(issuesJson, `${JSON.stringify({ data: { repository: { issue: parent } } })}\n`);
};

const splitFile = (text: string): string => {
  const file = join(tmp, "split.md");
  writeFileSync(file, text);
  return file;
};

test("project.sh 1 prints no split field on the parent", () => {
  setGraph(PARENT_BODY);
  const shown = run(["-R", "test/repo", "1"]);
  assert.equal(shown.status, 0, shown.stderr);
  const parent = JSON.parse(shown.stdout).parent;
  assert.equal(parent.number, 1);
  assert.equal("split" in parent, false);
});

test("project.sh --split-lint - reads standard input and exits 0 with its outcome", () => {
  const failing = run(["--split-lint", "-"], TASKS.replace("## Roadmap", "## Road map"));
  assert.equal(failing.status, 0, failing.stderr);
  assert.deepEqual(JSON.parse(failing.stdout), {
    ok: false,
    reasons: [{ code: "sections", fix: SPLIT_SECTIONS_FIX }],
    outcome: null,
  });
  assert.match(
    SPLIT_SECTIONS_FIX,
    /`## Tasks`, `## Parent`, `## Edges`, `## Roadmap`, `## Decisions`, in this order/u,
  );
  const tasks = run(["--split-lint", "-"], TASKS);
  assert.equal(tasks.status, 0, tasks.stderr);
  assert.deepEqual(JSON.parse(tasks.stdout), { ok: true, reasons: [], outcome: "tasks" });
  const decide = run(["--split-lint", "-"], DECIDE);
  assert.deepEqual(JSON.parse(decide.stdout), { ok: true, reasons: [], outcome: "decide" });
});

test("project.sh 1 --split-parent <file> prints the spliced body", () => {
  setGraph(PARENT_BODY);
  const spliced = run(["-R", "test/repo", "1", "--split-parent", splitFile(DECIDE)]);
  assert.equal(spliced.status, 0, spliced.stderr);
  assert.equal(
    spliced.stdout,
    `From: \`main\`\n\n${FENCED.replace("## Decisions\n\nNone.", `## Decisions\n\n${decision(1, " ").trimEnd()}`)}\n`,
  );
});

test("project.sh 1 --split-parent <file> fails on a decision not above the parent's highest", () => {
  setGraph(PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${decision(1, "x")}`));
  const failed = run(["-R", "test/repo", "1", "--split-parent", splitFile(DECIDE)]);
  assert.notEqual(failed.status, 0);
  assert.equal(failed.stdout, "");
  assert.match(failed.stderr, /^project: the split's D1 is not above the parent's highest, D1$/mu);
});

test("project.sh 1 --split-parent fails on a missing file", () => {
  setGraph(PARENT_BODY);
  const missing = join(tmp, "no-such-split.md");
  const failed = run(["-R", "test/repo", "1", "--split-parent", missing]);
  assert.notEqual(failed.status, 0);
  assert.equal(failed.stdout, "");
  assert.match(failed.stderr, new RegExp(`^project: no such file: ${missing}$`, "mu"));
});
