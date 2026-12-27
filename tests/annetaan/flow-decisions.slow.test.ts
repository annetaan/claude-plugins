import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  bin,
  breaks,
  captured,
  env,
  fakePath,
  git,
  flowJson,
  gives,
  lines,
  main,
  passes,
  planned,
  printed,
  read,
  refused,
  roundFile,
  script,
  setup,
  fromIssueIn,
  swap,
  tmp,
  withOrigin,
  write,
  wt,
} from "./flow-fixtures.ts";
import { codesOf } from "./lint-codes.ts";

const SESSION_TABLE = `| Option | What the user feels | Cost | Risk | Work |
| --- | --- | --- | --- | --- |
| Redis (taken) | stays signed in | one instance | Redis down | a day |
| Sticky sessions | signed out on a deploy | none | none | an hour |`;

const decisionsFile = (path: string): void => {
  write(
    path,
    `# Decisions

## Session store: keep sessions in Redis

Area: infrastructure

### Background

A deploy signs everyone out, because each process keeps its own sessions.

### Place and size

Only the session store. Every later service reads sessions from it.

### What was decided

Sessions move to a shared Redis instance.

### Options compared

${SESSION_TABLE}

### If it stays or is overturned

Overturned, a deploy signs everyone out again.

### Where it landed

- \`src/session/store.ts\`
- \`infra/redis.tf\`: the instance

### To overturn it

\`\`\`text
/annetaan:workflow Keep sessions in process memory again and remove infra/redis.tf.
\`\`\`

## Build: add the date library

Area: technology

### Background

The built-in parser reads time zones differently per runtime.

### Place and size

Every page that shows a date.

### What was decided

Dates are parsed with one library.

\`\`\`text
### not a heading inside a fence
\`\`\`

### Options compared

Option | Risk
:-- | --:
One library (taken) | one more dependency
The built-in parser | wrong dates

### If it stays or is overturned

Taking the library out later touches every page with a date.

### Where it landed

- \`package.json\`

### To overturn it

\`\`\`
/annetaan:workflow Parse dates with the built-in parser and drop the library from package.json.
\`\`\`
`,
  );
};

test("lint: decisions.md with None. or full entries passes as kind decisions", () => {
  setup();
  const D = join(tmp, "lint/decisions");
  write(join(D, "none/decisions.md"), "# Decisions\n\nNone.\n");
  passes(join(D, "none/decisions.md"), "decisions");
  decisionsFile(join(D, "full/decisions.md"));
  passes(join(D, "full/decisions.md"), "decisions");
});

