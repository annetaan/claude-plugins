import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  accessSync,
  constants,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { spawnSync } from "node:child_process";
import { codesOf } from "./lint-codes.ts";
import { unkept } from "../plugins/annetaan/scripts/pure/issue-body.ts";

const scripts = join(import.meta.dirname, "../plugins/annetaan/scripts");

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const realGit = (process.env["PATH"] ?? "")
  .split(delimiter)
  .map((dir) => join(dir, "git"))
  .find(isExecutable);
if (realGit === undefined) {
  throw new Error("no git on the PATH");
}

const tmp = mkdtempSync(join(tmpdir(), "issue-redraw-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
const work = join(tmp, "work");
mkdirSync(home);
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
FAKE='${fake}'
case "$1 $2" in
  "api graphql")
    for arg in "$@"; do
      case "$arg" in
        query=*"updatedAt body"*) cat "$FAKE/graphql"; exit 0 ;;
        query=*"ro: ref("*)
          echo '{"data":{"repository":{"ro":{"compare":{"status":"IDENTICAL"}},"mo":{"totalCount":0},"po":{"nodes":[]}}}}'; exit 0 ;;
      esac
    done
    echo "unexpected query" >&2; exit 1 ;;
  "repo view") echo o/r; exit 0 ;;
  "pr list") echo '[]'; exit 0 ;;
esac
echo "$*" >> "$FAKE/gh.log"
case "$1 $2" in
  "issue view") cat "$FAKE/view-$3" ;;
  "issue edit")
    case " $* " in *" --body-file - "*) cat > "$FAKE/body-$3" ;; esac ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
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
  const result = spawnSync(realGit, args, { cwd, env, encoding: "utf8" });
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

type Ran = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

