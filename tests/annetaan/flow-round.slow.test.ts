import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  begun,
  captured,
  lines,
  CMD,
  evidenceFile,
  finding,
  FIXED,
  flow,
  flowJson,
  inWork,
  judgementFile,
  mergeInProgress,
  orNone,
  read,
  refused,
  replyFile,
  roundFile,
  roundFromJudgement,
  scoped,
  setup,
  FROM_ISSUE,
  twoFindings,
  write,
  wt,
} from "./flow-fixtures.ts";
import {
  JUDGEMENT_FIXES,
  type JudgementWhy,
} from "../../plugins/annetaan/skills/workflow/scripts/pure/round-file.ts";

const draftFinding = (id: string, seat: string, title: string, shown = "exit 1"): string =>
  `### ${id} ${title}\n\nFound by: ${seat}\nCommand: ${CMD}\nPrinted: ${shown}`;

const draftFile = (
  W: string,
  scope: string,
  r: number,
  earlier: readonly string[],
  fresh: readonly string[],
  dropped: readonly string[] = ["- a: none", "- b: none"],
): void => {
  write(
    join(W, "drafts", `${scope}-round-${r}.md`),
    `# ${scope}, round ${r}, draft\n\n## Earlier findings\n\n${orNone(earlier).join("\n")}\n\n## New findings\n\n${orNone(fresh).join("\n\n")}\n\n## Dropped\n\n${dropped.join("\n")}\n`,
  );
};

const samePrompt = (entry: { readonly path: string }, ...args: readonly string[]): void => {
  const written = read(entry.path);
  const again = flowJson("prompt", wt, ...args);
  assert.equal(again.path, entry.path);
  assert.equal(read(entry.path), written, `prompt ${args.join(" ")} wrote another text`);
};

const NONE_JUDGED =
  "Seats: a on opus\n\n## Keep\n\nNone.\n\n## Drop\n\nNone.\n\n## Earlier\n\nNone.\n\n## Not run\n\nNone.\n";

test("round writes the round file from the draft and the judgement", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  inWork(W);
  roundFile(
    join(R, "task-1-round-1.md"),
    "None.",
    `${twoFindings("R1.1", "R1.2")}\n\n${captured(finding("R1.3"))}`,
    "changes-requested",
  );
  draftFile(
    W,
    "task-1",
    2,
    [
      `- R1.1 resolved: ran: ${CMD}; saw: exit 0`,
      `- R1.2 stands again: ran: ${CMD}; saw: exit 1, \`stale\``,
      `- R1.3 stands: ran: ${CMD}; saw: exit 1, \`kept\`; reply: disagree`,
    ],
    [
      draftFinding("R2.1", "a", "the cache keeps a stale value", "exit 1, `stale`"),
      draftFinding("R2.2", "b", "the second sign-in sees the old value"),
      draftFinding("R2.3", "b", "the log is long", "exit 2"),
    ],
    ["- a: none", "- b: 1, the command exited 0, so the failure did not show (finding 2)"],
  );
  const judgement = judgementFile(
    "task-1",
    [
      "Seats: a on opus, b on fable",
      "",
      "## Keep",
      "",
      "- R2.2, R2.1",
      "  Required: sign-in reads the cache after sign-out",
      "  Breaks: the second sign-in never fetches the value",
      "",
      "## Drop",
      "",
      "- R2.3: the length of the log breaks no intent",
      "",
      "## Earlier",
      "",
      "- R1.2 stands: `retryJob` has to check it first",
      "- R1.3 resolved: the value is meant to stay",
      "",
      "## Not run",
      "",
      "- `npm run e2e`: no browser here",
      "",
    ].join("\n"),
  );
  const d = flowJson("round", wt, "task-1", judgement);
  const path = join(R, "task-1-round-2.md");
  assert.deepEqual(d, {
    status: "ok",
    round: path,
    verdict: "changes-requested",
    open: ["R1.2", "R2.1"],
    cap: false,
    prompt: {
      kind: "respond",
      path: join(W, "prompts/respond-task-1.md"),
      agent: null,
      model: null,
      effort: null,
      fallback: null,
    },
  });
  samePrompt(d.prompt, "respond", "task-1");
  assert.equal(
    read(path),
    `# task-1, round 2

Seats: a on opus, b on fable

## Earlier findings

- R1.1 resolved: ran: ${CMD}; saw: exit 0
- R1.2 stands again: ran: ${CMD}; saw: exit 1, \`stale\`; \`retryJob\` has to check it first
- R1.3 resolved: ran: ${CMD}; saw: exit 1, \`kept\`; the value is meant to stay

## New findings

### R2.1 the second sign-in sees the old value

Found by: a, b
Command: ${CMD}
Printed: exit 1
Required: sign-in reads the cache after sign-out
Breaks: the second sign-in never fetches the value

## Dropped

- a: none
- b: 1, the command exited 0, so the failure did not show (finding 2)
- b: R2.3, the length of the log breaks no intent

## Not run

- \`npm run e2e\`: no browser here

## Verdict

changes-requested
`,
  );
  const s = scoped("task-1");
  assert.deepEqual(
    [s.round, s.verdict, s.open],
    [
      3,
      "changes-requested",
      [
        { id: "R1.2", stood: 1, reply: null },
        { id: "R2.1", stood: 0, reply: null },
      ],
    ],
  );
});

