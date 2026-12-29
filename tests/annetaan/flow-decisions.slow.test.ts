import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import {
  begun,
  bin,
  blockText,
  breaks,
  captured,
  designText,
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

const chrome = join(tmp, "chrome");
writeFileSync(
  chrome,
  `#!/usr/bin/env node
const fs = require("node:fs");
const page = Buffer.from(process.argv.at(-1).split("base64,")[1], "base64").toString("utf8");
const valueOf = (flag) => process.argv.find((arg) => arg.startsWith(flag + "="))?.slice(flag.length + 1);
const image = valueOf("--screenshot");
fs.appendFileSync(${JSON.stringify(join(fake, "chrome.log"))}, (image ?? "measure") + "\\n");
if (image === undefined) {
  const height = page.includes("no height") ? 0 : page.includes("too tall") ? 8001 : 100;
  process.stdout.write("<html><head><title>" + height + "</title></head></html>");
} else {
  const side = (n) => n.toString(16).padStart(8, "0");
  const height = Number(valueOf("--window-size").split(",")[1]) * 2;
  const png = "89504e470d0a1a0a0000000d49484452" + side(960) + side(height) + "0802000000" + "0000000049454e44ae426082";
  fs.writeFileSync(image, Buffer.from(page.includes("cut off") ? png.slice(0, -8) : png, "hex"));
}
`,
  { mode: 0o755 },
);

const GH_FUNCTIONS = `left=0
file_of() {
  case "$1" in
    4?) echo '${fake}/body-'"$1" ;;
    */issues/*) echo '${fake}/body-'"\${1##*/}" ;;
    *) echo '${fake}/pr-body' ;;
  esac
}
refuse() {
  case "$2" in
    https:*) name="fail-$1-url" ;;
    *) name="fail-$1" ;;
  esac
  if [ -e '${fake}/'"$name" ]; then
    echo "HTTP 403: not allowed" >&2
    exit 1
  fi
}
shown() {
  node -e '
    const [file, given] = process.argv.slice(1);
    const number = Number(given.split("/").at(-1));
    const url = "https://github.com/o/r/" + (number === 7 ? "pull" : "issues") + "/" + number;
    const body = require("node:fs").readFileSync(file, "utf8");
    process.stdout.write(JSON.stringify({ number, title: "Title " + number, url, body }) + "\\n");
  ' "$(file_of "$1")" "$1"
}
publish() {
  out="$1"
  shift
  body="$(cat; echo .)"
  count=0
  while [ $# -gt 0 ]; do
    if [ "$1" = --attach ]; then
      count=$((count + 1))
      if [ ! -s "$2" ]; then
        echo "no file $2 in $PWD" >&2
        exit 1
      fi
      if grep -qxF -- "$2" '${fake}/fail-upload' 2>/dev/null; then
        left=1
        echo "failed to upload $2" >&2
      else
        kept=1
        target="($2)"
        url="(https://github.com/user-attachments/assets/$count)"
        body="\${body//"$target"/$url}"
      fi
      shift
    fi
    shift
  done
  if [ "$left" = 1 ] && [ -z "\${kept:-}" ]; then
    exit 1
  fi
  printf '%s' "\${body%.}" > "$out"
}
`;

const decided = (decisions = "issue"): string => {
  rmSync(fake, { recursive: true, force: true });
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "gh.log"), "");
  writeFileSync(join(fake, "chrome.log"), "");
  writeFileSync(join(fake, "labels"), "");
  writeFileSync(join(fake, "next"), "40\n");
  writeFileSync(join(fake, "pr-body"), PR_BODY);
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
echo "$PWD $*" >> '${fake}/gh.log'
${GH_FUNCTIONS}case "$1 $2" in
  "--version ") echo "gh version 2.101.0 (2026-09-15)" ;;
  "auth status") ;;
  "repo view") echo '{"nameWithOwner":"o/r"}' ;;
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
    publish "${fake}/body-$n" "$@"
    echo "$n" > '${fake}/next'
    echo "Creating issue in o/r"
    echo "https://github.com/o/r/issues/$n"
    exit "$left" ;;
  "issue view" | "pr view")
    refuse view "$3"
    shown "$3" ;;
  "pr list")
    echo '[{"number":7,"url":"https://github.com/o/r/pull/7","state":"OPEN","headRefOid":"","isCrossRepository":false}]' ;;
  "issue edit" | "pr edit")
    refuse edit "$3"
    publish "$(file_of "$3")" "$@"
    if [ "$1" = pr ]; then echo "https://github.com/o/r/pull/7"; fi
    exit "$left" ;;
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

