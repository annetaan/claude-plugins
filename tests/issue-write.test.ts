import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { codesOf } from "./lint-codes.ts";
import { MARKERS, markerProblem } from "../plugins/annetaan/scripts/pure/comment-markers.ts";
import { LABELS } from "../plugins/annetaan/scripts/issue.ts";

const scripts = join(import.meta.dirname, "../plugins/annetaan/scripts");
const script = join(scripts, "issue.sh");

const tmp = mkdtempSync(join(tmpdir(), "issue-write-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
FAKE='${fake}'
case "$1 $2" in
  "api graphql")
    for arg in "$@"; do
      case "$arg" in
        query=*"updatedAt body"*)
          for n in "$@"; do case "$n" in n=*) echo "graphql $n" >> "$FAKE/project.log" ;; esac; done
          if [ -e "$FAKE/graphql-fail" ]; then echo "graphql failed" >&2; exit 1; fi
          if [ -e "$FAKE/graphql-fail-after" ]; then
            left=$(cat "$FAKE/graphql-fail-after")
            if [ "$left" -le 0 ]; then echo "graphql failed" >&2; exit 1; fi
            echo $((left - 1)) > "$FAKE/graphql-fail-after"
          fi
          if [ -e "$FAKE/bump" ]; then
            sed -i.bak 's/2026-01-01T00:00:00Z/2026-02-02T00:00:00Z/' "$FAKE/view-1"
          fi
          cat "$FAKE/graphql"; exit 0 ;;
        query=*"userContentEdits(first:"*)
          for n in "$@"; do case "$n" in n=*) echo "edits $n" >> "$FAKE/project.log"; cat "$FAKE/edits-\${n#n=}" ;; esac; done
          exit 0 ;;
        query=*"ro: ref("*)
          echo '{"data":{"repository":{"ro":{"compare":{"status":"IDENTICAL"}},"mo":{"totalCount":0},"po":{"nodes":[]}}}}'; exit 0 ;;
      esac
    done
    echo "unexpected query" >&2; exit 1 ;;
  "repo view") echo o/r; exit 0 ;;
  "pr list") echo '[]'; exit 0 ;;
  "api user") if [ -e "$FAKE/login" ]; then cat "$FAKE/login"; else echo me; fi; exit 0 ;;
esac
echo "$*" >> "$FAKE/gh.log"
case "$1 $2" in
  "issue view")
    case "$3" in
      https://github.com/o/r/issues/*) cat "$FAKE/view-\${3##*/}" ;;
      https://*) cat "$FAKE/view-other-\${3##*/}" ;;
      *) cat "$FAKE/view-$3" ;;
    esac ;;
  "label create")
    if grep -qxF -- "$3" "$FAKE/labels"; then
      echo "label with name \\"$3\\" already exists; use \\\`--force\\\` to update its color and description" >&2
      exit 1
    fi ;;
  "issue create")
    if [ -e "$FAKE/create-fail" ]; then echo "the repository has disabled issues" >&2; exit 1; fi
    case " $* " in *" --body-file - "*) cat > "$FAKE/body-$(cat "$FAKE/next")" ;; esac
    echo "https://github.com/o/r/issues/$(cat "$FAKE/next")" ;;
  "issue edit")
    if [ -e "$FAKE/view-$3.after" ]; then cp "$FAKE/view-$3.after" "$FAKE/view-$3"; fi
    case " $* " in *" --body-file - "*) cat > "$FAKE/body-$3" ;; esac ;;
  "issue comment")
    case " $* " in *" --body-file - "*) cat > "$FAKE/posted-$3" ;; esac
    echo "https://github.com/o/r/issues/$3#issuecomment-1" ;;
  "issue close") ;;
  "api -X")
    case " $* " in *" body=@- "*) cat > "$FAKE/patched" ;; esac ;;
  "api repos/{owner}/{repo}/issues/"*)
    jq="\${@: -1}"; marker="\${jq#*startswith(\\"}"; marker="\${marker%%\\")*}"
    grep -F -- "\\"body\\":\\"$marker" "$FAKE/comments" || true ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

writeFileSync(
  join(bin, "hc"),
  `#!/usr/bin/env bash
FAKE='${fake}'
echo "$*" >> "$FAKE/hc.log"
if [ ! -e "$FAKE/terminal" ]; then echo '{"error":{"kind":"not_found","message":"no terminal"}}' >&2; exit 3; fi
cat "$FAKE/terminal"
`,
  { mode: 0o755 },
);

const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "HC_TERMINAL_ID")),
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
};

type Ran = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

