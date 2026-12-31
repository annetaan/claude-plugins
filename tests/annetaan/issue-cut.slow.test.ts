import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { codesOf } from "./lint-codes.ts";
import { LABELS } from "../../plugins/annetaan/scripts/pure/github-issue.ts";
import { cutComment, cutStanceOf, readCutMark } from "../../plugins/annetaan/scripts/pure/cut.ts";
import { temporaryDirectory } from "../helpers/git-repository.ts";

const script = join(import.meta.dirname, "../../plugins/annetaan/scripts/issue.sh");

const tmp = temporaryDirectory("issue-cut");

const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
FAKE='${fake}'
if [ "$1 $2" = "api user" ]; then echo me; exit 0; fi
echo "$*" >> "$FAKE/gh.log"
case "$1 $2" in
  "issue view") cat "$FAKE/view" ;;
  "label create") ;;
  "issue create")
    n="$(cat "$FAKE/next")"
    if [ "$n" = "$(cat "$FAKE/create-fail")" ]; then 
      if [ -e "$FAKE/half-list" ]; then cp "$FAKE/half-list" "$FAKE/list"; fi
      echo "HTTP 502" >&2; exit 1
    fi
    cat > "$FAKE/body-$n"
    echo $((n + 1)) > "$FAKE/next"
    echo "https://github.com/o/r/issues/$n" ;;
  "issue list")
    case " $* " in
      *" --label "*) echo "a list by label goes through the search index" >&2; exit 1 ;;
      *" --limit 1 "*) cat "$FAKE/newest"; exit 0 ;;
    esac
    if [ ! -e "$FAKE/list" ]; then echo "HTTP 503" >&2; exit 1; fi
    cat "$FAKE/list" ;;
  "issue edit"|"issue close") ;;
  "issue comment") cat > "$FAKE/posted" ;;
  "api -X") { cat; echo ---; } >> "$FAKE/marks" ;;
  "api repos/{owner}/{repo}/issues/5/comments")
    case " $* " in
      *" body=@- "*) { cat; echo ---; } >> "$FAKE/marks"; echo 31 ;;
      *) cat "$FAKE/comments" ;;
    esac ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);