test("round stops with no-evidence naming the file, and gives approve once the file is there", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  inWork(W);
  const approves = (scope: string, wanted: string, provide: () => void): void => {
    const judgement = judgementFile(scope, NONE_JUDGED);
    const r = scoped(scope).round;
    const d = flowJson("round", wt, scope, judgement);
    assert.deepEqual(
      [d.status, d.reason, d.file, d.message],
      ["stop", "no-evidence", join(W, wanted), `approve needs ${join(W, wanted)}`],
      scope,
    );
    assert.equal(scoped(scope).round, r, `${scope} wrote a round file on no-evidence`);
    assert.ok(!existsSync(join(W, `prompts/commit-${scope}.md`)), `${scope} wrote a prompt`);
    provide();
    const again = flowJson("round", wt, scope, judgement);
    assert.deepEqual(
      [again.status, again.verdict, again.open, again.cap, again.prompt.kind, again.prompt.path],
      ["ok", "approve", [], false, "commit", join(W, `prompts/commit-${scope}.md`)],
      scope,
    );
    assert.equal(again.prompt.agent, "workflow-worker", scope);
    samePrompt(again.prompt, "commit", scope);
    assert.equal(scoped(scope).verdict, "approve", scope);
  };

  draftFile(W, "task-1", 1, [], []);
  approves("task-1", "review/task-1-evidence.md", () =>
    evidenceFile(join(R, "task-1-evidence.md")),
  );

  mergeInProgress();
  evidenceFile(join(R, "merge-evidence.md"));
  roundFile(join(R, "merge-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  replyFile(join(R, "merge-round-1-reply.md"), `- R1.1 ${FIXED}`);
  draftFile(W, "merge", 2, [`- R1.1 resolved: ran: ${CMD}; saw: exit 0`], []);
  approves("merge", "review/merge-round-1-evidence.md", () =>
    evidenceFile(join(R, "merge-round-1-evidence.md")),
  );
});

test("round stops with no-draft and judgement, with each why", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  inWork(W);
  roundFile(
    join(R, "task-1-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  const good = [
    "Seats: a on opus, b on fable",
    "",
    "## Keep",
    "",
    "- R2.1",
    "  Required: the value is fresh",
    "  Breaks: the second sign-in shows the old value",
    "",
    "## Drop",
    "",
    "- R2.2: the log length breaks no intent",
    "",
    "## Earlier",
    "",
    "- R1.1 stands: it still fails",
    "",
    "## Not run",
    "",
    "None.",
    "",
  ].join("\n");
  const judgement = judgementFile("task-1", good);
  let d = flowJson("round", wt, "task-1", judgement);
  assert.deepEqual([d.status, d.reason], ["stop", "no-draft"]);
  draftFile(
    W,
    "task-1",
    2,
    [`- R1.1 stands: ran: ${CMD}; saw: exit 1`, `- R1.2 resolved: ran: ${CMD}; saw: exit 0`],
    [draftFinding("R2.1", "a", "the value is stale"), draftFinding("R2.2", "b", "the log is long")],
  );
  const cases: readonly (readonly [string, string, number, JudgementWhy, string])[] = [
    ["## Drop", "## Dropped", 9, "shape", ""],
    ["- R2.2: the log length breaks no intent", "None.", 3, "unjudged", " R2.2"],
    ["- R2.2:", "- R2.1:", 11, "twice", " R2.1"],
    ["- R2.1\n", "- R1.1\n", 5, "unknown-id", " R1.1"],
    ["- R1.1 stands: it still fails", "None.", 13, "no-reason", " R1.1"],
    ["- R1.1 stands:", "- R1.1 resolved:", 15, "not-disagree", " R1.1"],
  ];
  for (const [old, replacement, line, why, id] of cases) {
    assert.equal(good.split(old).length, 2, old);
    write(judgement, good.replace(old, replacement));
    d = flowJson("round", wt, "task-1", judgement);
    const fix = JUDGEMENT_FIXES[why];
    assert.match(fix, /`[^`]+`/u, why);
    assert.deepEqual(
      [d.status, d.reason, d.line, d.why, d.fix, d.message],
      ["stop", "judgement", line, why, fix, `${judgement} line ${line}: ${why}${id} — ${fix}`],
    );
    assert.ok(!existsSync(join(R, "task-1-round-2.md")), `${why} wrote the round file`);
  }
  write(judgement, good);
  assert.equal(flowJson("round", wt, "task-1", judgement).verdict, "changes-requested");
  d = flowJson("round", wt, "task-1", judgement);
  assert.deepEqual([d.status, d.reason], ["stop", "no-draft"]);
});

test("round prints cap after the fifth round without approve", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  inWork(W);
  for (let r = 1; r <= 5; r += 1) {
    draftFile(W, "task-1", r, r === 1 ? [] : [`- R${r - 1}.1 resolved: ran: ${CMD}; saw: exit 0`], [
      draftFinding(`R${r}.1`, "a", "the value is stale"),
    ]);
    const d = roundFromJudgement("task-1");
    assert.deepEqual(
      [d.verdict, d.open, d.cap, d.prompt?.kind ?? null],
      ["changes-requested", [`R${r}.1`], r === 5, r === 5 ? null : "respond"],
      `round ${r}`,
    );
  }
  assert.deepEqual([scoped("task-1").round, scoped("task-1").cap], [6, true]);
});

test("round refuses a wrong argument count and a relative or missing judgement path", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  inWork(W);
  const judgement = judgementFile("task-1", NONE_JUDGED);
  refused("round", wt, "task-1");
  refused("round", wt, "task-1", judgement, "x");
  refused("round", "relative/wt", "task-1", judgement);
  refused("round", wt, "task-1", "drafts/task-1-round-1-judgement.md");
  const missing = flow("round", wt, "task-1", join(W, "drafts/none.md"));
  assert.deepEqual(
    [missing.status, captured(missing.stderr)],
    [1, `flow: no such file: ${join(W, "drafts/none.md")}`],
  );
  const scope = flow("round", wt, "task-x", judgement);
  assert.deepEqual(
    [scope.status, lines(scope.stderr).at(-1)],
    [1, "flow: <scope>: not task-<k> or merge: task-x"],
  );
});