test("lint: decisions.md gives sections, area, parts, landed and overturn, one per break", () => {
  const D = join(tmp, "lint/decisions");
  const F = join(D, "full/decisions.md");
  assert.match(breaks(F, "sections", ["# Decisions", "# Decision"]), /`# Decisions`/u);
  breaks(F, "sections", ["# Decisions\n", "# Decisions\n\nNotes first.\n"]);
  breaks(F, "sections", ["# Decisions\n", "# Decisions\n\nNone.\n"]);
  breaks(F, "sections", [
    "## Build: add the date library",
    "## Session store: keep sessions in Redis",
  ]);
  write(join(D, "none/decisions.md"), "# Decisions\n\nNone.\nMore.\n");
  gives(join(D, "none/decisions.md"), ["sections"]);
  write(join(D, "none/decisions.md"), "# Decisions\n");
  gives(join(D, "none/decisions.md"), ["sections"]);
  breaks(F, "area", ["Area: infrastructure", "Area: infra"]);
  breaks(F, "area", ["Area: technology", "Area technology"]);
  assert.match(
    breaks(F, "parts", [
      "### Options compared\n\nOption | Risk",
      "### Other options\n\nOption | Risk",
    ]),
    /`### Background`.*`### Place and size`.*`### What was decided`.*`### Options compared`.*`### If it stays or is overturned`.*`### Where it landed`.*`### To overturn it`/u,
  );
  for (const text of [
    "A deploy signs everyone out, because each process keeps its own sessions.",
    "Only the session store. Every later service reads sessions from it.",
    "Sessions move to a shared Redis instance.",
    SESSION_TABLE,
    "Overturned, a deploy signs everyone out again.",
  ]) {
    breaks(F, "parts", [text, ""]);
  }
  breaks(F, "parts", [
    "### Background\n\nThe built-in parser reads time zones differently per runtime.\n\n### Place and size\n\nEvery page that shows a date.",
    "### Place and size\n\nEvery page that shows a date.\n\n### Background\n\nThe built-in parser reads time zones differently per runtime.",
  ]);
  breaks(F, "parts", ["Area: technology\n", "Area: technology\n\nA stray line.\n"]);
  breaks(F, "parts", [
    "### Where it landed\n\n- `package.json`\n\n### To overturn it",
    "### To overturn it\n\n```\n/annetaan:workflow Move it.\n```\n\n### Where it landed\n\n- `package.json`\n\n### To overturn it",
  ]);
  breaks(F, "landed", ["- `package.json`", "- package.json"]);
  breaks(F, "landed", ["- `package.json`", ""]);
  breaks(F, "landed", ["- `src/session/store.ts`", "the store, `src/session/store.ts`"]);
  breaks(F, "overturn", ["/annetaan:workflow Parse dates", "/workflow Parse dates"]);
  breaks(F, "overturn", [
    "/annetaan:workflow Keep sessions in process memory again and remove infra/redis.tf.\n```",
    "/annetaan:workflow Keep sessions in process memory again and remove infra/redis.tf.\n```\n\nRun it from main.",
  ]);
  breaks(F, "overturn", [
    "```\n/annetaan:workflow Parse dates with the built-in parser and drop the library from package.json.\n```",
    "/annetaan:workflow Parse dates with the built-in parser and drop the library from package.json.",
  ]);
  breaks(F, "overturn", [
    "/annetaan:workflow Parse dates with the built-in parser and drop the library from package.json.",
    "/annetaan:workflow ",
  ]);
});

test("lint: decisions.md gives title for a title with no scope, and table for options with no table outside a fence", () => {
  const F = join(tmp, "lint/decisions/full/decisions.md");
  assert.match(
    breaks(F, "title", ["## Build: add the date library", "## Add the date library"]),
    /`## <scope>: <what was decided>`/u,
  );
  breaks(F, "title", ["## Build: add the date library", "## : add the date library"]);
  breaks(F, "title", ["## Build: add the date library", "## Build:"]);
  assert.match(
    breaks(F, "table", [SESSION_TABLE, "Sticky sessions would sign everyone out."]),
    /`\| --- \| --- \|`/u,
  );
  breaks(F, "table", [SESSION_TABLE, "Redis | sticky sessions\n\n---"]);
  for (const fence of ["```", "~~~"]) {
    breaks(F, "table", [SESSION_TABLE, `${fence}text\n${SESSION_TABLE}\n${fence}`]);
  }
});

const fake = join(tmp, "fake");

const PR_BODY =
  "Closes #5\n\n## Summary\n\nWhat changed.\n\n![shot](https://github.com/user-attachments/assets/1)\n\nLevel: standard (default) · design claude · tasks 1 · rounds 1 · findings 0\n";

const LINKED = PR_BODY.replace(
  "Closes #5\n\n",
  "Closes #5\n\n## Decision issues\n\n- #41 Session store: keep sessions in Redis\n- #42 Build: add the date library\n\n",
);

const PR_CALLS = [`${wt} pr view 7 --json body`, `${wt} pr edit 7 --body-file -`];