const cutIssue = (...args: readonly string[]): Record<string, unknown> => {
  const result = spawnSync("bash", [script, ...args], {
    cwd: tmp,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
    },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const read = (name: string): string => readFileSync(join(fake, name), "utf8");

const ghLog = (): readonly string[] =>
  read("gh.log")
    .split("\n")
    .filter((line) => line !== "");

const writes = (): readonly string[] =>
  ghLog().filter(
    (line) =>
      !line.startsWith("issue view ") &&
      !line.startsWith("issue list ") &&
      !line.includes("--paginate"),
  );

const marks = (): readonly string[] => read("marks").split("---\n").slice(0, -1);

type Original = {
  readonly state?: string;
  readonly labels?: readonly string[];
  readonly assignees?: readonly string[];
  readonly blockedBy?: readonly (readonly [number, string])[];
  readonly subIssues?: readonly number[];
};

const original = ({
  state = "OPEN",
  labels = ["driving"],
  assignees = ["me"],
  blockedBy = [],
  subIssues = blockedBy.map(([number]) => number),
}: Original = {}): void => {
  writeFileSync(
    join(fake, "view"),
    JSON.stringify({
      url: "https://github.com/o/r/issues/5",
      state,
      labels: labels.map((name) => ({ name })),
      assignees: assignees.map((login) => ({ login })),
      blockedBy: { nodes: blockedBy.map(([number, s]) => ({ number, state: s })) },
      subIssues: { nodes: subIssues.map((number) => ({ number })) },
    }),
  );
};

const marked = (body: string): void => {
  writeFileSync(join(fake, "comments"), `${JSON.stringify({ id: 31, body })}\n`);
};

const setup = (): void => {
  rmSync(fake, { recursive: true, force: true });
  mkdirSync(fake);
  for (const name of ["gh.log", "comments", "marks", "create-fail"]) {
    writeFileSync(join(fake, name), "");
  }
  writeFileSync(join(fake, "next"), "7\n");
  writeFileSync(join(fake, "list"), "[]");
  writeFileSync(join(fake, "newest"), '[{"number":6}]');
  original();
};

const file = (name: string, text: string): string => {
  const path = join(tmp, name);
  writeFileSync(path, text);
  return path;
};

const good = (goal: string): string =>
  `## Goal\n\n${goal}\n\n## Design\n\nD.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n`;

type Part = {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly waitsOn: readonly string[];
  readonly files: readonly string[];
};

const part = (id: string, ...waitsOn: readonly string[]): Part => ({
  id,
  title: `Part ${id}`,
  body: file(`${id}.md`, good(id)),
  waitsOn,
  files: [`- \`src/${id}.ts\`: wide`],
});

const planJson = (parts: readonly Part[]): string => JSON.stringify({ parts });

const planOf = (...parts: readonly Part[]): string => file("plan.json", planJson(parts));

const twoParts = (): string => planOf(part("PI1"), part("PI2"));

const created = (id: string, blockedBy = ""): string =>
  `issue create --label planned --label ask --parent 5 --blocking 5 --title Part ${id} --body-file -${blockedBy}`;

const REWRITE = "api -X PATCH repos/{owner}/{repo}/issues/comments/31 -F body=@-";
const POST = "api repos/{owner}/{repo}/issues/5/comments -F body=@- --jq .id";
const LABEL_WRITES = (["planned", "ask"] as const).map(
  (name) => `label create ${name} --color ${LABELS[name][0]} --description ${LABELS[name][1]}`,
);
const filed = (id: string, number: number) => ({
  id,
  number,
  url: `https://github.com/o/r/issues/${number}`,
});

test("the mark is read back as it was written, and no other comment is one", () => {
  for (const mark of [
    { state: "filing", issues: [] },
    { state: "filing", issues: [12] },
    { state: "complete", issues: [12, 13] },
  ] as const) {
    assert.deepEqual(readCutMark(cutComment(mark, 3)), mark);
    assert.deepEqual(readCutMark(cutComment(mark, 3).replaceAll("\n", "\r\n")), mark);
  }
  assert.equal(
    cutComment({ state: "filing", issues: [12] }, 3),
    "**[plan-issues]** Cut: filing 1 of 3\n\n- #12\n",
  );
  for (const body of ["", "**[plan-issues]** Cut it", "> **[plan-issues]** Cut: complete"]) {
    assert.equal(readCutMark(body), null, body);
  }
});

test("cut files each part as a sub-issue that blocks the original, in stage order with ask, then takes ask off and completes the mark", () => {
  setup();
  original({
    blockedBy: [
      [3, "CLOSED"],
      [7, "OPEN"],
      [8, "OPEN"],
      [9, "OPEN"],
    ],
  });
  const plan = planOf(part("PI1", "PI10", "PI2"), part("PI10"), part("PI2"));
  assert.deepEqual(cutIssue("cut", "5", "--plan", plan), {
    status: "ok",
    issues: [filed("PI2", 7), filed("PI10", 8), filed("PI1", 9)],
  });
  assert.deepEqual(writes(), [
    ...LABEL_WRITES,
    POST,
    created("PI2"),
    REWRITE,
    created("PI10"),
    REWRITE,
    created("PI1", " --blocked-by 7,8"),
    REWRITE,
    "issue edit 7 --remove-label ask",
    "issue edit 8 --remove-label ask",
    "issue edit 9 --remove-label ask",
    REWRITE,
  ]);
  const log = ghLog();
  assert.ok(
    log.indexOf(created("PI1", " --blocked-by 7,8")) <
      log.indexOf("issue view 5 --json subIssues,blockedBy"),
  );
  assert.ok(
    log.indexOf("issue view 5 --json subIssues,blockedBy") <
      log.indexOf("issue edit 7 --remove-label ask"),
  );
  assert.deepEqual(marks(), [
    "**[plan-issues]** Cut: filing 0 of 3\n",
    "**[plan-issues]** Cut: filing 1 of 3\n\n- #7\n",
    "**[plan-issues]** Cut: filing 2 of 3\n\n- #7\n- #8\n",
    "**[plan-issues]** Cut: filing 3 of 3\n\n- #7\n- #8\n- #9\n",
    "**[plan-issues]** Cut: complete\n\n- #7\n- #8\n- #9\n",
  ]);
  assert.equal(read("body-7"), good("PI2"));
});

test("cut stops not-parallel on one part and on a chain, and writes nothing", () => {
  setup();
  for (const plan of [[part("PI1")], [part("PI1"), part("PI2", "PI1"), part("PI3", "PI2")]]) {
    assert.equal(cutIssue("cut", "5", "--plan", planOf(...plan))["reason"], "not-parallel");
  }
  assert.deepEqual(ghLog(), []);
});

test("cut stops conflicting on parts that change the same section and writes nothing, then goes on once they are joined", () => {
  const changing = (id: string, ...files: readonly string[]): Part => ({ ...part(id), files });
  const first = changing("PI1", "- `src/a.ts`: section readA", "- `src/b.ts`: append");
  const second = changing("PI2", "- `src/a.ts`: section readA");
  const third = changing("PI3", "- `src/a.ts`: section readC");
  const joined = changing("PI1", ...first.files, ...second.files);
  for (const parts of [
    [first, second, third],
    [first, second],
  ]) {
    setup();
    const out = cutIssue("cut", "5", "--plan", planOf(...parts));
    assert.deepEqual(out, {
      status: "stop",
      reason: "conflicting",
      message: "parts of the plan are likely to conflict: PI1 and PI2 in src/a.ts",
      pairs: [{ parts: ["PI1", "PI2"], files: ["src/a.ts"] }],
    });
    assert.deepEqual(ghLog(), []);
  }
  assert.equal(cutIssue("cut", "5", "--plan", planOf(joined))["reason"], "not-parallel");
  assert.deepEqual(ghLog(), []);
  original({
    blockedBy: [
      [7, "OPEN"],
      [8, "OPEN"],
    ],
  });
  assert.deepEqual(cutIssue("cut", "5", "--plan", planOf(joined, third)), {
    status: "ok",
    issues: [filed("PI1", 7), filed("PI3", 8)],
  });
});

test("cut stops malformed on a plan with a cycle, an unknown id or an id twice, and lint on a bad body, and writes nothing", () => {
  setup();
  const cases: readonly (readonly [string, readonly string[]])[] = [
    [
      planJson([part("PI1", "PI2"), part("PI2", "PI1")]),
      ["the parts wait on each other: PI1 -> PI2 -> PI1"],
    ],
    [planJson([part("PI1", "PI4"), part("PI2")]), ["PI1 waits on PI4, which is not in the plan"]],
    [planJson([part("PI1"), part("PI1")]), ["PI1 is there twice"]],
    [planJson([{ ...part("PI1"), title: " " }, part("PI2")]), ["PI1 has no title"]],
    [planJson([{ ...part("PI1"), files: [] }, part("PI2")]), ["PI1 names no file"]],
  ];
  for (const [text, lines] of cases) {
    const out = cutIssue("cut", "5", "--plan", file("plan.json", text));
    assert.deepEqual([out["reason"], out["lines"]], ["malformed", lines]);
  }
  for (const text of [
    "not JSON",
    "{}",
    '{"parts":[{"id":"PI1"}]}',
    '{"parts":[{"id":"A","title":"t","body":"b","waitsOn":[],"files":["- `a.ts`: wide"]}]}',
  ]) {
    const out = cutIssue("cut", "5", "--plan", file("plan.json", text));
    assert.equal(out["reason"], "malformed", text);
    assert.match(String(out["lines"]), /not JSON of the shape/u, text);
  }
  const bad = { ...part("PI2"), body: file("bad.md", "## Goal\n\nG.\n") };
  const out = cutIssue("cut", "5", "--plan", planOf(part("PI1"), bad));
  assert.deepEqual([out["reason"], out["part"]], ["lint", "PI2"]);
  assert.ok(codesOf(out["reasons"]).includes("sections"));
  assert.deepEqual(ghLog(), []);
});

test("cut stops cut-before on a marked issue, planned on a planned one, and writes nothing", () => {
  setup();
  const plan = twoParts();
  for (const [body, issues] of [
    ["**[plan-issues]** Cut: filing 0 of 2\n", []],
    ["**[plan-issues]** Cut: filing 1 of 2\n\n- #7\n", [7]],
    ["**[plan-issues]** Cut: complete\n\n- #7\n- #8\n", [7, 8]],
  ] as const) {
    marked(body);
    const out = cutIssue("cut", "5", "--plan", plan);
    assert.deepEqual([out["reason"], out["issues"]], ["cut-before", issues]);
  }
  writeFileSync(join(fake, "comments"), "");
  original({ labels: ["driving", "planned"] });
  assert.equal(cutIssue("cut", "5", "--plan", plan)["reason"], "planned");
  original({ state: "CLOSED" });
  assert.equal(cutIssue("cut", "5", "--plan", plan)["reason"], "closed");
  assert.deepEqual(writes(), []);
});

test("cut stops cut-before on a mark that holds an unescaped U+0085, and writes nothing", () => {
  setup();
  marked("**[plan-issues]** Cut: complete\n\n- #7\n- #8\n\nFiled\u0085by hand.\n");
  assert.ok(read("comments").includes("\u0085"));
  const out = cutIssue("cut", "5", "--plan", twoParts());
  assert.deepEqual([out["reason"], out["issues"]], ["cut-before", [7, 8]]);
  assert.deepEqual(writes(), []);
});

test("cut on an issue the login does not hold alone under driving stops not-driven and writes nothing", () => {
  setup();
  const plan = twoParts();
  for (const lost of [
    { assignees: [] },
    { assignees: ["bob"] },
    { assignees: ["me", "bob"] },
    { labels: [] },
    { labels: ["driving", "doing"] },
  ]) {
    original(lost);
    const out = cutIssue("cut", "5", "--plan", plan);
    assert.equal(out["reason"], "not-driven", JSON.stringify(lost));
  }
  assert.deepEqual(writes(), []);
  original({
    assignees: ["Me"],
    blockedBy: [
      [7, "OPEN"],
      [8, "OPEN"],
    ],
  });
  assert.equal(cutIssue("cut", "5", "--plan", plan)["status"], "ok");
});

test("cut that fails after the first part stops halfway, lists it in the mark and leaves its ask on", () => {
  setup();
  writeFileSync(join(fake, "create-fail"), "8");
  const plan = twoParts();
  const out = cutIssue("cut", "5", "--plan", plan);
  assert.deepEqual(
    [out["status"], out["reason"], out["filed"]],
    ["stop", "halfway", [filed("PI1", 7)]],
  );
  assert.match(String(out["error"]), /HTTP 502/u);
  assert.match(String(out["message"]), /remove ask from #7 and from #5/u);
  assert.match(String(out["message"]), /close #7 as not planned and remove ask from #5/u);
  assert.equal(marks().at(-1), "**[plan-issues]** Cut: filing 1 of 2\n\n- #7\n");
  assert.deepEqual(writes(), [...LABEL_WRITES, POST, created("PI1"), REWRITE, created("PI2")]);
  marked(marks().at(-1) ?? "");
  writeFileSync(join(fake, "gh.log"), "");
  const again = cutIssue("cut", "5", "--plan", plan);
  assert.deepEqual([again["reason"], again["issues"]], ["cut-before", [7]]);
  assert.deepEqual(writes(), []);
});

const listedIssue = (id: string, number: number, more: Readonly<Record<string, unknown>> = {}) => ({
  number,
  title: `Part ${id}`,
  body: good(id).trim().replaceAll("\n", "\r\n"),
  url: `https://github.com/o/r/issues/${number}`,
  ...more,
});

test("cut that fails on its first part claims no issue that was there before or holds another text, and says one may exist", () => {
  const lists = [
    [],
    [listedIssue("PI1", 6)],
    [listedIssue("PI1", 7, { body: good("another cut") })],
    [listedIssue("PI1", 7, { title: "Another title" })],
    null,
  ];
  for (const list of lists) {
    setup();
    writeFileSync(join(fake, "create-fail"), "7");
    rmSync(join(fake, "list"));
    if (list !== null) {
      writeFileSync(join(fake, "list"), JSON.stringify(list));
    }
    const out = cutIssue("cut", "5", "--plan", twoParts());
    assert.deepEqual([out["reason"], out["filed"]], ["halfway", []]);
    assert.match(String(out["error"]), /HTTP 502/u);
    assert.match(
      String(out["message"]),
      /no planned issue listed.*"Part PI1" was not found.*newer than the Cut comment on #5.*remove ask from #5/u,
    );
    assert.deepEqual(marks(), ["**[plan-issues]** Cut: filing 0 of 2\n"]);
  }
});

test("cut lists an issue gh filed before it failed to add the relationship, first or later", () => {
  for (const [fails, id, want] of [
    ["7", "PI1", [filed("PI1", 7)]],
    ["8", "PI2", [filed("PI1", 7), filed("PI2", 8)]],
  ] as const) {
    setup();
    writeFileSync(join(fake, "create-fail"), fails);
    writeFileSync(
      join(fake, "half-list"),
      JSON.stringify([listedIssue(id, Number(fails)), listedIssue(id, 4)]),
    );
    const out = cutIssue("cut", "5", "--plan", twoParts());
    assert.deepEqual([out["reason"], out["filed"]], ["halfway", want]);
    assert.match(String(out["error"]), /HTTP 502/u);
    const numbers = want.map(({ number }) => `#${number}`).join(", ");
    assert.ok(String(out["message"]).includes(`with ${numbers} filed. To keep`));
    assert.ok(
      String(out["message"]).includes(
        `check that #5 is blocked by ${numbers} and has each as a sub-issue, then`,
      ),
    );
    assert.deepEqual(readCutMark(marks().at(-1) ?? ""), {
      state: "filing",
      issues: want.map(({ number }) => number),
    });
    assert.ok(!writes().some((line) => line.startsWith("issue edit")));
  }
});

test("cut stops halfway with every ask on when the original is not blocked by a filed part", () => {
  setup();
  original({ blockedBy: [[7, "OPEN"]], subIssues: [7, 8] });
  const out = cutIssue("cut", "5", "--plan", twoParts());
  assert.deepEqual(
    [out["reason"], out["filed"], out["error"]],
    ["halfway", [filed("PI1", 7), filed("PI2", 8)], "#5 is not blocked by #8"],
  );
  assert.deepEqual(
    writes().filter((line) => line.startsWith("issue edit")),
    [],
  );
  assert.equal(marks().at(-1), "**[plan-issues]** Cut: filing 2 of 2\n\n- #7\n- #8\n");
});

test("cut stops halfway with every ask on when a part is no sub-issue of the original", () => {
  const both = [
    [7, "OPEN"],
    [8, "OPEN"],
  ] as const;
  for (const [links, error] of [
    [{ blockedBy: both, subIssues: [7] }, "#5 does not have #8 as a sub-issue"],
    [
      { blockedBy: [[8, "OPEN"]], subIssues: [7] },
      "#5 is not blocked by #7, and #5 does not have #8 as a sub-issue",
    ],
  ] as const) {
    setup();
    original(links);
    const out = cutIssue("cut", "5", "--plan", twoParts());
    assert.deepEqual(
      [out["reason"], out["filed"], out["error"]],
      ["halfway", [filed("PI1", 7), filed("PI2", 8)], error],
    );
    assert.deepEqual(
      writes().filter((line) => line.startsWith("issue edit")),
      [],
    );
    assert.equal(marks().at(-1), "**[plan-issues]** Cut: filing 2 of 2\n\n- #7\n- #8\n");
  }
});

test("nothing-left posts the evidence and closes the issue, and stops not-cut and blocked with nothing written", () => {
  setup();
  const evidence = file("nothing-left.md", "- Retry works\n  - ran: x\n  - saw: y\n");
  const args = ["nothing-left", "5", "--evidence", evidence];
  original({ blockedBy: [[7, "OPEN"]] });
  assert.equal(cutIssue(...args)["reason"], "not-cut");
  marked("**[plan-issues]** Cut: complete\n\n- #7\n- #8\n");
  original({
    blockedBy: [
      [7, "CLOSED"],
      [8, "OPEN"],
    ],
  });
  const blocked = cutIssue(...args);
  assert.deepEqual([blocked["reason"], blocked["issues"]], ["blocked", [8]]);
  original({ state: "CLOSED" });
  assert.equal(cutIssue(...args)["reason"], "closed");
  assert.deepEqual(writes(), []);
  assert.ok(!existsSync(join(fake, "posted")));
  const done = { status: "ok", number: 5, url: "https://github.com/o/r/issues/5" };
  const wanted = ["issue comment 5 --body-file -", "issue close 5 --reason completed"];
  original({ blockedBy: [[7, "CLOSED"]] });
  assert.deepEqual(cutIssue(...args), done);
  assert.deepEqual(writes(), wanted);
  assert.equal(read("posted"), `**[workflow]** Nothing left\n\n${readFileSync(evidence, "utf8")}`);
});

test("nothing-left --driven stops not-driven on an issue its drive lost, and without the flag closes it", () => {
  setup();
  marked("**[plan-issues]** Cut: complete\n\n- #7\n");
  const evidence = file("nothing-left.md", "- Retry works\n");
  const args = ["nothing-left", "5", "--evidence", evidence];
  const wanted = ["issue comment 5 --body-file -", "issue close 5 --reason completed"];
  for (const lost of [
    { assignees: [] },
    { assignees: ["bob"] },
    { labels: [] },
    { labels: ["driving", "doing"] },
  ]) {
    writeFileSync(join(fake, "gh.log"), "");
    original({ ...lost, blockedBy: [[7, "CLOSED"]] });
    const given = JSON.stringify(lost);
    assert.equal(cutIssue(...args, "--driven")["reason"], "not-driven", given);
    assert.deepEqual(writes(), [], given);
    assert.equal(cutIssue(...args)["status"], "ok", given);
    assert.deepEqual(writes(), wanted, given);
  }
  writeFileSync(join(fake, "gh.log"), "");
  original({ blockedBy: [[7, "CLOSED"]] });
  assert.equal(cutIssue(...args, "--driven")["status"], "ok");
  assert.deepEqual(writes(), wanted);
});

test("a run may cut only when its mode is driven and the issue is not planned and not marked, and a marked issue is after in any run", () => {
  const either = [false, true];
  const modes = ["ask", "normal", "express", "driven"] as const;
  const all = modes.flatMap((mode) =>
    either.flatMap((planned) => either.map((marked) => ({ mode, planned, marked }))),
  );
  assert.equal(all.length, 16);
  for (const at of all) {
    const may = at.mode === "driven" && !at.planned;
    assert.equal(cutStanceOf(at), at.marked ? "after" : may ? "may" : "no", JSON.stringify(at));
  }
  assert.equal(all.filter((at) => cutStanceOf(at) === "may").length, 1);
  assert.equal(all.filter((at) => cutStanceOf(at) === "after").length, 8);
});