const issueWith = (more: Readonly<Record<string, string>>, ...args: readonly string[]): Ran => {
  const result = spawnSync("bash", [script, ...args], {
    cwd: tmp,
    env: { ...env, ...more },
    encoding: "utf8",
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

const issue = (...args: readonly string[]): Ran => issueWith({}, ...args);

const inTerminal = (...args: readonly string[]): Ran =>
  issueWith({ HC_TERMINAL_ID: "t3" }, ...args);

const terminal = (labels: Readonly<Record<string, string>> | null): void => {
  rmSync(join(fake, "terminal"), { force: true });
  rmSync(join(fake, "hc.log"), { force: true });
  if (labels !== null) {
    writeFileSync(
      join(fake, "terminal"),
      `${JSON.stringify({ address: "t3", created_ms: 1, labels })}\n`,
    );
  }
};

const driveRun = (n: number): Readonly<Record<string, string>> => ({
  "annetaan.ex-drive": "run",
  "annetaan.ex-drive.issue": String(n),
});

const printed = (result: Ran): Record<string, unknown> => {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const read = (path: string): string => readFileSync(path, "utf8");

const lines = (path: string): readonly string[] =>
  read(path)
    .split("\n")
    .filter((l) => l !== "");

const ghLog = (): readonly string[] => lines(join(fake, "gh.log"));

const projectLog = (): readonly string[] => lines(join(fake, "project.log"));

const writes = (): readonly string[] => ghLog().filter((l) => !l.startsWith("issue view "));

const logged = (line: string): boolean => ghLog().includes(line);

const clearLog = (): void => {
  writeFileSync(join(fake, "gh.log"), "");
};

const view = (n: number, state: string, label: string, parent: number | null): void => {
  writeFileSync(
    join(fake, `view-${n}`),
    `${JSON.stringify({
      state,
      updatedAt: "2026-01-01T00:00:00Z",
      labels: label === "" ? [] : [{ name: label }],
      parent: parent === null ? null : { number: parent },
      body: `GitHub body of #${n}`,
    })}\n`,
  );
};

const takeView = (
  n: number,
  {
    state = "OPEN",
    labels = [],
    assignees = [],
    parent = null,
    subIssues = 0,
    url = `https://github.com/o/r/issues/${n}`,
  }: {
    readonly state?: string;
    readonly labels?: readonly string[];
    readonly assignees?: readonly string[];
    readonly parent?: string | null;
    readonly subIssues?: number;
    readonly url?: string;
  } = {},
  file = `view-${n}`,
): void => {
  writeFileSync(
    join(fake, file),
    `${JSON.stringify({
      number: n,
      url,
      state,
      labels: labels.map((name) => ({ name })),
      assignees: assignees.map((login) => ({ login })),
      parent:
        parent === null
          ? null
          : { number: Number.parseInt(parent.slice(parent.lastIndexOf("/") + 1), 10), url: parent },
      subIssuesSummary: { completed: 0, percentCompleted: 0, total: subIssues },
    })}\n`,
  );
};

const openDecision = `### D1. Does the admin screen show the retry count?

Only you know: whether the people who run the admin screen need the count.

- [ ] Show it (recommended)
  Adds a column to \`src/admin.ts\`.
- [ ] Hide it
  Leaves \`src/admin.ts\` as it is.
`;

const subBody = (criteria: string, decisions: string): string => `## Goal

Sign-out stops emptying what the page fetched once.

## Design

- \`src/session.ts\` (changed): \`signOut\` clears only the entries the session owns

## Acceptance criteria

- ${criteria}

## Decisions

${decisions}
## Out of scope

The admin screen.
`;

const goodCriteria = "sign out, then sign in again: `npm test -- signin` prints `3 passed`";

type Node = {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly body: string;
  readonly blockedBy: readonly number[];
};

const projectJson = (parentBody: string, nodes: readonly Node[], state = "OPEN"): string =>
  JSON.stringify({
    data: {
      repository: {
        issue: {
          number: 1,
          url: "https://github.com/o/r/issues/1",
          title: "Project",
          state,
          stateReason: null,
          updatedAt: "2026-01-01T00:00:00Z",
          body: parentBody,
          labels: { nodes: [{ name: "project" }] },
          blockedBy: { nodes: [] },
          blocking: { nodes: [] },
          subIssues: {
            totalCount: nodes.length,
            nodes: nodes.map((node) => ({
              number: node.number,
              url: `https://github.com/o/r/issues/${node.number}`,
              title: node.title,
              state: node.state,
              stateReason: node.state === "CLOSED" ? "COMPLETED" : null,
              updatedAt: "2026-01-01T00:00:00Z",
              body: node.body,
              labels: { nodes: [] },
              blockedBy: {
                nodes: node.blockedBy.map((m) => ({
                  number: m,
                  state: "OPEN",
                  parent: { number: 1 },
                })),
              },
              blocking: {
                nodes: nodes
                  .filter((other) => other.blockedBy.includes(node.number))
                  .map((other) => ({ number: other.number })),
              },
            })),
          },
        },
      },
    },
  });

const parentBody = "From: `main`\n\n## Order\n\n1. #3\n\n## Goal\n\nG.\n";

const acyclic = projectJson(parentBody, [
  {
    number: 2,
    title: "A",
    state: "OPEN",
    body: subBody(goodCriteria, openDecision),
    blockedBy: [],
  },
  { number: 3, title: "B", state: "OPEN", body: subBody(goodCriteria, "None.\n"), blockedBy: [] },
  {
    number: 5,
    title: "C",
    state: "CLOSED",
    body: subBody(goodCriteria, openDecision),
    blockedBy: [],
  },
]);

const cyclic = projectJson(parentBody, [
  { number: 2, title: "Two", state: "OPEN", body: "", blockedBy: [3] },
  { number: 3, title: "Three", state: "OPEN", body: "", blockedBy: [2] },
]);

const setup = (): void => {
  rmSync(fake, { recursive: true, force: true });
  for (const name of readdirSync(tmp)) {
    if (name.endsWith(".github")) {
      rmSync(join(tmp, name));
    }
  }
  mkdirSync(fake);
  for (const name of ["gh.log", "project.log", "labels", "comments"]) {
    writeFileSync(join(fake, name), "");
  }
  writeFileSync(join(fake, "next"), "7\n");
  writeFileSync(join(fake, "graphql"), acyclic);
  view(1, "OPEN", "project", null);
  view(2, "OPEN", "", 1);
  view(3, "OPEN", "", 1);
  view(5, "CLOSED", "", 1);
  view(6, "CLOSED", "project", null);
  view(9, "OPEN", "", null);
};

const file = (name: string, text: string): string => {
  const path = join(tmp, name);
  writeFileSync(path, text);
  return path;
};

const bodyMd = file("body.md", "## Goal\n\nRetry failed jobs.\n");
const parentMd = file(
  "parent.md",
  "## Goal\n\nRetry failed jobs.\n\n## Design\n\nA retry loop.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n",
);
const passMd = file("pass.md", subBody(goodCriteria, "None.\n"));
const openMd = file("open.md", subBody(goodCriteria, openDecision));
const badMd = file("bad.md", subBody("sign out, then sign in again", openDecision));
const stubMd = file(
  "stub.md",
  "## Goal\n\nFound while working on #2.\n\n## Design\n\nTo be drawn.\n\n## Acceptance criteria\n\nTo be drawn.\n\n## Decisions\n\nTo be drawn.\n\n## Out of scope\n\nTo be drawn.\n",
);
const nodesignMd = file(
  "nodesign.md",
  "## Goal\n\nG.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n",
);
const markedMd = file("marked.md", "**[pj-auto]** Resolved by the rewrite of #2.\n");
const plainMd = file("plain.md", "No marker here.\n");
const handoverMd = file(
  "handover.md",
  "**[pj-auto]** Handover notes\n- bash tests/run.sh runs the tests\n",
);

const parentOpenMd = file(
  "parent-open.md",
  `From: \`main\`\n\n${read(parentMd).replace("## Decisions\n\nNone.\n", `## Decisions\n\n${openDecision}`)}`,
);

test("comment-markers.ts and issue.ts import MARKERS, markerProblem and LABELS, run no command, keep every label description within 100 characters, and match the Labels table", () => {
  setup();
  assert.deepEqual(MARKERS, [
    "**[pj-auto]**",
    "**[cleanup]**",
    "**[workflow]**",
    "**[ex-deps]**",
    "**[explain-decisions]**",
    "**[ex-drive]**",
  ]);
  assert.equal(markerProblem(markedMd, read(markedMd)), null);
  assert.equal(markerProblem(plainMd, read(plainMd)), `${plainMd} does not start with a marker`);
  const long = Object.entries(LABELS).filter(([, [, text]]) => text.length > 100);
  assert.deepEqual(long, []);
  const doc = read(join(import.meta.dirname, "../plugins/annetaan/shared/between-skills.md"));
  const section = doc.split("## Labels\n")[1]?.split("\n## ")[0] ?? "";
  const rows = Object.fromEntries(
    [...section.matchAll(/^\| `([^`]+)` \| (.+) \|$/gm)].map((m) => [m[1], m[2]]),
  );
  const want = Object.fromEntries(Object.entries(LABELS).map(([name, [, text]]) => [name, text]));
  assert.deepEqual(rows, want);
  assert.deepEqual(ghLog(), []);
  assert.deepEqual(projectLog(), []);
});

test("label adds and removes in one call and reuses an existing label", () => {
  setup();
  writeFileSync(join(fake, "labels"), "ready\n");
  assert.equal(
    printed(issue("label", "2", "--add", "ready,blocker", "--remove", "doing"))["status"],
    "ok",
  );
  assert.ok(
    logged(
      "label create ready --color 0E8A16 --description Every decision is settled and the body is complete for its day. pj-auto can work on it.",
    ),
  );
  assert.ok(
    logged(
      "label create blocker --color B60205 --description pj-auto stopped on this. Settle it before anything else.",
    ),
  );
  assert.ok(!ghLog().some((l) => l.startsWith("label create doing")));
  assert.ok(!ghLog().some((l) => l.includes("--force")));
  assert.equal(writes().at(-1), "issue edit 2 --add-label ready,blocker --remove-label doing");
  assert.equal(ghLog().filter((l) => l.startsWith("issue edit")).length, 1);
});

const doingDescription =
  "Work has started: a pj parent split into sub-issues, or an issue or a project a person's run took.";

const assignThenLabel = (n: number): readonly string[] => [
  `issue edit ${n} --add-assignee me`,
  `issue edit ${n} --add-label doing`,
];

const edits = (): readonly string[] => ghLog().filter((l) => l.startsWith("issue edit"));

test("take assigns the issue to the user's login, then labels it doing, creating the label when missing", () => {
  setup();
  takeView(12);
  const out = printed(issue("take", "12"));
  assert.deepEqual(
    [out["status"], out["number"], out["url"]],
    ["ok", 12, "https://github.com/o/r/issues/12"],
  );
  assert.ok(logged(`label create doing --color 1D76DB --description ${doingDescription}`));
  assert.deepEqual(edits(), assignThenLabel(12));
});

test("take reuses an existing doing label", () => {
  setup();
  writeFileSync(join(fake, "labels"), "doing\n");
  takeView(12);
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.ok(!ghLog().some((l) => l.includes("--force")));
  assert.deepEqual(edits(), assignThenLabel(12));
});

test("take accepts the issue URL of this repository and refuses another repository's with other-repo", () => {
  setup();
  takeView(12);
  for (const url of ["https://github.com/o/r/issues/12", "https://github.com/O/R/issues/12/"]) {
    clearLog();
    const out = printed(issue("take", url));
    assert.deepEqual([out["status"], out["number"]], ["ok", 12], url);
    assert.deepEqual(edits(), assignThenLabel(12), url);
  }
  clearLog();
  const out = printed(issue("take", "https://github.com/x/y/issues/12"));
  assert.deepEqual(
    [out["status"], out["reason"], out["message"]],
    ["stop", "other-repo", "#12 is an issue of x/y, not of o/r"],
  );
  assert.deepEqual(ghLog(), []);
});

test("take stops closed, not-an-issue and project, and writes nothing", () => {
  setup();
  takeView(12, { state: "CLOSED" });
  takeView(13, { url: "https://github.com/o/r/pull/13" });
  takeView(14, { labels: ["project"], subIssues: 2 });
  takeView(15, { parent: "https://github.com/o/r/issues/1" });
  takeView(16, { url: "https://github.com/o/issues/pull/16" });
  takeView(17, { url: "https://github.com/issues/r/pull/17" });
  const cases: readonly (readonly [string, string, string])[] = [
    ["12", "closed", "#12 is closed"],
    ["13", "not-an-issue", "#13 is a pull request"],
    ["14", "project", "#14 is labelled project and has sub-issues: pj-auto drives that project"],
    ["15", "project", "#15 belongs to a pj project (#1 is labelled project)"],
    ["16", "not-an-issue", "#16 is a pull request"],
    ["17", "not-an-issue", "#17 is a pull request"],
  ];
  for (const [n, reason, message] of cases) {
    const out = printed(issue("take", n));
    assert.deepEqual([out["status"], out["reason"], out["message"]], ["stop", reason, message]);
  }
  assert.ok(logged("issue view https://github.com/o/r/issues/1 --json labels"));
  assert.deepEqual(writes(), []);
});

test("take stops closed, not-an-issue and project on the issue before it reads the parent", () => {
  setup();
  const parent = "https://github.com/x/private/issues/2";
  takeView(12, { state: "CLOSED", parent });
  takeView(13, { url: "https://github.com/o/r/pull/13", parent });
  takeView(14, { labels: ["project"], subIssues: 1, parent });
  const cases: readonly (readonly [string, string])[] = [
    ["12", "closed"],
    ["13", "not-an-issue"],
    ["14", "project"],
  ];
  for (const [n, reason] of cases) {
    const out = printed(issue("take", n));
    assert.deepEqual([out["status"], out["reason"]], ["stop", reason]);
  }
  assert.ok(!logged(`issue view ${parent} --json labels`));
});

test("take on a project issue with no sub-issue assigns it to the user and adds doing, as for any issue", () => {
  setup();
  takeView(14, { labels: ["project"] });
  const out = printed(issue("take", "14"));
  assert.deepEqual(
    [out["status"], out["number"], out["url"]],
    ["ok", 14, "https://github.com/o/r/issues/14"],
  );
  assert.ok(
    logged("issue view 14 --json number,url,state,labels,parent,assignees,subIssuesSummary"),
  );
  assert.deepEqual(edits(), assignThenLabel(14));
});

test("take stops project on a project issue that has a sub-issue, and writes nothing", () => {
  setup();
  takeView(14, { labels: ["project"], subIssues: 1 });
  const out = printed(issue("take", "14"));
  assert.deepEqual(
    [out["status"], out["reason"], out["message"]],
    ["stop", "project", "#14 is labelled project and has sub-issues: pj-auto drives that project"],
  );
  assert.deepEqual(writes(), []);
});

test("take on a sub-issue of a parent not labelled project writes", () => {
  setup();
  takeView(15, { parent: "https://github.com/o/r/issues/9" });
  const out = printed(issue("take", "15"));
  assert.deepEqual([out["status"], out["number"]], ["ok", 15]);
  assert.ok(logged("issue view https://github.com/o/r/issues/9 --json labels"));
  assert.deepEqual(edits(), assignThenLabel(15));
});

test("take reads a parent in another repository by its URL, not this repository's issue of the same number", () => {
  setup();
  takeView(15, { parent: "https://github.com/x/y/issues/1" });
  writeFileSync(join(fake, "view-other-1"), `${JSON.stringify({ labels: [] })}\n`);
  assert.equal(printed(issue("take", "15"))["status"], "ok");
  assert.ok(logged("issue view https://github.com/x/y/issues/1 --json labels"));
  assert.ok(!logged("issue view 1 --json labels"));
});

test("take assigns the login gh api user reads, reads the assignees and labels again, and only then adds doing", () => {
  setup();
  writeFileSync(join(fake, "login"), "octo\n");
  takeView(12);
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.deepEqual(ghLog(), [
    "issue view 12 --json number,url,state,labels,parent,assignees,subIssuesSummary",
    "issue edit 12 --add-assignee octo",
    "issue view 12 --json assignees,labels",
    `label create doing --color 1D76DB --description ${doingDescription}`,
    "issue edit 12 --add-label doing",
  ]);
});

const askStop = {
  status: "stop",
  reason: "ask",
  message: "#12 is labelled ask: it waits on an answer. Remove the label once it is answered",
};

test("take stops ask on an issue labelled ask and assigned to nobody, and writes nothing", () => {
  setup();
  for (const labels of [["ask"], ["ask", "doing"]]) {
    clearLog();
    takeView(12, { labels });
    assert.deepEqual(printed(issue("take", "12")), askStop);
    assert.deepEqual(writes(), []);
  }
});

test("take on an issue labelled ask and assigned to the user adds only doing", () => {
  setup();
  takeView(12, { assignees: ["me"], labels: ["ask"] });
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.deepEqual(edits(), ["issue edit 12 --add-label doing"]);
});

test("take that finds ask on its second read takes the user's login off, stops ask and never adds doing", () => {
  setup();
  takeView(12);
  takeView(12, { assignees: ["me"], labels: ["ask"] }, "view-12.after");
  assert.deepEqual(printed(issue("take", "12")), askStop);
  assert.deepEqual(edits(), [
    "issue edit 12 --add-assignee me",
    "issue edit 12 --remove-assignee me",
  ]);
});

test("take stops assigned on an issue someone else is assigned to, with self when the user is too, and writes nothing", () => {
  setup();
  takeView(12, { assignees: ["Alice"] });
  takeView(13, { assignees: ["alice", "ME"], labels: ["doing"] });
  takeView(14, { assignees: ["bob", "carol"] });
  const cases: readonly (readonly [string, readonly string[], boolean, string])[] = [
    ["12", ["Alice"], false, "#12 is assigned to Alice"],
    ["13", ["alice"], true, "#13 is assigned to alice"],
    ["14", ["bob", "carol"], false, "#14 is assigned to bob, carol"],
  ];
  for (const [n, assignees, self, message] of cases) {
    const out = printed(issue("take", n));
    assert.deepEqual(out, {
      status: "stop",
      reason: "assigned",
      message,
      login: "me",
      assignees,
      self,
    });
  }
  assert.deepEqual(writes(), []);
});

test("take on an issue the user alone is assigned to and labelled doing prints ok and writes nothing", () => {
  setup();
  takeView(12, { assignees: ["Me"], labels: ["doing"] });
  const out = printed(issue("take", "12"));
  assert.deepEqual(out, { status: "ok", number: 12, url: "https://github.com/o/r/issues/12" });
  assert.deepEqual(ghLog(), [
    "issue view 12 --json number,url,state,labels,parent,assignees,subIssuesSummary",
  ]);
});

test("take on an issue missing only doing or only the user's assignment writes only that one", () => {
  setup();
  takeView(12, { assignees: ["me"] });
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.deepEqual(writes(), [
    `label create doing --color 1D76DB --description ${doingDescription}`,
    "issue edit 12 --add-label doing",
  ]);
  clearLog();
  takeView(13, { labels: ["doing"] });
  assert.equal(printed(issue("take", "13"))["status"], "ok");
  assert.deepEqual(writes(), ["issue edit 13 --add-assignee me"]);
});

test("take that finds another assignee on its second read stops assigned with self after one write", () => {
  setup();
  takeView(12);
  takeView(12, { assignees: ["me", "bob"], labels: ["ask"] }, "view-12.after");
  const out = printed(issue("take", "12"));
  assert.deepEqual(out, {
    status: "stop",
    reason: "assigned",
    message: "#12 is assigned to bob",
    login: "me",
    assignees: ["bob"],
    self: true,
  });
  assert.deepEqual(edits(), ["issue edit 12 --add-assignee me"]);
  assert.ok(logged("issue view 12 --json assignees,labels"));
});

test("take in the terminal of the drive's own run writes nothing and prints ok on the issue the drive claimed", () => {
  setup();
  terminal(driveRun(12));
  for (const labels of [["driving"], ["driving", "ask"]]) {
    clearLog();
    takeView(12, { assignees: ["Me"], labels });
    assert.deepEqual(printed(inTerminal("take", "https://github.com/o/r/issues/12")), {
      status: "ok",
      number: 12,
      url: "https://github.com/o/r/issues/12",
    });
    assert.deepEqual(writes(), []);
  }
  assert.deepEqual(lines(join(fake, "hc.log")), ["get --json t3", "get --json t3"]);
});

test("take in the terminal of the drive's own run stops not-driven when the drive holds the issue no more, and writes nothing", () => {
  setup();
  terminal(driveRun(12));
  const cases: readonly (readonly [readonly string[], readonly string[]])[] = [
    [[], ["driving"]],
    [[], []],
    [["me"], ["driving", "doing"]],
    [["me"], ["doing"]],
    [["me"], []],
  ];
  for (const [assignees, labels] of cases) {
    takeView(12, { assignees, labels });
    assert.deepEqual(printed(inTerminal("take", "12")), {
      status: "stop",
      reason: "not-driven",
      message: "#12 is no longer held by the drive that started this run",
    });
  }
  takeView(12, { labels: ["ask", "driving"] });
  assert.deepEqual(printed(inTerminal("take", "12")), askStop);
  takeView(12, { assignees: ["bob"], labels: ["driving"] });
  assert.equal(printed(inTerminal("take", "12"))["reason"], "assigned");
  assert.deepEqual(writes(), []);
});

test("take by a person adds doing to an own issue labelled driving, outside and inside a Herdr.app terminal", () => {
  setup();
  writeFileSync(join(fake, "labels"), "doing\n");
  takeView(12, { assignees: ["me"], labels: ["driving"] });
  terminal(null);
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.deepEqual(edits(), ["issue edit 12 --add-label doing"]);
  assert.ok(!existsSync(join(fake, "hc.log")), "no hc call without HC_TERMINAL_ID");
  for (const labels of [{}, driveRun(13), { ...driveRun(12), "annetaan.ex-drive": "drive" }]) {
    clearLog();
    terminal(labels);
    assert.equal(printed(inTerminal("take", "12"))["status"], "ok");
    assert.deepEqual(edits(), ["issue edit 12 --add-label doing"], JSON.stringify(labels));
  }
});

test("take fails and writes nothing when hc cannot read its terminal", () => {
  setup();
  terminal(null);
  takeView(12);
  const result = inTerminal("take", "12");
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^issue: hc get t3 failed: /mu);
  assert.deepEqual(writes(), []);
});

test("take refuses a malformed argument as a usage error", () => {
  setup();
  for (const arg of ["abc", "0", "#12", "https://github.com/o/r/pull/12"]) {
    const result = issue("take", arg);
    assert.equal(result.code, 1, arg);
    assert.equal(result.stdout, "", arg);
    assert.match(result.stderr, /^issue: argument ref: not /m, arg);
  }
  assert.deepEqual(ghLog(), []);
});

test("open files the issue labelled doing and assigned to @me in one write, creating the label when missing", () => {
  setup();
  const out = printed(issue("open", "--title", "Retry failed jobs", "--body", bodyMd));
  assert.deepEqual(
    [out["status"], out["number"], out["url"]],
    ["ok", 7, "https://github.com/o/r/issues/7"],
  );
  assert.deepEqual(writes(), [
    `label create doing --color 1D76DB --description ${doingDescription}`,
    `issue create --title Retry failed jobs --label doing --assignee @me --body-file ${bodyMd}`,
  ]);
});

test("open reuses an existing doing label", () => {
  setup();
  writeFileSync(join(fake, "labels"), "doing\n");
  assert.equal(printed(issue("open", "--title", "T", "--body", bodyMd))["status"], "ok");
  assert.ok(!ghLog().some((l) => l.includes("--force")));
  assert.equal(ghLog().filter((l) => l.startsWith("issue create")).length, 1);
});

test("open refuses an empty title or a missing body as a usage error and writes nothing", () => {
  setup();
  const cases: readonly (readonly [readonly string[], RegExp])[] = [
    [["--title", "", "--body", bodyMd], /^issue: argument --title: the title is empty$/m],
    [["--title", "  ", "--body", bodyMd], /^issue: argument --title: the title is empty$/m],
    [["--body", bodyMd], /^issue: the following arguments are required: --title$/m],
    [["--title", "T"], /^issue: the following arguments are required: --body$/m],
    [
      ["--title", "T", "--body", join(tmp, "missing.md")],
      /^issue: argument --body: no such file: /m,
    ],
  ];
  for (const [args, message] of cases) {
    const result = issue("open", ...args);
    assert.equal(result.code, 1, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
    assert.match(result.stderr, message, args.join(" "));
  }
  assert.deepEqual(ghLog(), []);
});

test("open exits 1 with gh's message when the issue cannot be filed", () => {
  setup();
  writeFileSync(join(fake, "create-fail"), "");
  const result = issue("open", "--title", "T", "--body", bodyMd);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(
    result.stderr,
    /^issue: gh issue create --title T --label doing --assignee @me --body-file \S+ failed: the repository has disabled issues$/m,
  );
});

test("comment posts a file that starts with the workflow marker", () => {
  setup();
  const split = file("split.md", "**[workflow]** This request holds three parts.\n");
  assert.equal(printed(issue("comment", "2", "--body", split))["status"], "ok");
  assert.deepEqual(writes(), [`issue comment 2 --body-file ${split}`]);
});

test("parent files the project with From and Roadmap above the body in one write", () => {
  setup();
  const out = printed(
    issue(
      "parent",
      "--title",
      "Retry",
      "--from",
      "main",
      "--blocked-by",
      "3,4",
      "--roadmap",
      "docs/roadmap.md",
      "Retry settings",
      "--body",
      parentMd,
    ),
  );
  assert.equal(out["status"], "ok", JSON.stringify(out));
  assert.equal(out["number"], 7);
  assert.equal(out["url"], "https://github.com/o/r/issues/7");
  assert.deepEqual(
    writes().map((l) => l.split(" ").slice(0, 3).join(" ")),
    ["label create project", "issue create --label"],
  );
  assert.ok(logged("issue create --label project --title Retry --body-file - --blocked-by 3,4"));
  assert.equal(
    read(join(fake, "body-7")),
    `From: \`main\`\nRoadmap: \`docs/roadmap.md\` Retry settings\n\n${read(parentMd)}`,
  );
});

test("a parent body that fails the parent lint stops lint", () => {
  setup();
  const out = printed(issue("parent", "--title", "Retry", "--from", "main", "--body", nodesignMd));
  assert.equal(out["reason"], "lint");
  assert.deepEqual(codesOf(out["reasons"]), ["sections"]);
  const edited = printed(
    issue("edit", "1", "--since", "2026-01-01T00:00:00Z", "--body", nodesignMd),
  );
  assert.equal(edited["reason"], "lint");
  assert.deepEqual(writes(), []);
  const sub = printed(
    issue("edit", "2", "--since", "2026-01-01T00:00:00Z", "--body", bodyMd, "--title", "Add retry"),
  );
  assert.equal(sub["status"], "ok");
  assert.ok(logged(`issue edit 2 --body-file ${bodyMd} --title Add retry`));
});

test("edit writes a parent body with an open decision while the parent has no sub-issue", () => {
  setup();
  writeFileSync(join(fake, "graphql"), projectJson(parentBody, []));
  const out = printed(
    issue("edit", "1", "--since", "2026-01-01T00:00:00Z", "--body", parentOpenMd),
  );
  assert.equal(out["status"], "ok");
  assert.deepEqual(projectLog(), ["graphql n=1"]);
  assert.deepEqual(writes(), [`issue edit 1 --body-file ${parentOpenMd}`]);
});

test("edit stops lint on a parent body with an open decision once the parent has a sub-issue", () => {
  setup();
  const out = printed(
    issue("edit", "1", "--since", "2026-01-01T00:00:00Z", "--body", parentOpenMd),
  );
  assert.deepEqual([out["reason"], codesOf(out["reasons"])], ["lint", ["decisions-open"]]);
  assert.deepEqual(writes(), []);
});

test("sub files a sub-issue and refuses a failing lint", () => {
  setup();
  writeFileSync(join(fake, "next"), "8\n");
  const out = printed(
    issue(
      "sub",
      "1",
      "--title",
      "Add retry",
      "--blocked-by",
      "2,3",
      "--blocking",
      "4",
      "--label",
      "blocker",
      "--body",
      passMd,
    ),
  );
  assert.equal(out["status"], "ok", JSON.stringify(out));
  assert.deepEqual([out["number"], out["url"]], [8, "https://github.com/o/r/issues/8"]);
  assert.ok(
    logged(
      "label create blocker --color B60205 --description pj-auto stopped on this. Settle it before anything else.",
    ),
  );
  assert.ok(
    logged(
      `issue create --parent 1 --title Add retry --body-file ${passMd} --blocked-by 2,3 --blocking 4 --label blocker`,
    ),
  );
  assert.deepEqual(projectLog(), ["graphql n=1", "graphql n=1"]);
  writeFileSync(join(fake, "project.log"), "");
  assert.equal(printed(issue("sub", "1", "--title", "Open", "--body", openMd))["status"], "ok");
  assert.deepEqual(projectLog(), []);
  assert.equal(printed(issue("sub", "1", "--title", "Stub", "--body", stubMd))["status"], "ok");
  clearLog();
  const bad = printed(issue("sub", "1", "--title", "Bad", "--body", badMd));
  assert.equal(bad["reason"], "lint");
  assert.deepEqual(codesOf(bad["reasons"]), ["criteria", "decisions-open"]);
  assert.deepEqual(ghLog(), []);
});

test("a cycle takes the edge back off and stops cycle", () => {
  setup();
  writeFileSync(join(fake, "next"), "8\n");
  writeFileSync(join(fake, "graphql"), cyclic);
  const out = printed(
    issue(
      "sub",
      "1",
      "--title",
      "Add retry",
      "--blocked-by",
      "2",
      "--blocking",
      "4",
      "--body",
      passMd,
    ),
  );
  assert.equal(out["reason"], "cycle", JSON.stringify(out));
  assert.deepEqual([out["number"], out["url"]], [8, "https://github.com/o/r/issues/8"]);
  assert.equal(writes().at(-1), "issue edit 8 --remove-blocked-by 2 --remove-blocking 4");
  clearLog();
  const related = printed(issue("relate", "2", "add", "3"));
  assert.equal(related["reason"], "cycle");
  assert.match(
    String(related["message"]),
    /project: .*have a cycle: #2 blocked by #3 blocked by #2/,
  );
  assert.deepEqual(writes(), [
    "issue edit 2 --add-blocked-by 3",
    "issue edit 2 --remove-blocked-by 3",
  ]);
  writeFileSync(join(fake, "project.log"), "");
  assert.equal(printed(issue("relate", "1", "add", "6"))["reason"], "cycle");
  assert.deepEqual(projectLog(), ["graphql n=1", "graphql n=1"]);
  writeFileSync(join(fake, "project.log"), "");
  assert.equal(printed(issue("relate", "2", "remove", "3"))["status"], "ok");
  assert.deepEqual(projectLog(), []);
  assert.equal(issue("relate", "9", "add", "3").code, 1);
});

test("sub and relate add read the project before they write, and write nothing when the read fails", () => {
  setup();
  writeFileSync(join(fake, "graphql-fail"), "");
  const sub = issue(
    "sub",
    "1",
    "--title",
    "X",
    "--blocked-by",
    "2",
    "--label",
    "blocker",
    "--body",
    passMd,
  );
  assert.equal(sub.code, 1);
  assert.match(sub.stderr, /^issue: project.sh 1 failed: project: cannot read issue #1 in o\/r/m);
  assert.deepEqual(writes(), []);
  const related = issue("relate", "2", "add", "3");
  assert.equal(related.code, 1);
  assert.match(
    related.stderr,
    /^issue: project.sh 1 failed: project: cannot read issue #1 in o\/r/m,
  );
  assert.deepEqual(writes(), []);
});

test("a read that fails after the write takes the edges back off", () => {
  setup();
  writeFileSync(join(fake, "next"), "8\n");
  writeFileSync(join(fake, "graphql-fail-after"), "1\n");
  const sub = issue(
    "sub",
    "1",
    "--title",
    "X",
    "--blocked-by",
    "2",
    "--blocking",
    "4",
    "--body",
    passMd,
  );
  assert.equal(sub.code, 1);
  assert.match(
    sub.stderr,
    /filed #8 https:\/\/github.com\/o\/r\/issues\/8, took its edges back off, and project.sh 1 --order failed/,
  );
  assert.equal(writes().at(-1), "issue edit 8 --remove-blocked-by 2 --remove-blocking 4");
  writeFileSync(join(fake, "graphql-fail-after"), "1\n");
  clearLog();
  const related = issue("relate", "2", "add", "3");
  assert.equal(related.code, 1);
  assert.match(
    related.stderr,
    /took #2 blocked by #3 back off, because project.sh 1 --order failed/,
  );
  assert.deepEqual(writes(), [
    "issue edit 2 --add-blocked-by 3",
    "issue edit 2 --remove-blocked-by 3",
  ]);
});

test("moved saves GitHub's text beside the file", () => {
  setup();
  writeFileSync(join(fake, "bump"), "");
  const order = printed(issue("order", "1", "--since", "2026-01-01T00:00:00Z"));
  assert.equal(order["reason"], "moved");
  assert.equal(order["updatedAt"], "2026-02-02T00:00:00Z");
  assert.ok(!("github" in order));
  const editMd = join(tmp, "edit.md");
  copyFileSync(bodyMd, editMd);
  const edited = printed(issue("edit", "2", "--since", "2025-12-31T00:00:00Z", "--body", editMd));
  assert.equal(edited["reason"], "moved");
  assert.deepEqual(
    [edited["updatedAt"], edited["github"]],
    ["2026-01-01T00:00:00Z", `${editMd}.github`],
  );
  assert.equal(read(`${editMd}.github`), "GitHub body of #2");
  writeFileSync(
    join(fake, "comments"),
    '{"id":11,"updated_at":"2026-01-03T00:00:00Z","body":"**[pj-auto]** Handover notes\\n- a human line"}\n',
  );
  const notesMd = join(tmp, "notes.md");
  copyFileSync(handoverMd, notesMd);
  const handed = printed(
    issue("handover", "1", "--since", "2026-01-02T00:00:00Z", "--body", notesMd),
  );
  assert.equal(handed["reason"], "moved");
  assert.deepEqual(
    [handed["updated_at"], handed["github"]],
    ["2026-01-03T00:00:00Z", `${notesMd}.github`],
  );
  assert.equal(read(`${notesMd}.github`), "**[pj-auto]** Handover notes\n- a human line");
  assert.deepEqual(
    writes().filter((l) => !l.startsWith("api repos/")),
    [],
  );
  rmSync(join(fake, "bump"));
  view(1, "OPEN", "project", null);
  assert.equal(printed(issue("order", "1", "--since", "2026-01-01T00:00:00Z"))["status"], "ok");
  assert.equal(
    read(join(fake, "body-1")),
    "From: `main`\n\n## Order\n\n1. #5\n2. #3\n3. #2\n\n## Goal\n\nG.\n",
  );
});

test("handover posts once and rewrites under since", () => {
  setup();
  assert.equal(printed(issue("handover", "1", "--body", handoverMd))["status"], "ok");
  assert.ok(logged(`issue comment 1 --body-file ${handoverMd}`));
  assert.ok(
    logged(
      'api repos/{owner}/{repo}/issues/1/comments --paginate --jq .[] | select(.body | startswith("**[pj-auto]** Handover notes")) | {id, updated_at, body}',
    ),
  );
  const gone = printed(
    issue("handover", "1", "--since", "2026-01-03T00:00:00Z", "--body", handoverMd),
  );
  assert.deepEqual([gone["reason"], gone["updated_at"], "github" in gone], ["moved", null, false]);
  writeFileSync(
    join(fake, "comments"),
    '{"id":11,"updated_at":"2026-01-03T00:00:00Z","body":"**[pj-auto]** Handover notes"}\n',
  );
  clearLog();
  assert.equal(printed(issue("handover", "1", "--body", handoverMd))["reason"], "moved");
  assert.deepEqual(
    writes().filter((l) => !l.startsWith("api repos/")),
    [],
  );
  assert.equal(
    printed(issue("handover", "1", "--since", "2026-01-03T00:00:00Z", "--body", handoverMd))[
      "status"
    ],
    "ok",
  );
  assert.equal(
    writes().at(-1),
    `api -X PATCH repos/{owner}/{repo}/issues/comments/11 -F body=@${handoverMd}`,
  );
});

test("design --design posts the marker, an empty line, the design and an empty Design review section when it has none, then rewrites that one comment in place, and stops closed with nothing written", () => {
  setup();
  const designMd = file("design.md", "# Design: retry\n\nRetry failed jobs.\n");
  const lookup =
    'api repos/{owner}/{repo}/issues/9/comments --paginate --jq .[] | select(.body | startswith("**[workflow]** Design")) | {id, body}';
  assert.deepEqual(printed(issue("design", "9", "--design", designMd)), {
    status: "ok",
    action: "created",
  });
  assert.ok(logged(lookup));
  assert.deepEqual(writesNoRead(), ["issue comment 9 --body-file -"]);
  assert.equal(
    read(join(fake, "posted-9")),
    "**[workflow]** Design\n\n# Design: retry\n\nRetry failed jobs.\n\n## Design review\n\nNone.\n",
  );
  writeFileSync(
    join(fake, "comments"),
    `${handoverJson}${waitsJson(21, "**[workflow]** Design\n\n# Design: retry\n")}`,
  );
  clearLog();
  const reviewed = file(
    "reviewed.md",
    "# Design: retry\n\n## Design review\n\n- DR1 taken (plugins/a.ts, tests/): t: u — r\n- DR2 rejected (b.ts): t — r (why)\n",
  );
  assert.deepEqual(printed(issue("design", "9", "--design", reviewed)), {
    status: "ok",
    action: "updated",
  });
  assert.deepEqual(writesNoRead(), [
    "api -X PATCH repos/{owner}/{repo}/issues/comments/21 -F body=@-",
  ]);
  assert.equal(read(join(fake, "patched")), `**[workflow]** Design\n\n${read(reviewed)}`);
  rmSync(join(fake, "comments"));
  clearLog();
  for (const fence of [
    "```markdown\n## Design review\n\nNone.\n```",
    "~~~\n## Design review\n\nNone.\n~~~",
    "````\n```\n## Design review\n\n- not an answer\n```\n````",
    "  ~~~~\n## Design review\n~~~\n- not an answer\n  ~~~~~",
  ]) {
    const fenced = file("fenced.md", `# Design: retry\n\nThe comment reads:\n\n${fence}\n`);
    assert.deepEqual(
      printed(issue("design", "9", "--design", fenced)),
      {
        status: "ok",
        action: "created",
      },
      fence,
    );
    assert.equal(
      read(join(fake, "posted-9")),
      `**[workflow]** Design\n\n${read(fenced)}\n## Design review\n\nNone.\n`,
      fence,
    );
  }
  clearLog();
  assert.equal(printed(issue("design", "5", "--design", designMd))["reason"], "closed");
  assert.deepEqual(writes(), []);
  for (const gone of [
    ["design", "9", "--body", designMd],
    ["design", "9"],
  ]) {
    assert.equal(issue(...gone).code, 1, gone.join(" "));
  }
  assert.deepEqual(writes(), []);
});

test("design --design stops malformed with the lines of a bad Design review section, writing nothing", () => {
  setup();
  const pathless = "- DR2 rejected: the title — the reason";
  const cases: readonly (readonly [string, readonly string[]])[] = [
    [`# Design: retry\n\n## Design review\n\n- DR1 taken (a.ts): t — r\n${pathless}\n`, [pathless]],
    ["# Design: retry\n\n## Design review\n", ["## Design review"]],
  ];
  for (const [text, want] of cases) {
    const body = file("malformed.md", text);
    clearLog();
    const out = printed(issue("design", "9", "--design", body));
    assert.deepEqual([out["status"], out["reason"], out["lines"]], ["stop", "malformed", want]);
    assert.match(
      String(out["message"]),
      /- DR<k> taken\|rejected \(<path>, <path>\): <title> — <reason>/u,
    );
    assert.deepEqual(ghLog(), []);
  }
});

test("a file with no marker stops no-marker", () => {
  setup();
  const out = printed(issue("comment", "2", "--body", plainMd));
  assert.deepEqual(
    [out["reason"], out["message"]],
    ["no-marker", `${plainMd} does not start with a marker`],
  );
  assert.equal(
    printed(issue("close", "2", "--reason", "completed", "--comment", plainMd))["reason"],
    "no-marker",
  );
  assert.equal(printed(issue("handover", "1", "--body", markedMd))["reason"], "no-marker");
  assert.deepEqual(ghLog(), []);
});

test("a closed issue stops closed", () => {
  setup();
  const calls: readonly (readonly string[])[] = [
    ["label", "5", "--add", "ready"],
    ["comment", "5", "--body", markedMd],
    ["edit", "5", "--since", "2026-01-01T00:00:00Z", "--body", bodyMd],
    ["relate", "5", "add", "2"],
    ["sub", "6", "--title", "T", "--body", passMd],
    ["order", "6", "--since", "2026-01-01T00:00:00Z"],
    ["handover", "6", "--body", handoverMd],
  ];
  for (const call of calls) {
    assert.equal(printed(issue(...call))["reason"], "closed", call.join(" "));
  }
  assert.deepEqual(writes(), []);
  printed(issue("titles", "1"));
  assert.ok(!ghLog().some((l) => l.startsWith("issue edit 5")));
});

const modelDecision = (n: number, first: string, second: string): string =>
  openDecision
    .replace("### D1.", `### D${n}.`)
    .replace("- [ ] Show it (recommended)", `- ${first}`)
    .replace("- [ ] Hide it", `- ${second}`);

const projectParent = (decisionsText: string): string =>
  `From: \`main\`\n\n${read(parentMd).replace("## Decisions\n\nNone.\n", `## Decisions\n\n${decisionsText}`)}`;

const parentView = (n: number, state: string, label: string, body: string): void => {
  writeFileSync(
    join(fake, `view-${n}`),
    `${JSON.stringify({
      state,
      updatedAt: "2026-01-01T00:00:00Z",
      labels: [{ name: label }],
      parent: null,
      body,
    })}\n`,
  );
};

const ticked = "[x] Show it (recommended) (by model)";

test("decisions appends the model-ticked decisions to the parent's ## Decisions after its highest D<n>, in one write", () => {
  setup();
  const own = tickedDecision.replace("### D1.", "### D2.");
  parentView(1, "OPEN", "project", projectParent(own));
  const added = `${modelDecision(1, ticked, "[ ] Hide it")}\n${modelDecision(4, ticked, "[ ] Hide it")}`;
  const addedMd = file("decisions.md", added);
  const out = printed(
    issue("decisions", "1", "--since", "2026-01-01T00:00:00Z", "--body", addedMd),
  );
  assert.deepEqual(out, { status: "ok", numbers: [3, 4] });
  assert.deepEqual(writes(), ["issue edit 1 --body-file -"]);
  assert.equal(
    read(join(fake, "body-1")),
    projectParent(
      `${own.trimEnd()}\n\n${modelDecision(3, ticked, "[ ] Hide it")}\n${modelDecision(4, ticked, "[ ] Hide it").trimEnd()}\n`,
    ),
  );
  setup();
  parentView(1, "OPEN", "project", read(parentMd));
  const first = printed(
    issue("decisions", "1", "--since", "2026-01-01T00:00:00Z", "--body", addedMd),
  );
  assert.deepEqual(first["numbers"], [1, 2]);
  assert.match(read(join(fake, "body-1")), /## Decisions\n\n### D1\. Does/u);
});

test("decisions stops lint on a decision not ticked by model, closed on a closed parent and moved on a stale --since, and writes nothing", () => {
  setup();
  parentView(1, "OPEN", "project", projectParent("None.\n"));
  parentView(6, "CLOSED", "project", projectParent("None.\n"));
  const good = file("good-decisions.md", modelDecision(1, ticked, "[ ] Hide it"));
  const rows: readonly (readonly [string, string])[] = [
    [openDecision, "decision-ticked"],
    [tickedDecision, "decision-ticked"],
    [modelDecision(1, "[ ] Show it (recommended) (by model)", "[x] Hide it"), "decision-ticked"],
    [modelDecision(1, "[ ] Show it (recommended)", "[x] Hide it (by model)"), "decision-shape"],
  ];
  for (const [text, code] of rows) {
    const out = printed(
      issue(
        "decisions",
        "1",
        "--since",
        "2026-01-01T00:00:00Z",
        "--body",
        file("bad-decisions.md", text),
      ),
    );
    assert.deepEqual([out["reason"], codesOf(out["reasons"])], ["lint", [code]], text);
  }
  assert.equal(
    printed(issue("decisions", "6", "--since", "2026-01-01T00:00:00Z", "--body", good))["reason"],
    "closed",
  );
  const stale = printed(issue("decisions", "1", "--since", "2025-12-31T00:00:00Z", "--body", good));
  assert.deepEqual([stale["reason"], stale["updatedAt"]], ["moved", "2026-01-01T00:00:00Z"]);
  const notProject = issue("decisions", "2", "--since", "2026-01-01T00:00:00Z", "--body", good);
  assert.equal(notProject.code, 1);
  assert.match(notProject.stderr, /#2 is not labelled project/u);
  assert.deepEqual(writes(), []);
});

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u;

const waitsJson = (id: number, body: string): string => `${JSON.stringify({ id, body })}\n`;

const handoverJson =
  '{"id":11,"updated_at":"2026-01-03T00:00:00Z","body":"**[pj-auto]** Handover notes\\n- a line"}\n';

const editsJson = (
  body: string,
  updatedAt: string,
  edits: readonly { readonly editedAt: string; readonly diff: string | null }[],
): string =>
  JSON.stringify({
    data: { repository: { issue: { body, updatedAt, userContentEdits: { nodes: edits } } } },
  });

const tickedDecision = openDecision.replace("- [ ] Show it", "- [x] Show it");

const waitStart = "2026-01-01T00:00:00Z";

const waitsBody = (lines: readonly string[]): string =>
  `**[pj-auto]** Decision waits\n\n${lines.map((line) => `${line}\n`).join("")}`;

const writesNoRead = (): readonly string[] => writes().filter((l) => !l.startsWith("api repos/"));

test("decision-wait start posts the comment once, then patches it, and stops closed on a closed parent", () => {
  setup();
  const first = printed(issue("decision-wait", "1", "start", "2"));
  assert.deepEqual(first, { status: "ok", started: true, issue: 2 });
  assert.deepEqual(writesNoRead(), ["issue comment 1 --body-file -"]);
  assert.ok(
    logged(
      'api repos/{owner}/{repo}/issues/1/comments --paginate --jq .[] | select(.body | startswith("**[pj-auto]** Decision waits")) | {id, body}',
    ),
  );
  const posted = read(join(fake, "posted-1"));
  const [line] = posted.split("\n").slice(2);
  const match = /^- #2 (\S+)\.\.$/u.exec(line ?? "");
  assert.ok(posted.startsWith("**[pj-auto]** Decision waits\n\n"), posted);
  assert.match(match?.[1] ?? "", STAMP);
  writeFileSync(join(fake, "comments"), `${handoverJson}${waitsJson(12, posted)}`);
  clearLog();
  assert.deepEqual(printed(issue("decision-wait", "1", "start", "2")), {
    status: "ok",
    started: false,
    issue: 2,
  });
  assert.deepEqual(writesNoRead(), []);
  assert.equal(printed(issue("decision-wait", "1", "start", "3"))["started"], true);
  assert.deepEqual(writesNoRead(), [
    "api -X PATCH repos/{owner}/{repo}/issues/comments/12 -F body=@-",
  ]);
  const patched = read(join(fake, "patched"));
  assert.ok(patched.startsWith(posted), patched);
  assert.match(patched.slice(posted.length), /^- #3 \S+\.\.\n$/u);
  clearLog();
  assert.equal(printed(issue("decision-wait", "6", "start", "2"))["reason"], "closed");
  assert.equal(printed(issue("decision-wait", "6", "end"))["reason"], "closed");
  assert.deepEqual(writes(), []);
});

test("decision-wait end writes nothing with no comment, no open wait, or a decision still open", () => {
  setup();
  assert.deepEqual(printed(issue("decision-wait", "1", "end")), { status: "ok", closed: [] });
  writeFileSync(
    join(fake, "comments"),
    waitsJson(12, waitsBody([`- #2 ${waitStart}..2026-01-02T00:00:00Z`])),
  );
  assert.deepEqual(printed(issue("decision-wait", "1", "end")), { status: "ok", closed: [] });
  assert.deepEqual(projectLog(), []);
  writeFileSync(join(fake, "comments"), waitsJson(12, waitsBody([`- #2 ${waitStart}..`])));
  writeFileSync(
    join(fake, "edits-2"),
    editsJson(subBody(goodCriteria, openDecision), "2026-01-05T00:00:00Z", []),
  );
  assert.deepEqual(printed(issue("decision-wait", "1", "end")), { status: "ok", closed: [] });
  assert.deepEqual(projectLog(), ["edits n=2"]);
  assert.deepEqual(writesNoRead(), []);
});

test("decision-wait end closes a settled wait at the edit that ticked the box, and leaves the handover comment alone", () => {
  setup();
  writeFileSync(
    join(fake, "comments"),
    `${handoverJson}${waitsJson(12, waitsBody([`- #9 2025-12-01T00:00:00Z..2025-12-02T00:00:00Z`, `- #2 ${waitStart}..`, `- #3 ${waitStart}..`]))}`,
  );
  writeFileSync(
    join(fake, "edits-2"),
    editsJson(subBody(goodCriteria, tickedDecision), "2026-01-04T00:00:00Z", [
      { editedAt: "2026-01-04T00:00:00Z", diff: `${subBody(goodCriteria, tickedDecision)}\n` },
      { editedAt: "2026-01-02T03:04:05Z", diff: subBody(goodCriteria, tickedDecision) },
      { editedAt: "2025-12-31T00:00:00Z", diff: subBody(goodCriteria, openDecision) },
    ]),
  );
  writeFileSync(
    join(fake, "edits-3"),
    editsJson(subBody(goodCriteria, openDecision), "2026-01-05T00:00:00Z", []),
  );
  const out = printed(issue("decision-wait", "1", "end"));
  assert.deepEqual(out, {
    status: "ok",
    closed: [
      { parent: 1, issue: 2, start: waitStart, end: "2026-01-02T03:04:05Z", seconds: 97_445 },
    ],
  });
  assert.deepEqual(writesNoRead(), [
    "api -X PATCH repos/{owner}/{repo}/issues/comments/12 -F body=@-",
  ]);
  assert.equal(
    read(join(fake, "patched")),
    waitsBody([
      "- #9 2025-12-01T00:00:00Z..2025-12-02T00:00:00Z",
      `- #2 ${waitStart}..2026-01-02T03:04:05Z`,
      `- #3 ${waitStart}..`,
    ]),
  );
  const handed = printed(issue("handover", "1", "--body", handoverMd));
  assert.deepEqual([handed["reason"], handed["updated_at"]], ["moved", "2026-01-03T00:00:00Z"]);
});

test("decision-wait end falls back to updatedAt, or to now when updatedAt is before the start", () => {
  setup();
  writeFileSync(
    join(fake, "comments"),
    waitsJson(12, waitsBody([`- #2 ${waitStart}..`, `- #3 2026-06-01T00:00:00Z..`])),
  );
  writeFileSync(
    join(fake, "edits-2"),
    editsJson(subBody(goodCriteria, tickedDecision), "2026-01-01T01:00:00.500Z", [
      { editedAt: "2026-01-01T01:00:00Z", diff: null },
    ]),
  );
  writeFileSync(
    join(fake, "edits-3"),
    editsJson(subBody(goodCriteria, "None.\n"), "2026-05-01T00:00:00Z", []),
  );
  const closed = printed(issue("decision-wait", "1", "end"))["closed"] as readonly Record<
    string,
    unknown
  >[];
  assert.deepEqual(closed[0], {
    parent: 1,
    issue: 2,
    start: waitStart,
    end: "2026-01-01T01:00:00Z",
    seconds: 3600,
  });
  const now = String(closed[1]?.["end"]);
  assert.match(now, STAMP);
  assert.ok(Date.parse(now) >= Date.parse("2026-06-01T00:00:00Z"), now);
  assert.equal(closed.length, 2);
});

test("decision-wait takes <P> start <issue> or <P> end", () => {
  setup();
  for (const args of [
    ["decision-wait"],
    ["decision-wait", "1"],
    ["decision-wait", "1", "stop"],
    ["decision-wait", "1", "start"],
    ["decision-wait", "1", "start", "x"],
    ["decision-wait", "0", "end"],
    ["decision-wait", "1", "end", "2"],
  ]) {
    const result = issue(...args);
    assert.equal(result.code, 1, args.join(" "));
    assert.match(result.stderr, /^issue: /mu, args.join(" "));
  }
  assert.deepEqual(ghLog(), []);
});

test("close posts the marker comment and closes in one call", () => {
  setup();
  assert.equal(
    printed(issue("close", "2", "--reason", "not-planned", "--comment", markedMd))["status"],
    "ok",
  );
  assert.deepEqual(writes(), [
    "issue close 2 --reason not planned --comment **[pj-auto]** Resolved by the rewrite of #2.",
  ]);
  clearLog();
  assert.equal(
    printed(issue("close", "5", "--reason", "completed", "--comment", markedMd))["status"],
    "ok",
  );
  assert.deepEqual(writes(), []);
});

test("titles retitles only open sub-issues that differ", () => {
  setup();
  const out = printed(issue("titles", "1"));
  assert.deepEqual([out["status"], out["changed"]], ["ok", [2]]);
  assert.deepEqual(ghLog(), ["issue edit 2 --title A (0/1)"]);
  writeFileSync(join(fake, "graphql-fail"), "");
  const failed = issue("titles", "7");
  assert.equal(failed.code, 1);
  assert.match(
    failed.stderr,
    /^issue: project.sh 7 failed: project: cannot read issue #7 in o\/r/m,
  );
});

test("usage errors exit 1 and refusals exit 0", () => {
  setup();
  const usageError = (...args: readonly string[]): void => {
    const result = issue(...args);
    assert.equal(result.code, 1, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
    const err = result.stderr.split("\n").filter((l) => l !== "");
    assert.match(err[0] ?? "", /^usage: issue.sh label /, args.join(" "));
    assert.match(err.at(-1) ?? "", /^issue: /, args.join(" "));
  };
  usageError();
  usageError("frob", "2");
  usageError("label", "2");
  usageError("label", "0", "--add", "ready");
  usageError("label", "2", "--add", "wip");
  usageError("label", "2", "--add", "ready", "-h");
  usageError("comment", "2", "--body", join(tmp, "missing.md"));
  usageError("close", "2", "--reason", "duplicate", "--comment", markedMd);
  usageError("relate", "2", "link", "3");
  usageError("sub", "1", "--title", "T", "--blocked-by", "2,x", "--body", passMd);
  usageError(
    "parent",
    "--title",
    "T",
    "--from",
    "main",
    "--roadmap",
    "docs/roadmap.md",
    "--body",
    bodyMd,
  );
  assert.deepEqual(ghLog(), []);
  const refused = issue("comment", "2", "--body", plainMd);
  assert.equal(refused.code, 0);
  assert.equal((JSON.parse(refused.stdout) as Record<string, unknown>)["status"], "stop");
});

test("issue.sh --help exits 0 and gives --since, the output of each write, each stop and the order of the checks", () => {
  for (const flag of ["--help", "-h"]) {
    const result = spawnSync("bash", [script, flag], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const help = result.stdout;
    for (const shown of [
      "--since goes on edit, order, decisions, redraw and handover",
      'take, open, parent, sub  "number","url"',
      'titles                   "changed"',
      'decisions                "numbers"',
      'redraw                   "reordered"',
      'design                   "action"',
      'decision-wait start      "started","issue"',
      'decision-wait end        "closed":[{"parent","issue","start","end","seconds"}...]',
      'moved         "updatedAt" or "updated_at", and "github"',
      "closed        ",
      "no-marker     ",
      'malformed     "lines"',
      'lint          "reasons":[{"code","fix"}...]',
      'cycle         "number","url" after sub; "cycle" after redraw',
      'kept          "changed": goal, D<n>, append',
      'check         "check"',
      "other-repo    ",
      "not-an-issue  ",
      "project       ",
      "not-driven    ",
      "Checks, all before the first write:",
    ]) {
      assert.ok(help.includes(shown), shown);
    }
  }
});