const decided = (decisions = "issue"): string => {
  rmSync(fake, { recursive: true, force: true });
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "gh.log"), "");
  writeFileSync(join(fake, "labels"), "");
  writeFileSync(join(fake, "next"), "40\n");
  writeFileSync(join(fake, "pr-body"), PR_BODY);
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
echo "$PWD $*" >> '${fake}/gh.log'
case "$1 $2" in
  "label create")
    if [ -e '${fake}/fail-label' ]; then
      echo "HTTP 403: no access" >&2
      exit 1
    fi
    if grep -qxF -- "$3" '${fake}/labels'; then
      echo "label with name \\"$3\\" already exists; use \\\`--force\\\` to update its color and description" >&2
      exit 1
    fi
    echo "$3" >> '${fake}/labels' ;;
  "issue create")
    if [ "$4" = "$(cat '${fake}/fail-title' 2>/dev/null)" ]; then
      echo "HTTP 502: the server is down" >&2
      exit 1
    fi
    n=$(( $(cat '${fake}/next') + 1 ))
    echo "$n" > '${fake}/next'
    cat > '${fake}/body-'"$n"
    echo "Creating issue in o/r"
    echo "https://github.com/o/r/issues/$n" ;;
  "pr view")
    node -e 'process.stdout.write(JSON.stringify({ body: require("node:fs").readFileSync(process.argv[1], "utf8") }) + "\\n")' '${fake}/pr-body' ;;
  "pr edit")
    if [ -e '${fake}/fail-edit' ]; then
      echo "HTTP 403: not allowed" >&2
      exit 1
    fi
    cat > '${fake}/pr-body' ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
    { mode: 0o755 },
  );
  setup();
  return begun(
    ...(decisions === "ask" ? fromIssueIn("ask") : fromIssueIn("normal", decisions)),
    "--level",
    "standard",
    "--source",
    "default",
  );
};

const filing = () =>
  JSON.parse(
    printed(
      spawnSync("bash", [script, "decisions", wt, "7"], {
        cwd: main,
        env: { ...env, PATH: fakePath },
        encoding: "utf8",
      }),
    ),
  );

const ghLog = (): string => read(join(fake, "gh.log"));

type Filed = { title: string; number: number; url: string };

const triples = (filed: readonly Filed[]) => filed.map((i) => [i.title, i.number, i.url]);

const FILED = [
  ["Session store: keep sessions in Redis", 41, "https://github.com/o/r/issues/41"],
  ["Build: add the date library", 42, "https://github.com/o/r/issues/42"],
];

test("decisions: None. files nothing, creates no label and writes [] to decisions.json", () => {
  const W = decided();
  write(join(W, "decisions.md"), "# Decisions\n\nNone.\n");
  assert.ok(!existsSync(join(W, "decisions.json")), "decisions.json before the first run");
  const d = filing();
  assert.deepEqual([d.status, d.filed, d.body], ["ok", [], "none"]);
  assert.equal(ghLog(), "", "decisions on None. called gh");
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.equal(read(join(fake, "labels")), "", "decisions on None. created a label");
  assert.equal(read(join(W, "decisions.json")), "[]\n");
});

test("decisions: one issue per entry labelled decision, Pull request: #<m> under Where it landed, label made sure first, already-exists tolerated", () => {
  let W = "";
  for (const existing of ["no", "yes"]) {
    W = decided();
    if (existing === "yes") {
      writeFileSync(join(fake, "labels"), "decision\n");
    }
    decisionsFile(join(W, "decisions.md"));
    assert.deepEqual(triples(filing().filed), FILED);
    assert.deepEqual(
      lines(ghLog()),
      [
        `${wt} label create decision --color FBCA04 --description A design decision a workflow run made on its own. Read it, then close it.`,
        `${wt} issue create --title Session store: keep sessions in Redis --label decision --body-file -`,
        `${wt} issue create --title Build: add the date library --label decision --body-file -`,
        ...PR_CALLS,
      ],
      `decisions with the label existing ${existing}`,
    );
    assert.equal(captured(read(join(fake, "labels"))), "decision");
  }
  const bodyWant = [
    "## Background",
    "",
    "A deploy signs everyone out, because each process keeps its own sessions.",
    "",
    "## Place and size",
    "",
    "Area: infrastructure",
    "",
    "Only the session store. Every later service reads sessions from it.",
    "",
    "## What was decided",
    "",
    "Sessions move to a shared Redis instance.",
    "",
    "## Options compared",
    "",
    SESSION_TABLE,
    "",
    "## If it stays or is overturned",
    "",
    "Overturned, a deploy signs everyone out again.",
    "",
    "## Where it landed",
    "",
    "Pull request: #7",
    "",
    "- `src/session/store.ts`",
    "- `infra/redis.tf`: the instance",
    "",
    "## To overturn it",
    "",
    "```text",
    "/annetaan:workflow Keep sessions in process memory again and remove infra/redis.tf.",
    "```",
  ];
  assert.equal(read(join(fake, "body-41")), bodyWant.map((line) => `${line}\n`).join(""));
  const second = lines(read(join(fake, "body-42")));
  assert.equal(second.filter((line) => line.startsWith("## ")).length, 7);
  assert.ok(
    second.includes("### not a heading inside a fence"),
    "the second body lost its fenced block",
  );
  assert.deepEqual(triples(JSON.parse(read(join(W, "decisions.json")))), FILED);
});

