import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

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

const DECISION =
  "### D1. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- [x] `bar` (recommended)\n  - the export is `bar`\n- [ ] `baz`\n  - the export is `baz`\n";

const FENCED =
  "## Goal\n\nRename foo.\n\n## Design\n\nNew design.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.";

const proposal = (approval: string, decisions = DECISION): string =>
  `**[pj-auto]** Split proposal\nWaits on: none\n\n## Tasks\n\n### T1. Rename foo\n\nAfter: none\nJudged alone: the rename.\n\n## Parent\n\n<details>\n<summary>Design changes</summary>\n\n\`\`\`\`markdown\n${FENCED}\n\`\`\`\`\n\n</details>\n\n## Edges\n\nNone.\n\n## Roadmap\n\nNo roadmap task.\n\n## Decisions\n\n${decisions}\n## Approval\n\n${approval}\n`;

type Comment = { readonly createdAt: string; readonly body: string };

const comment = (createdAt: string, body: string): Comment => ({ createdAt, body });

const setGraph = (comments: readonly Comment[]): void => {
  const parent = {
    number: 1,
    url: "https://github.com/test/repo/issues/1",
    title: "Project",
    state: "OPEN",
    stateReason: null,
    updatedAt: "2000-01-01T00:00:00Z",
    body: PARENT_BODY,
    labels: { nodes: [{ name: "project" }] },
    blockedBy: { nodes: [] },
    blocking: { nodes: [] },
    subIssues: { totalCount: 0, nodes: [] },
    comments: {
      nodes: comments.map((c, k) => ({
        url: `https://github.com/test/repo/issues/1#issuecomment-${k + 1}`,
        createdAt: c.createdAt,
        updatedAt: c.createdAt,
        body: c.body,
      })),
    },
  };
  writeFileSync(issuesJson, `${JSON.stringify({ data: { repository: { issue: parent } } })}\n`);
};

const APPROVED = proposal("- [x] File this split");

test("project.sh 1 prints parent.split from the parent's comments", () => {
  setGraph([]);
  const none = run(["-R", "test/repo", "1"]);
  assert.equal(none.status, 0, none.stderr);
  assert.equal(JSON.parse(none.stdout).parent.split, null);
  setGraph([
    comment("2026-01-01T00:00:00Z", "Split it."),
    comment("2026-01-02T00:00:00Z", APPROVED),
  ]);
  const shown = run(["-R", "test/repo", "1"]);
  assert.equal(shown.status, 0, shown.stderr);
  assert.deepEqual(JSON.parse(shown.stdout).parent.split, {
    url: "https://github.com/test/repo/issues/1#issuecomment-2",
    createdAt: "2026-01-02T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    waitsOn: [],
    decisions: { total: 1, settled: 1, open: 0, contradictory: 0 },
    approved: true,
    stale: false,
  });
});

test("project.sh --proposal-lint - reads standard input and exits 0 on a failing proposal", () => {
  const failing = run(["--proposal-lint", "-"], APPROVED.replace("Waits on: none", "Waits on: 5"));
  assert.equal(failing.status, 0, failing.stderr);
  assert.deepEqual(JSON.parse(failing.stdout), { ok: false, reasons: ["waits"] });
  const passing = run(["--proposal-lint", "-"], APPROVED);
  assert.deepEqual(JSON.parse(passing.stdout), { ok: true, reasons: [] });
});

test("project.sh 1 --split-parent prints the spliced body", () => {
  setGraph([comment("2026-01-02T00:00:00Z", APPROVED)]);
  const spliced = run(["-R", "test/repo", "1", "--split-parent"]);
  assert.equal(spliced.status, 0, spliced.stderr);
  assert.equal(
    spliced.stdout,
    `From: \`main\`\n\n${FENCED.replace("## Decisions\n\nNone.", `## Decisions\n\n${DECISION.trimEnd()}`)}\n`,
  );
});

test("project.sh 1 --split-parent fails with has no split proposal", () => {
  setGraph([comment("2026-01-01T00:00:00Z", "Split it.")]);
  const failed = run(["-R", "test/repo", "1", "--split-parent"]);
  assert.notEqual(failed.status, 0);
  assert.equal(failed.stdout, "");
  assert.match(failed.stderr, /^project: #1 has no split proposal$/mu);
});

test("project.sh 1 --split-parent fails as not approved for an unticked box, a stale proposal and an open decision", () => {
  const cases: readonly (readonly [string, readonly Comment[]])[] = [
    ["unticked", [comment("2026-01-02T00:00:00Z", proposal("- [ ] File this split"))]],
    [
      "stale",
      [
        comment("2026-01-02T00:00:00Z", APPROVED),
        comment("2026-01-03T00:00:00Z", "Make it two tasks."),
      ],
    ],
    [
      "open",
      [
        comment(
          "2026-01-02T00:00:00Z",
          proposal("- [x] File this split", DECISION.replace("- [x]", "- [ ]")),
        ),
      ],
    ],
  ];
  for (const [name, comments] of cases) {
    setGraph(comments);
    const failed = run(["-R", "test/repo", "1", "--split-parent"]);
    assert.notEqual(failed.status, 0, name);
    assert.equal(failed.stdout, "", name);
    assert.match(failed.stderr, /^project: the split proposal of #1 is not approved$/mu, name);
  }
});