const runIn = (script: string, args: readonly string[]): Ran => {
  const result = spawnSync("bash", [join(scripts, script), ...args], {
    cwd: work,
    env,
    encoding: "utf8",
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

const issue = (...args: readonly string[]): Ran => runIn("issue.sh", args);

const printed = (result: Ran): Record<string, unknown> => {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const read = (path: string): string => readFileSync(path, "utf8");

const ghLog = (): readonly string[] =>
  read(join(fake, "gh.log"))
    .split("\n")
    .filter((l) => l !== "");

const edits = (): readonly string[] => ghLog().filter((l) => l.startsWith("issue edit"));

const SINCE = "2026-01-01T00:00:00Z";

const decision = (n: number, checked: boolean, other = "Hide it"): string =>
  `### D${n}. Does the admin screen show the retry count ${n}?

Only you know: whether the people who run the admin screen need the count.

- [${checked ? "x" : " "}] Show it (recommended)
  Adds a column to \`src/app.ts\`.
- [ ] ${other}
  Leaves \`src/app.ts\` as it is.
`;

const subBody = (goal: string, decisions: string, has = "foo"): string => `## Goal

${goal}

## Design

- \`src/app.ts\` (changed; has: ${has}): rename foo.

## Acceptance criteria

- \`foo\` is renamed.

## Decisions

${decisions}
## Out of scope

Nothing.
`;

const settled = subBody("Rename foo.", decision(1, true));

type Node = { readonly number: number; readonly body: string; readonly blockedBy: number[] };

const projectJson = (nodes: readonly Node[]): string =>
  JSON.stringify({
    data: {
      repository: {
        issue: {
          number: 1,
          url: "https://github.com/o/r/issues/1",
          title: "Project",
          state: "OPEN",
          stateReason: null,
          updatedAt: SINCE,
          body: "From: `main`\n\n## Order\n\n1. #2\n\n## Goal\n\nG.\n",
          labels: { nodes: [{ name: "project" }] },
          blockedBy: { nodes: [] },
          blocking: { nodes: [] },
          subIssues: {
            totalCount: nodes.length,
            nodes: nodes.map((node) => ({
              number: node.number,
              url: `https://github.com/o/r/issues/${node.number}`,
              title: `Task ${node.number}`,
              state: "OPEN",
              stateReason: null,
              updatedAt: SINCE,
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

const graph = (body: string, blocked: Readonly<Record<number, readonly number[]>> = {}): void => {
  writeFileSync(
    join(fake, "graphql"),
    projectJson(
      [2, 3, 4].map((n) => ({
        number: n,
        body: n === 2 ? body : settled,
        blockedBy: [...(blocked[n] ?? [])],
      })),
    ),
  );
};

const view = (n: number, state: string, body: string, updatedAt = SINCE): void => {
  writeFileSync(
    join(fake, `view-${n}`),
    `${JSON.stringify({
      state,
      updatedAt,
      labels: n === 1 ? [{ name: "project" }] : [],
      parent: n === 1 ? null : { number: 1 },
      body,
    })}\n`,
  );
};

const file = (name: string, text: string): string => {
  const path = join(tmp, name);
  writeFileSync(path, text);
  return path;
};

const setup = (redrawn: string, github = settled): string => {
  rmSync(fake, { recursive: true, force: true });
  mkdirSync(fake);
  writeFileSync(join(fake, "gh.log"), "");
  view(1, "OPEN", "parent");
  view(2, "OPEN", github);
  graph(redrawn);
  return file("redrawn.md", redrawn);
};

const redraw = (body: string, ...rest: readonly string[]): Ran =>
  issue("redraw", "1", "2", "--since", SINCE, "--body", body, ...rest);

const stopped = (result: Ran, reason: string): Record<string, unknown> => {
  const out = printed(result);
  assert.equal(out["status"], "stop", result.stdout);
  assert.equal(out["reason"], reason, result.stdout);
  return out;
};

test("redraw writes the body, applies the edges and rewrites the order", () => {
  const redrawn = subBody("Rename foo.", decision(1, true)).replace(
    "rename foo.",
    "rename foo now.",
  );
  const body = setup(redrawn);
  const edges = file("edges.txt", "2 add 3\n\n4 remove 2\n");
  assert.deepEqual(printed(redraw(body, "--edges", edges)), { status: "ok", reordered: false });
  assert.deepEqual(edits(), [
    `issue edit 2 --body-file ${body}`,
    "issue edit 2 --add-blocked-by 3",
    "issue edit 4 --remove-blocked-by 2",
    "issue edit 1 --body-file -",
  ]);
  const orderBody = runIn("project.sh", ["1", "--order-body"]);
  assert.equal(orderBody.code, 0, orderBody.stderr);
  assert.equal(read(join(fake, "body-1")), orderBody.stdout);
});

test("redraw without --edges writes only the body", () => {
  const body = setup(settled.replace("rename foo.", "rename foo now."));
  assert.deepEqual(printed(redraw(body)), { status: "ok", reordered: false });
  assert.deepEqual(edits(), [`issue edit 2 --body-file ${body}`]);
});

test("redraw answers reordered when the issue has an open blocker", () => {
  const body = setup(settled);
  graph(settled, { 2: [3] });
  const edges = file("edges.txt", "2 add 3\n");
  assert.deepEqual(printed(redraw(body, "--edges", edges)), { status: "ok", reordered: true });
});

test("redraw stops lint and writes nothing", () => {
  const open = setup(subBody("Rename foo.", `${decision(1, true)}\n${decision(2, false)}`));
  assert.deepEqual(codesOf(stopped(redraw(open), "lint")["reasons"]), ["decisions-open"]);
  const other = setup(
    subBody("Rename foo.", `${decision(1, true)}\n${decision(2, false)}`).replace(
      "- `foo` is renamed.",
      "- foo is renamed.",
    ),
  );
  assert.deepEqual(codesOf(stopped(redraw(other, "--ask"), "lint")["reasons"]), [
    "criteria",
    "decisions-open",
  ]);
  assert.deepEqual(ghLog(), []);
});

test("redraw stops kept when the goal or an existing decision changed", () => {
  const body = setup(subBody("Rename foo and bar.", decision(1, true, "Hide it always")));
  assert.deepEqual(stopped(redraw(body), "kept")["changed"], ["goal", "D1"]);
  assert.deepEqual(edits(), []);
});

test("redraw --ask takes one appended open decision and nothing else", () => {
  const two = subBody("Rename foo.", `${decision(1, true)}\n${decision(2, true)}`);
  const cases: readonly (readonly [string, string, readonly string[] | null])[] = [
    [settled, subBody("Rename foo.", `${decision(1, true)}\n${decision(2, false)}`), null],
    [settled, settled, ["append"]],
    [
      settled,
      subBody("Rename foo.", `${decision(1, true)}\n${decision(2, false)}\n${decision(3, false)}`),
      ["D2"],
    ],
    [settled, subBody("Rename foo.", `${decision(1, true)}\n${decision(2, true)}`), ["D2"]],
    [
      two,
      subBody(
        "Rename foo.",
        `${decision(1, true)}\n${decision(2, true)}\n${decision(2, false, "Drop it")}`,
      ),
      ["D2"],
    ],
    [
      settled,
      subBody("Rename foo.", `${decision(1, true)}\n${decision(1, false, "Drop it")}`),
      ["D1"],
    ],
  ];
  for (const [github, redrawn, changed] of cases) {
    const body = setup(redrawn, github);
    const result = redraw(body, "--ask");
    if (changed === null) {
      assert.deepEqual(printed(result), { status: "ok", reordered: false });
      assert.deepEqual(edits(), [`issue edit 2 --body-file ${body}`]);
    } else {
      assert.deepEqual(stopped(result, "kept")["changed"], changed, redrawn);
      assert.deepEqual(edits(), []);
    }
  }
});

test("redraw stops closed and moved before writing", () => {
  const body = setup(settled);
  view(2, "CLOSED", settled);
  assert.equal(stopped(redraw(body), "closed")["message"], "#2 is closed");
  view(2, "OPEN", settled);
  view(1, "CLOSED", "parent");
  assert.equal(stopped(redraw(body), "closed")["message"], "#1 is closed");
  view(1, "OPEN", "parent");
  view(2, "OPEN", "GitHub body of #2", "2026-02-02T00:00:00Z");
  const out = stopped(redraw(body), "moved");
  assert.equal(out["updatedAt"], "2026-02-02T00:00:00Z");
  assert.equal(out["github"], `${body}.github`);
  assert.equal(read(`${body}.github`), "GitHub body of #2");
  assert.deepEqual(edits(), []);
});

test("redraw reads a human's edit to the Goal as moved, not kept", () => {
  const body = setup(settled);
  view(
    2,
    "OPEN",
    subBody("Rename foo, as a human wrote.", decision(1, true)),
    "2026-02-02T00:00:00Z",
  );
  stopped(redraw(body), "moved");
  assert.deepEqual(edits(), []);
});

test("redraw takes every edge back on a cycle", () => {
  const body = setup(settled);
  graph(settled, { 2: [3], 3: [2] });
  const edges = file("edges.txt", "2 add 3\n4 remove 2\n");
  const out = stopped(redraw(body, "--edges", edges), "cycle");
  assert.ok(String(out["cycle"]).startsWith("project: "), String(out["cycle"]));
  assert.deepEqual(edits(), [
    `issue edit 2 --body-file ${body}`,
    "issue edit 2 --add-blocked-by 3",
    "issue edit 4 --remove-blocked-by 2",
    "issue edit 4 --add-blocked-by 2",
    "issue edit 2 --remove-blocked-by 3",
  ]);
});

test("redraw stops check with the body and edges written", () => {
  const redrawn = subBody("Rename foo.", decision(1, true), "bar");
  const body = setup(redrawn);
  const edges = file("edges.txt", "2 add 3\n");
  const check = stopped(redraw(body, "--edges", edges), "check")["check"] as {
    readonly number: number;
    readonly premises: { readonly failures: readonly { readonly why: string }[] };
  };
  assert.equal(check.number, 2);
  assert.deepEqual(
    check.premises.failures.map((f) => f.why),
    ["symbol not found"],
  );
  const direct = runIn("project.sh", ["1", "--check", "2"]);
  assert.equal(direct.code, 0, direct.stderr);
  assert.deepEqual(check, JSON.parse(direct.stdout));
  assert.deepEqual(edits(), [
    `issue edit 2 --body-file ${body}`,
    "issue edit 2 --add-blocked-by 3",
    "issue edit 1 --body-file -",
  ]);
});

test("redraw fails before any write on an edge outside the open sub-issues or a foreign issue", () => {
  const body = setup(settled);
  const edges = file("edges.txt", "2 add 9\n");
  const result = redraw(body, "--edges", edges);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes("#9 is no open sub-issue of #1"), result.stderr);
  assert.deepEqual(edits(), []);
  writeFileSync(
    join(fake, "view-2"),
    JSON.stringify({ state: "OPEN", updatedAt: SINCE, labels: [], parent: null, body: settled }),
  );
  const foreign = redraw(body);
  assert.equal(foreign.code, 1);
  assert.ok(foreign.stderr.includes("#2 is not a sub-issue of #1"), foreign.stderr);
  assert.deepEqual(edits(), []);
});

test("redraw refuses a call without --since or --body, a missing body file and a bad edge line", () => {
  const body = setup(settled);
  const calls: readonly (readonly string[])[] = [
    ["redraw", "1", "2", "--body", body],
    ["redraw", "1", "2", "--since", SINCE],
    ["redraw", "1", "2", "--since", SINCE, "--body", join(tmp, "none.md")],
    ["redraw", "1", "2", "--since", SINCE, "--body", body, "--edges", file("e1.txt", "2 adds 3\n")],
    ["redraw", "1", "2", "--since", SINCE, "--body", body, "--edges", file("e2.txt", "0 add 3\n")],
    ["redraw", "1", "2", "--since", SINCE, "--body", body, "--edges", file("e3.txt", "2 add\n")],
  ];
  for (const call of calls) {
    const result = issue(...call);
    assert.equal(result.code, 1, call.join(" "));
    assert.ok(result.stderr.includes("usage"), result.stderr);
  }
  assert.deepEqual(ghLog(), []);
});

test("unkept names the goal and each existing decision that changed", () => {
  const was = subBody("Rename foo.", `${decision(1, true)}\n${decision(2, true)}`);
  assert.deepEqual(unkept(was, was, false), []);
  assert.deepEqual(unkept(was, was, true), ["append"]);
  assert.deepEqual(
    unkept(
      was,
      subBody("Rename bar.", `${decision(1, true, "Drop it")}\n${decision(2, true)}`),
      false,
    ),
    ["goal", "D1"],
  );
  assert.deepEqual(unkept(was, subBody("Rename foo.", decision(1, true)), false), ["D2"]);
  assert.deepEqual(
    unkept(
      was,
      subBody("Rename foo.", `${decision(1, true)}\n${decision(2, true)}\n${decision(3, false)}`),
      false,
    ),
    ["D3"],
  );
  assert.deepEqual(
    unkept(
      was,
      subBody("Rename foo.", `${decision(1, true)}\n${decision(2, true)}\n${decision(3, false)}`),
      true,
    ),
    [],
  );
  assert.deepEqual(unkept(null, subBody("Rename foo.", decision(1, false)), true), ["goal"]);
  const tight = `## Goal\n\nG.\n\n## Decisions\n\n${decision(1, true).trimEnd()}\n## Out of scope\n\nN.\n`;
  const appended = `## Goal\n\nG.\n\n## Decisions\n\n${decision(1, true)}\n${decision(2, false).trimEnd()}\n## Out of scope\n\nN.\n`;
  assert.deepEqual(unkept(tight, appended, true), []);
  const fenced = `## Goal\n\nG.\n\n## Decisions\n\n${decision(1, true)}\n\`\`\`\n### D9. Not a decision.\n\`\`\`\n`;
  assert.deepEqual(unkept(fenced, fenced.replace("D9. Not", "D9. Still not"), false), ["D1"]);
  assert.deepEqual(unkept(fenced, fenced, false), []);
});