test("decisions: a second run files nothing twice", () => {
  writeFileSync(join(fake, "gh.log"), "");
  const d = filing();
  assert.deepEqual(triples(d.filed), FILED);
  assert.deepEqual(d.reported, []);
  assert.equal(d.body, "unchanged");
  assert.deepEqual(lines(ghLog()), PR_CALLS.slice(0, 1), "decisions rerun filed or edited");
});

test("decisions: the pull request body gets ## Decision issues after its head, and a second run rewrites it in place", () => {
  const W = decided();
  decisionsFile(join(W, "decisions.md"));
  const d = filing();
  assert.deepEqual([d.status, d.body], ["ok", "written"]);
  assert.equal(read(join(fake, "pr-body")), LINKED);
  writeFileSync(
    join(fake, "pr-body"),
    LINKED.replace(
      "- #42 Build: add the date library\n",
      "- #42 Build: add the date library\n- #9 Stale\n",
    ),
  );
  writeFileSync(join(fake, "gh.log"), "");
  assert.equal(filing().body, "written");
  assert.equal(read(join(fake, "pr-body")), LINKED);
  assert.deepEqual(lines(ghLog()), PR_CALLS);
  assert.equal(filing().body, "unchanged");
});

test("decisions: a failed gh pr edit stops gh and keeps what it filed", () => {
  const W = decided();
  decisionsFile(join(W, "decisions.md"));
  writeFileSync(join(fake, "fail-edit"), "");
  const d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.match(d.message, /HTTP 403: not allowed/u);
  assert.deepEqual(triples(d.filed), FILED);
  assert.deepEqual(triples(JSON.parse(read(join(W, "decisions.json")))), FILED);
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
});

test("decisions: a missing Area: question entry stops malformed with questions before any gh call", () => {
  const W = decided();
  decisionsFile(join(W, "decisions.md"));
  write(join(W, "design.md"), "# Design\n\n### Q1. Where\n\nAnswered: In Redis (by model)\n");
  let d = filing();
  assert.deepEqual([d.status, d.reason, codesOf(d.reasons)], ["stop", "malformed", ["questions"]]);
  assert.equal(ghLog(), "", "decisions called gh on a missing Area: question entry");
  swap(join(W, "decisions.md"), ["Area: infrastructure", "Area: question"]);
  d = filing();
  assert.equal(d.status, "ok");
  assert.equal(flowJson("lint", join(W, "decisions.md")).ok, true);
});

test("decisions: a label that cannot be created stops gh and files no issue", () => {
  const W = decided();
  decisionsFile(join(W, "decisions.md"));
  writeFileSync(join(fake, "fail-label"), "");
  const d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.equal(
    d.message,
    "cannot create the label decision: HTTP 403: no access; filed before: none",
  );
  assert.equal(lines(ghLog()).length, 1, ghLog());
  assert.match(ghLog(), /label create decision /u);
  assert.ok(!existsSync(join(W, "decisions.json")), "a failed label wrote decisions.json");
});