const withGh = (args: readonly string[], browser: string) =>
  JSON.parse(
    printed(
      spawnSync("bash", [script, ...args], {
        cwd: main,
        env: { ...env, PATH: fakePath, ANNETAAN_CHROME: browser },
        encoding: "utf8",
      }),
    ),
  );

const filing = (browser = chrome) => withGh(["decisions", wt, "7"], browser);

const ghLog = (): string => read(join(fake, "gh.log"));

type Filed = { title: string; number: number; url: string };

const triples = (filed: readonly Filed[]) => filed.map((i) => [i.title, i.number, i.url]);

const headOf = (): string => captured(git(wt, "rev-parse", "HEAD"));

const keptIn = (
  workdir: string,
): { readonly delivered: string | null; readonly filed: readonly Filed[] } =>
  JSON.parse(read(join(workdir, "decisions.json")));

const FILED = [
  ["Session store: keep sessions in Redis", 41, "https://github.com/o/r/issues/41"],
  ["Build: add the date library", 42, "https://github.com/o/r/issues/42"],
];

test("decisions: None. files nothing, creates no label and leaves HEAD as delivered in decisions.json", () => {
  const W = pushedRun("issue");
  write(join(W, "decisions.md"), "# Decisions\n\nNone.\n");
  assert.ok(!existsSync(join(W, "decisions.json")), "decisions.json before the first run");
  const d = filing();
  assert.deepEqual([d.status, d.filed, d.body], ["ok", [], "none"]);
  assert.equal(ghLog(), "", "decisions on None. called gh");
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.equal(read(join(fake, "labels")), "", "decisions on None. created a label");
  assert.deepEqual(keptIn(W), { delivered: headOf(), filed: [] });
  assert.equal(flowJson("status", wt).next, "done");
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
  const kept = keptIn(W);
  assert.deepEqual([kept.delivered, triples(kept.filed)], [headOf(), FILED]);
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

test("decisions: a failed gh pr edit stops gh and keeps what it filed and next at decisions, and a rerun writes the section alone", () => {
  const W = pushedRun("issue");
  decisionsFile(join(W, "decisions.md"));
  writeFileSync(join(fake, "fail-edit"), "");
  const d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.match(d.message, /HTTP 403: not allowed/u);
  assert.deepEqual(triples(d.filed), FILED);
  const kept = keptIn(W);
  assert.deepEqual([kept.delivered, triples(kept.filed)], [null, FILED]);
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.equal(flowJson("status", wt).next, "decisions");
  rmSync(join(fake, "fail-edit"));
  writeFileSync(join(fake, "gh.log"), "");
  const again = filing();
  assert.deepEqual([again.body, triples(again.filed)], ["written", FILED]);
  assert.deepEqual(lines(ghLog()), PR_CALLS, "the rerun filed an issue");
  assert.equal(read(join(fake, "pr-body")), LINKED);
  assert.equal(keptIn(W).delivered, headOf());
  assert.equal(flowJson("status", wt).next, "done");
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

test("decisions: an Answered: <option> (by model) line under ## Approaches asks for one question entry", () => {
  for (const decisions of ["issue", "pr"] as const) {
    const W = decided(decisions);
    decisionsFile(join(W, "decisions.md"));
    const answered = (line: string): void => {
      write(join(W, "design.md"), designText(`## Approaches\n\n${blockText(line)}`));
    };
    answered("Answered: One file");
    passes(join(W, "decisions.md"), "decisions");
    answered("Answered: One file (by model)");
    gives(join(W, "decisions.md"), ["questions"]);
    swap(join(W, "decisions.md"), ["Area: infrastructure", "Area: question"]);
    passes(join(W, "decisions.md"), "decisions");
  }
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

test("decisions: a failed gh call stops gh and keeps next at decisions, and the next run files only the rest and is done", () => {
  const W = pushedRun("issue");
  decisionsFile(join(W, "decisions.md"));
  writeFileSync(join(fake, "fail-title"), "Build: add the date library\n");
  const d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.match(
    d.message,
    /HTTP 502: the server is down[\s\S]*#41 Session store: keep sessions in Redis/,
  );
  const kept = keptIn(W);
  assert.deepEqual([kept.delivered, kept.filed.map((i) => i.number)], [null, [41]]);
  assert.equal(flowJson("status", wt).next, "decisions");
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
  assert.equal(keptIn(W).delivered, headOf());
  assert.equal(flowJson("status", wt).next, "done");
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

const pushedRun = (decisions: "issue" | "pr"): string => {
  const W = decided(decisions);
  withOrigin();
  write(join(W, "design.md"), designText());
  planned(W, "Fix the cache");
  assert.equal(flowJson("design-session", wt, "claude").status, "ok");
  git(wt, "switch", "-q", "-c", "feat");
  write(join(wt, "a"), "the change\n");
  roundFile(join(W, "review", "task-1-round-1.md"), "None.", "None.", "approve");
  git(wt, "add", "a");
  git(wt, "commit", "-q", "-m", "the change");
  write(join(W, "log.md"), "# Log\n");
  git(wt, "push", "-q", "-u", "origin", "feat");
  assert.equal(flowJson("status", wt).next, "pull-request");
  assert.deepEqual(withGh(["pull-request", wt], chrome), {
    status: "ok",
    number: 7,
    url: "https://github.com/o/r/pull/7",
  });
  assert.equal(flowJson("status", wt).next, "decisions");
  writeFileSync(join(fake, "gh.log"), "");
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

test("decisions: a decisions pr run writes ## Run decisions after the head, files no issue, and is done", () => {
  const W = pushedRun("pr");
  decisionsFile(join(W, "decisions.md"));
  const d = filing();
  assert.deepEqual(
    [d.status, d.filed, d.reported, d.body],
    [
      "ok",
      [],
      [
        { title: "Session store: keep sessions in Redis", missing: [] },
        { title: "Build: add the date library", missing: [] },
      ],
      "written",
    ],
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
  assert.deepEqual(keptIn(W), { delivered: headOf(), filed: [] });
  assert.equal(flowJson("status", wt).next, "done");
  writeFileSync(join(fake, "gh.log"), "");
  const again = filing();
  assert.deepEqual([again.status, again.body], ["ok", "unchanged"]);
  assert.deepEqual(lines(ghLog()), PR_CALLS.slice(0, 1));
  assert.equal(read(join(fake, "pr-body")), body);
});

test("decisions: None. on a decisions pr run calls no gh and leaves HEAD as delivered in decisions.json", () => {
  const W = pushedRun("pr");
  write(join(W, "decisions.md"), "# Decisions\n\nNone.\n");
  const d = filing();
  assert.deepEqual([d.status, d.filed, d.reported, d.body], ["ok", [], [], "none"]);
  assert.equal(ghLog(), "", "None. on a pr run called gh");
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.deepEqual(keptIn(W), { delivered: headOf(), filed: [] });
  assert.equal(flowJson("status", wt).next, "done");
});

test("decisions: a failed gh pr edit on a decisions pr run stops gh, writes no decisions.json, and a rerun writes the section", () => {
  const W = pushedRun("pr");
  decisionsFile(join(W, "decisions.md"));
  writeFileSync(join(fake, "fail-edit"), "");
  const d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.match(d.message, /cannot edit pull request #7: HTTP 403: not allowed/u);
  assert.ok(!existsSync(join(W, "decisions.json")), "a failed edit wrote decisions.json");
  assert.equal(read(join(fake, "pr-body")), PR_BODY);
  assert.equal(flowJson("status", wt).next, "decisions");
  rmSync(join(fake, "fail-edit"));
  assert.deepEqual([filing().body, keptIn(W)], ["written", { delivered: headOf(), filed: [] }]);
  assert.ok(read(join(fake, "pr-body")).startsWith(REPORTED_HEAD));
  assert.equal(flowJson("status", wt).next, "done");
});

test("decisions: a delivery that runs again after a finished one and stops leaves next at decisions, until a rerun delivers the rest", () => {
  for (const [delivery, failing] of [
    ["issue", "fail-title"],
    ["pr", "fail-edit"],
  ] as const) {
    const W = pushedRun(delivery);
    const F = join(W, "decisions.md");
    write(F, "# Decisions\n\nNone.\n");
    assert.equal(filing().status, "ok");
    assert.equal(flowJson("status", wt).next, "done", delivery);
    write(F, "# Decisions\n");
    assert.equal(filing().reason, "malformed");
    assert.equal(flowJson("status", wt).next, "decisions", `${delivery}, malformed`);
    decisionsFile(F);
    writeFileSync(join(fake, failing), "Session store: keep sessions in Redis\n");
    assert.equal(filing().reason, "gh");
    assert.deepEqual(keptIn(W), { delivered: null, filed: [] });
    assert.equal(flowJson("status", wt).next, "decisions", `${delivery}, gh`);
    rmSync(join(fake, failing));
    assert.equal(filing().status, "ok");
    assert.equal(flowJson("status", wt).next, "done", `${delivery}, delivered`);
  }
});

test("decisions: after a later commit a second delivery files only the new entry and names the new commit", () => {
  const W = pushedRun("issue");
  const F = join(W, "decisions.md");
  decisionsFile(F);
  const both = read(F);
  const second = both.indexOf("## Build: add the date library");
  write(F, both.slice(0, second));
  assert.deepEqual(triples(filing().filed), FILED.slice(0, 1));
  const first = headOf();
  assert.equal(keptIn(W).delivered, first);
  assert.equal(flowJson("status", wt).next, "done");

  write(join(wt, "a"), "a later change\n");
  git(wt, "commit", "-q", "-am", "a later change");
  assert.notEqual(headOf(), first);
  assert.equal(flowJson("status", wt).next, "push");
  git(wt, "push", "-q", "origin", "feat");
  assert.equal(flowJson("status", wt).next, "pull-request");
  assert.equal(withGh(["pull-request", wt], chrome).status, "ok");
  assert.equal(flowJson("status", wt).next, "decisions");
  writeFileSync(join(fake, "pr-body"), PR_BODY);
  writeFileSync(join(fake, "gh.log"), "");
  write(F, both);
  assert.deepEqual(triples(filing().filed), FILED);
  const created = lines(ghLog()).filter((line) => line.includes("issue create"));
  assert.equal(created.length, 1, ghLog());
  assert.ok(created[0]?.includes("--title Build: add the date library "), ghLog());
  assert.equal(read(join(fake, "pr-body")), LINKED);
  const kept = keptIn(W);
  assert.deepEqual([kept.delivered, triples(kept.filed)], [headOf(), FILED]);
  assert.equal(flowJson("status", wt).next, "done");
});

const PLACE = "Only the session store. Every later service reads sessions from it.";
const DATES = "Dates are parsed with one library.";
const HTML = "<p>セッション --> の場所</p>\n";

const shows = (alt: string, name: string): string => `![${alt}](./figures/${name}.html)`;

const figured = (W: string, pages: Readonly<Record<string, string>> = {}): void => {
  const F = join(W, "decisions.md");
  decisionsFile(F);
  swap(
    F,
    [PLACE, `${PLACE}\n\n${shows("Where sessions live", "place")}`],
    [
      "Sessions move to a shared Redis instance.",
      `Sessions move to a shared Redis instance.\n\n${shows("Before and after", "change")}`,
    ],
    [DATES, `${DATES}\n\n${shows("Dates today", "dates")}`],
  );
  for (const name of ["place", "change", "dates"]) {
    write(join(W, "figures", `${name}.html`), pages[name] ?? HTML);
  }
};

const missingBlock = (alt: string, name: string, target: string): RegExp =>
  new RegExp(
    `\\n\\n> \\*\\*Figure missing:\\*\\* ${alt}\\n> To add it, run \`/annetaan:explain-decision add-image${target}\` on a machine with Google Chrome or Chromium\\.\\n\\n<!-- annetaan-figure 1 ${name} gzip\\+base64\\n([A-Za-z0-9+/=]+)\\n-->\\n\\n`,
    "u",
  );

const holdsMissing = (body: string, alt: string, name: string, target: string): void => {
  const encoded = missingBlock(alt, name, target).exec(body)?.[1];
  assert.ok(encoded !== undefined, body);
  assert.deepEqual(gunzipSync(Buffer.from(encoded, "base64")), Buffer.from(HTML));
};

type Missing = { readonly figure: string; readonly why: string };

const missingOf = (list: readonly { readonly missing: readonly Missing[] }[]) =>
  list.map(({ missing }) => missing.map(({ figure }) => figure));

const ghCalls = (command: string): readonly string[] =>
  lines(ghLog()).filter((line) => line.includes(` ${command} `));

const uploaded = (n: number): string => `(https://github.com/user-attachments/assets/${n})`;

const CREATE =
  "issue create --title Session store: keep sessions in Redis --label decision --body-file -";
const CREATE_DATES =
  "issue create --title Build: add the date library --label decision --body-file -";
const UPLOAD_FAILED = "failed to upload ./figures/";

test("lint: decisions.md gives figure for each way a figure is wrong, and takes three figures of 8,000 bytes", () => {
  const W = join(tmp, "lint/figures");
  const F = join(W, "decisions.md");
  figured(W, { place: "x".repeat(8000) });
  write(join(W, "figures/third.html"), HTML);
  write(join(W, "figures/fourth.html"), HTML);
  const LAST = "Overturned, a deploy signs everyone out again.";
  swap(F, [LAST, `${LAST}\n\n${shows("Third", "third")}`]);
  passes(F, "decisions");
  assert.match(
    breaks(F, "figure", [LAST, `${LAST}\n\n${shows("Fourth", "fourth")}`]),
    /`!\[<alt text>\]\(\.\/figures\/<name>\.html\)`/u,
  );
  for (const line of [
    `See ${shows("Dates today", "dates")}`,
    "![Dates [today]](./figures/dates.html)",
    "![](./figures/dates.html)",
    "![Dates today](./figures/Dates.html)",
    "![Dates today](./figures/dates.png)",
    "![Dates today](https://example.com/dates.png)",
  ]) {
    breaks(F, "figure", [shows("Dates today", "dates"), line]);
  }
  breaks(F, "figure", [shows("Dates today", "dates"), shows("Dates today", "place")]);
  breaks(F, "figure", [shows("Dates today", "dates"), shows("Dates today", "nowhere")]);
  breaks(F, "figure", [shows("Dates today", "dates"), "```mermaid\ngraph TD\n```"]);
  for (const bad of ["", "x".repeat(8001)]) {
    write(join(W, "figures/dates.html"), bad);
    gives(F, ["figure"]);
  }
  write(join(W, "figures/dates.html"), HTML);
  passes(F, "decisions");
  swap(F, [`\n\n${shows("Dates today", "dates")}`, ""]);
  swap(F, ["- `package.json`", `- \`package.json\`\n\n${shows("Dates today", "dates")}`]);
  gives(F, ["figure", "landed"]);
});

test("decisions: each figure is drawn, attached from the work directory and stands at its place, and a second run draws nothing", () => {
  const W = decided();
  figured(W);
  const d = filing();
  assert.deepEqual([d.status, missingOf(d.filed)], ["ok", [[], []]]);
  assert.deepEqual(ghCalls("issue create"), [
    `${W} ${CREATE} --attach ./figures/place.png --attach ./figures/change.png`,
    `${W} ${CREATE_DATES} --attach ./figures/dates.png`,
  ]);
  assert.deepEqual(lines(ghLog()).slice(-2), PR_CALLS);
  const body = read(join(fake, "body-41"));
  assert.ok(
    body.includes(`${PLACE}\n\n![Where sessions live]${uploaded(1)}\n\n## What was decided`),
    body,
  );
  assert.ok(body.includes(`![Before and after]${uploaded(2)}\n\n## Options compared`), body);
  assert.ok(read(join(fake, "body-42")).includes(`![Dates today]${uploaded(1)}`));
  assert.deepEqual(
    lines(read(join(fake, "chrome.log"))),
    ["place", "change", "dates"].flatMap((name) => ["measure", join(W, "figures", `${name}.png`)]),
  );
  writeFileSync(join(fake, "chrome.log"), "");
  writeFileSync(join(fake, "gh.log"), "");
  assert.deepEqual(filing().filed, d.filed);
  assert.equal(read(join(fake, "chrome.log")), "");
  assert.deepEqual(ghCalls("issue create"), []);
});

test("decisions: with no figure no browser is started", () => {
  const W = decided();
  decisionsFile(join(W, "decisions.md"));
  assert.deepEqual(missingOf(filing().filed), [[], []]);
  assert.equal(read(join(fake, "chrome.log")), "");
  assert.ok(!ghLog().includes("--attach"));
});

test("decisions: without a browser every issue is filed with its missing figures, which decisions.json keeps", () => {
  const W = decided();
  figured(W);
  const d = filing(join(tmp, "no-chrome"));
  assert.deepEqual([d.status, triples(d.filed)], ["ok", FILED]);
  assert.deepEqual(ghCalls("issue create"), [`${wt} ${CREATE}`, `${wt} ${CREATE_DATES}`]);
  const why = "no Google Chrome or Chromium was found";
  assert.deepEqual(
    d.filed.map(({ missing }: { missing: readonly Missing[] }) => missing),
    [
      [
        { figure: "Where sessions live", why },
        { figure: "Before and after", why },
      ],
      [{ figure: "Dates today", why }],
    ],
  );
  const body = read(join(fake, "body-41"));
  holdsMissing(body, "Where sessions live", "place", " #41");
  holdsMissing(body, "Before and after", "change", " #41");
  holdsMissing(read(join(fake, "body-42")), "Dates today", "dates", " #42");
  const urls = FILED.map(([, , url]) => url);
  assert.deepEqual(
    ghCalls("issue view"),
    urls.map((url) => `${wt} issue view ${url} --json body`),
  );
  assert.deepEqual(
    ghCalls("issue edit"),
    urls.map((url) => `${wt} issue edit ${url} --body-file -`),
  );
  assert.deepEqual(keptIn(W), { delivered: headOf(), filed: d.filed });
  assert.deepEqual(filing().filed, d.filed);
});

test("decisions: an issue whose number cannot be written in stays filed, with the command alone and the same reason", () => {
  for (const refused of ["fail-view-url", "fail-edit-url"]) {
    const W = decided();
    figured(W);
    writeFileSync(join(fake, refused), "");
    const d = filing(join(tmp, "no-chrome"));
    assert.deepEqual([d.status, triples(d.filed)], ["ok", FILED], refused);
    assert.deepEqual(
      d.filed[1].missing,
      [{ figure: "Dates today", why: "no Google Chrome or Chromium was found" }],
      refused,
    );
    holdsMissing(read(join(fake, "body-42")), "Dates today", "dates", "");
  }
});

const explainScript = join(
  import.meta.dirname,
  "../../plugins/annetaan/skills/explain-decision/scripts/explain.sh",
);

const adding = (number: number) =>
  JSON.parse(
    printed(
      spawnSync("bash", [explainScript, "add-image", `#${number}`], {
        cwd: main,
        env: { ...env, PATH: fakePath, ANNETAAN_CHROME: chrome },
        encoding: "utf8",
      }),
    ),
  );

test("decisions: add-image fills the blocks a run without a browser wrote, into an issue or a pull request, and once", () => {
  for (const [delivery, number, bodyFile, figures] of [
    ["issue", 41, "body-41", ["Where sessions live", "Before and after"]],
    ["pr", 7, "pr-body", ["Where sessions live", "Before and after", "Dates today"]],
  ] as const) {
    figured(decided(delivery));
    filing(join(tmp, "no-chrome"));
    const before = read(join(fake, bodyFile));
    const got = adding(number);
    assert.deepEqual(got.failed, [], delivery);
    assert.deepEqual(
      got.added.map(({ figure }: Missing) => figure),
      figures,
    );
    const body = read(join(fake, bodyFile));
    assert.ok(!body.includes("annetaan-figure"), body);
    assert.equal(
      body,
      figures.reduce(
        (text, alt) =>
          text.replace(
            new RegExp(`> \\*\\*Figure missing:\\*\\* ${alt}\\n[\\s\\S]*?\\n-->`, "u"),
            `![${alt}]${uploaded(1)}`,
          ),
        before,
      ),
    );
    writeFileSync(join(fake, "chrome.log"), "");
    assert.deepEqual(adding(number), { status: "ok", added: [], failed: [] });
    assert.equal(read(join(fake, "chrome.log")), "");
  }
});

test("decisions: a page that cannot be drawn makes that figure alone missing, also over a picture an earlier run left", () => {
  for (const [page, why] of [
    ["cut off", /^the browser wrote no whole image, exit 0/u],
    ["no height", /^the page has no measurable height$/u],
    ["too tall", /^the page is 8001 pixels tall, and an image holds at most 8000$/u],
  ] as const) {
    const W = decided();
    figured(W, { place: page });
    write(join(W, "figures/place.png"), "an earlier picture");
    const d = filing();
    assert.deepEqual([d.status, missingOf(d.filed)], ["ok", [["Where sessions live"], []]], page);
    assert.match(d.filed[0].missing[0].why, why);
    assert.deepEqual(
      ghCalls("issue create")[0],
      `${W} ${CREATE} --attach ./figures/change.png`,
      page,
    );
    const body = read(join(fake, "body-41"));
    assert.match(body, missingBlock("Where sessions live", "place", " #41"));
    assert.ok(body.includes(`![Before and after]${uploaded(1)}`), body);
  }
});

test("decisions: one failed upload is repaired with one read and one edit, and the issue is filed once", () => {
  const W = decided();
  figured(W);
  writeFileSync(join(fake, "fail-upload"), "./figures/change.png\n");
  const d = filing();
  assert.deepEqual([d.status, triples(d.filed)], ["ok", FILED]);
  assert.deepEqual(d.filed[0].missing, [
    { figure: "Before and after", why: `the upload failed: ${UPLOAD_FAILED}change.png` },
  ]);
  assert.equal(ghCalls("issue create").length, 2);
  const url = "https://github.com/o/r/issues/41";
  assert.deepEqual(ghCalls("issue view"), [`${wt} issue view ${url} --json body`]);
  assert.deepEqual(ghCalls("issue edit"), [`${wt} issue edit ${url} --body-file -`]);
  const body = read(join(fake, "body-41"));
  assert.ok(!body.includes("./figures/"), body);
  assert.ok(body.includes(`![Where sessions live]${uploaded(1)}`), body);
  holdsMissing(body, "Before and after", "change", " #41");
});

test("decisions: a repair that cannot read or edit the issue names the figures and goes on", () => {
  for (const [refused, figures, why] of [
    ["fail-view-url", ["Where sessions live", "Before and after"], "could not be read back"],
    ["fail-edit-url", ["Before and after"], "could not be edited"],
  ] as const) {
    const W = decided();
    figured(W);
    writeFileSync(join(fake, "fail-upload"), "./figures/change.png\n");
    writeFileSync(join(fake, refused), "");
    const d = filing();
    assert.deepEqual([d.status, triples(d.filed)], ["ok", FILED], refused);
    assert.deepEqual(missingOf(d.filed), [figures, []], refused);
    for (const { why: said } of d.filed[0].missing) {
      assert.equal(
        said,
        `the upload failed (${UPLOAD_FAILED}change.png), and https://github.com/o/r/issues/41 ${why}: HTTP 403: not allowed`,
      );
    }
  }
});

test("decisions: when nothing uploads the issue is filed once more without pictures, and a second failure stops gh", () => {
  const W = decided();
  figured(W);
  writeFileSync(join(fake, "fail-upload"), "./figures/dates.png\n");
  const d = filing();
  assert.deepEqual([d.status, triples(d.filed)], ["ok", FILED]);
  assert.deepEqual(ghCalls("issue create").slice(1), [
    `${W} ${CREATE_DATES} --attach ./figures/dates.png`,
    `${wt} ${CREATE_DATES}`,
  ]);
  assert.deepEqual(d.filed[1].missing, [
    { figure: "Dates today", why: `the upload failed: ${UPLOAD_FAILED}dates.png` },
  ]);
  holdsMissing(read(join(fake, "body-42")), "Dates today", "dates", " #42");

  const again = decided();
  figured(again);
  writeFileSync(join(fake, "fail-title"), "Build: add the date library\n");
  const stopped = filing();
  assert.deepEqual([stopped.status, stopped.reason], ["stop", "gh"]);
  assert.match(stopped.message, /HTTP 502: the server is down; filed before: #41 /u);
  assert.equal(ghCalls("issue create").length, 3);
  assert.deepEqual(triples(keptIn(again).filed), FILED.slice(0, 1));
});

const EDIT = "pr edit 7 --body-file -";
const ATTACHED = ["place", "change", "dates"].map((name) => `--attach ./figures/${name}.png`);

test("decisions: a decisions pr run attaches the figures to the pull request, and a second run is unchanged", () => {
  const W = decided("pr");
  figured(W);
  const d = filing();
  const reported = ["Session store: keep sessions in Redis", "Build: add the date library"].map(
    (title) => ({ title, missing: [] }),
  );
  assert.deepEqual([d.status, d.body, d.reported], ["ok", "written", reported]);
  assert.deepEqual(ghCalls("pr edit"), [`${W} ${EDIT} ${ATTACHED.join(" ")}`]);
  const body = read(join(fake, "pr-body"));
  assert.ok(
    body.includes(`${PLACE}\n\n![Where sessions live]${uploaded(1)}\n\n#### What was decided`),
    body,
  );
  writeFileSync(join(fake, "gh.log"), "");
  const again = filing();
  assert.deepEqual([again.status, again.body, again.reported], ["ok", "unchanged", reported]);
  assert.deepEqual(ghCalls("pr edit"), []);
  assert.equal(read(join(fake, "pr-body")), body);
});

test("decisions: a decisions pr run without a browser reports the missing figures, and a second run is unchanged", () => {
  const W = decided("pr");
  figured(W);
  const none = join(tmp, "no-chrome");
  const d = filing(none);
  assert.deepEqual(missingOf(d.reported), [
    ["Where sessions live", "Before and after"],
    ["Dates today"],
  ]);
  assert.deepEqual(ghCalls("pr edit"), [`${wt} ${EDIT}`]);
  holdsMissing(read(join(fake, "pr-body")), "Dates today", "dates", " #7");
  assert.deepEqual(ghCalls("pr view"), [`${wt} pr view 7 --json body`]);
  const again = filing(none);
  assert.deepEqual([again.body, again.reported], ["unchanged", d.reported]);
});

test("decisions: a failed upload to the pull request is repaired, or named when the repair fails, or tried again without pictures", () => {
  const url = "https://github.com/o/r/pull/7";
  let W = decided("pr");
  figured(W);
  writeFileSync(join(fake, "fail-upload"), "./figures/change.png\n");
  let d = filing();
  assert.deepEqual([d.status, missingOf(d.reported)], ["ok", [["Before and after"], []]]);
  assert.deepEqual(ghCalls("pr edit").slice(1), [`${wt} pr edit ${url} --body-file -`]);
  const body = read(join(fake, "pr-body"));
  assert.ok(!body.includes("./figures/"), body);
  holdsMissing(body, "Before and after", "change", " #7");

  for (const [refused, missing] of [
    ["fail-view-url", [["Where sessions live", "Before and after"], ["Dates today"]]],
    ["fail-edit-url", [["Before and after"], []]],
  ] as const) {
    figured(decided("pr"));
    writeFileSync(join(fake, "fail-upload"), "./figures/change.png\n");
    writeFileSync(join(fake, refused), "");
    d = filing();
    assert.deepEqual(
      [d.status, d.body, missingOf(d.reported)],
      ["ok", "written", missing],
      refused,
    );
  }

  W = decided("pr");
  figured(W);
  writeFileSync(
    join(fake, "fail-upload"),
    "./figures/place.png\n./figures/change.png\n./figures/dates.png\n",
  );
  d = filing();
  assert.deepEqual(missingOf(d.reported), [
    ["Where sessions live", "Before and after"],
    ["Dates today"],
  ]);
  assert.deepEqual(ghCalls("pr edit"), [`${W} ${EDIT} ${ATTACHED.join(" ")}`, `${wt} ${EDIT}`]);
  figured(decided("pr"));
  writeFileSync(join(fake, "fail-edit"), "");
  d = filing();
  assert.deepEqual([d.status, d.reason], ["stop", "gh"]);
  assert.equal(ghCalls("pr edit").length, 2);
});