test("decisions: a failed gh call stops gh, and the next run files only the rest", () => {
  const W = decided();
  decisionsFile(join(W, "decisions.md"));
  writeFileSync(join(fake, "fail-title"), "Build: add the date library\n");
  const d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.match(
    d.message,
    /HTTP 502: the server is down[\s\S]*#41 Session store: keep sessions in Redis/,
  );
  assert.deepEqual(
    JSON.parse(read(join(W, "decisions.json"))).map((i: Filed) => i.number),
    [41],
  );
  rmSync(join(fake, "fail-title"));
  writeFileSync(join(fake, "gh.log"), "");
  assert.deepEqual(
    filing().filed.map((i: Filed) => i.number),
    [41, 42],
  );
  const log = lines(ghLog());
  assert.equal(log.filter((line) => line.includes("issue create")).length, 1, ghLog());
  assert.ok(
    log.some((line) => line.includes("issue create --title Build: add the date library ")),
    ghLog(),
  );
});

test("decisions: no decisions.md stops no-decisions, a malformed one stops malformed, both with no gh call", () => {
  const W = decided();
  let d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "no-decisions"]);
  decisionsFile(join(W, "decisions.md"));
  swap(
    join(W, "decisions.md"),
    ["Area: technology", "Area: frontend"],
    ["- `package.json`", "- package.json"],
  );
  d = filing();
  assert.deepEqual(
    [d.status, d.reason, codesOf(d.reasons)],
    ["stop", "malformed", ["area", "landed"]],
  );
  for (const { code, fix } of d.reasons) {
    assert.ok(d.message.includes(`${code}: ${fix}`), d.message);
  }
  assert.equal(ghLog(), "", "decisions called gh on no or a malformed decisions.md");
  assert.ok(
    !existsSync(join(W, "decisions.json")),
    "decisions wrote decisions.json on a malformed file",
  );
});

test("decisions: a run in mode ask exits 1 and calls no gh", () => {
  const W = decided("ask");
  decisionsFile(join(W, "decisions.md"));
  const result = spawnSync("bash", [script, "decisions", wt, "7"], {
    cwd: main,
    env: { ...env, PATH: fakePath },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(
    lines(result.stderr).at(-1),
    "flow: decisions needs a run begun with --decisions issue or pr",
  );
  assert.equal(ghLog(), "", "decisions on an ask run called gh");
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.ok(!existsSync(join(W, "decisions.json")), "decisions on an ask run wrote decisions.json");
});

test("decisions: a run from a pull request exits 1 and calls no gh", () => {
  decided();
  setup();
  const flags = "--entry pr --base main --pr 7 --head feat/x --mode normal";
  const W = begun(...flags.split(" "), "--level", "standard", "--source", "default");
  decisionsFile(join(W, "decisions.md"));
  const result = spawnSync("bash", [script, "decisions", wt, "7"], {
    cwd: main,
    env: { ...env, PATH: fakePath },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(
    lines(result.stderr).at(-1),
    "flow: decisions needs a run begun with --decisions issue or pr",
  );
  assert.equal(ghLog(), "", "decisions on a pr run called gh");
  assert.ok(!existsSync(join(W, "decisions.json")), "decisions on a pr run wrote decisions.json");
});

test("decisions: a non-number pr exits 1 with usage", () => {
  refused("decisions", wt, "abc");
  refused("decisions", wt, "0");
  refused("decisions", wt, "00");
  refused("decisions", wt, "07");
  refused("decisions", wt, "-3");
  refused("decisions", wt, "");
  refused("decisions", wt);
  refused("decisions", wt, "7", "8");
  refused("decisions", "relative/wt", "7");
  assert.equal(ghLog(), "", "a refused decisions called gh");
});

const pushedPrRun = (): string => {
  const W = decided("pr");
  withOrigin();
  write(join(W, "design.md"), "# Design\n");
  planned(W, "Fix the cache");
  write(join(W, "design-review.md"), "# Design review\n");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  git(wt, "switch", "-q", "-c", "feat");
  write(join(wt, "a"), "the change\n");
  roundFile(join(W, "review", "task-1-round-1.md"), "None.", "None.", "approve");
  git(wt, "add", "a");
  git(wt, "commit", "-q", "-m", "the change");
  write(join(W, "log.md"), "# Log\n");
  git(wt, "push", "-q", "-u", "origin", "feat");
  assert.equal(flowJson("status", wt).next, "decisions");
  return W;
};

const REPORTED_HEAD = [
  "Closes #5",
  "",
  "## Run decisions",
  "",
  "### Session store: keep sessions in Redis",
  "",
  "<details>",
  "<summary>Read the decision</summary>",
  "",
  "#### Background",
  "",
  "A deploy signs everyone out, because each process keeps its own sessions.",
  "",
  "#### Place and size",
  "",
  "Area: infrastructure",
  "",
  "Only the session store. Every later service reads sessions from it.",
  "",
  "#### What was decided",
  "",
  "Sessions move to a shared Redis instance.",
  "",
  "#### Options compared",
  "",
  SESSION_TABLE,
  "",
  "#### If it stays or is overturned",
  "",
  "Overturned, a deploy signs everyone out again.",
  "",
  "#### Where it landed",
  "",
  "- `src/session/store.ts`",
  "- `infra/redis.tf`: the instance",
  "",
  "#### To overturn it",
  "",
  "```text",
  "/annetaan:workflow Keep sessions in process memory again and remove infra/redis.tf.",
  "```",
  "",
  "</details>",
  "",
  "### Build: add the date library",
  "",
  "<details>",
  "",
].join("\n");

test("decisions: a decisions pr run writes ## Run decisions after the head, files no issue, writes [] and is done", () => {
  const W = pushedPrRun();
  decisionsFile(join(W, "decisions.md"));
  const d = filing();
  assert.deepEqual(
    [d.status, d.filed, d.reported, d.body],
    ["ok", [], ["Session store: keep sessions in Redis", "Build: add the date library"], "written"],
  );
  assert.deepEqual(lines(ghLog()), PR_CALLS);
  assert.equal(read(join(fake, "labels")), "", "a pr run created a label");
  const body = read(join(fake, "pr-body"));
  assert.ok(body.startsWith(REPORTED_HEAD), body);
  assert.ok(body.includes("### not a heading inside a fence\n```\n\n#### Options compared"), body);
  assert.ok(
    body.endsWith(`\`\`\`\n\n</details>\n\n${PR_BODY.slice("Closes #5\n\n".length)}`),
    "the report after the section changed",
  );
  assert.equal(read(join(W, "decisions.json")), "[]\n");
  assert.equal(flowJson("status", wt).next, "done");
  writeFileSync(join(fake, "gh.log"), "");
  const again = filing();
  assert.deepEqual([again.status, again.body], ["ok", "unchanged"]);
  assert.deepEqual(lines(ghLog()), PR_CALLS.slice(0, 1));
  assert.equal(read(join(fake, "pr-body")), body);
});

test("decisions: None. on a decisions pr run calls no gh and writes []", () => {
  const W = decided("pr");
  write(join(W, "decisions.md"), "# Decisions\n\nNone.\n");
  const d = filing();
  assert.deepEqual([d.status, d.filed, d.reported, d.body], ["ok", [], [], "none"]);
  assert.equal(ghLog(), "", "None. on a pr run called gh");
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.equal(read(join(W, "decisions.json")), "[]\n");
});

test("decisions: a failed gh pr edit on a decisions pr run stops gh, writes no decisions.json, and a rerun writes the section", () => {
  const W = pushedPrRun();
  decisionsFile(join(W, "decisions.md"));
  writeFileSync(join(fake, "fail-edit"), "");
  const d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.match(d.message, /cannot edit pull request #7: HTTP 403: not allowed/u);
  assert.ok(!existsSync(join(W, "decisions.json")), "a failed edit wrote decisions.json");
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.equal(flowJson("status", wt).next, "decisions");
  rmSync(join(fake, "fail-edit"));
  assert.deepEqual([filing().body, read(join(W, "decisions.json"))], ["written", "[]\n"]);
  assert.ok(read(join(fake, "pr-body")).startsWith(REPORTED_HEAD));
  assert.equal(flowJson("status", wt).next, "done");
});
