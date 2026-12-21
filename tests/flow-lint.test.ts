import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  begun,
  breaks,
  captured,
  CMD,
  evidenceFile,
  finding,
  FIXED,
  SIBLINGS,
  flow,
  flowJson,
  gives,
  passes,
  read,
  refused,
  replyFile,
  roundFile,
  seatFile,
  setup,
  STANDALONE,
  tmp,
  twoFindings,
  write,
  wt,
} from "./flow-fixtures.ts";
import { codesOf } from "./lint-codes.ts";

const bareCMD = CMD.replaceAll("`", "");

const RUN = "/abs/plugin/scripts/flow.sh run /abs/wt";
const SEATS = "/abs/wt/work-reports/2026-09-19-1346-a1b2c3d/seats";

const EVIDENCE = `# Task 2, evidence

## Acceptance criteria

- changes: \`npm test -- retry\` exits 0 with \`PASS stops at zero attempts\`
  - before: exit 1, \`FAIL stops at zero attempts\`
  - ran: \`npm test -- retry\`
  - saw: exit 0, \`PASS stops at zero attempts\`
- changes: \`npm run e2e -- retry\` exits 0 with \`1 passed\`
  - not run: no network in this environment

## Flows

- sign out, then sign in again
  - ran: \`npm run e2e -- signin\`
  - saw: \`3 passed\`

## Reproduced first

- ran: \`npm test -- retry\` before the fix
  - saw: \`FAIL stops at zero attempts\`
`;

const SEAT = `# Task 2, round 1, seat a

## Findings

### 1. \`retryJob\` calls the job once when \`maxAttempts\` is 0

Command: \`${RUN} a ${SEATS}/a/retry-zero\`
Printed: exit 1, \`expected 0 calls, got 1\`
Required: the retry stops at zero attempts (acceptance criterion 1)

## Not run

- \`npm run e2e -- signin\`: needs a browser that is not here
`;

const DRAFT = `# task-1, round 2, draft

## Earlier findings

- R1.1 resolved: ran: \`${RUN} a ${SEATS}/a/stale-cache\`; saw: exit 0, \`2 passed\`
- R1.2 stands: ran: \`${RUN} a ${SEATS}/a/retry-zero\`; saw: exit 1, \`expected 0 calls, got 1\`

## New findings

### R2.1 \`cache.ts\` \`clearCache\` empties the sign-in value

Found by: a
Command: \`${RUN} a ${SEATS}/a/signin\`
Printed: exit 1, \`1 failed: the form finds an empty cache\`

### R2.2 the second sign-in finds no cached value

Found by: b
Command: \`${RUN} b ${SEATS}/b/signin-twice\`
Printed: exit 1, \`expected a cached value, got undefined\`

## Dropped

- a: 1, the command exited 0, so the failure did not show (finding 2)
- b: none
`;

const JUDGEMENT = `Seats: a on opus, b on fable

## Keep

- R2.1, R2.2
  Required: sign-in reads the cache after sign-out (design, Shared state)
  Breaks: the second sign-in on one page load never fetches the value

## Drop

None.

## Earlier

- R1.2 stands: \`retryJob\` has to check it before the first call.

## Not run

- \`npm run e2e -- signout\`: no browser here, in any seat
`;

const ROUND = `# task-1, round 2

Seats: a on opus, b on fable

## Earlier findings

- R1.1 resolved: ran: \`${RUN} a ${SEATS}/a/stale-cache\`; saw: exit 0, \`2 passed\`
- R1.2 stands: ran: \`${RUN} a ${SEATS}/a/retry-zero\`; saw: exit 1, \`expected 0 calls, got 1\`; \`retryJob\` has to check it before the first call.

## New findings

### R2.1 \`cache.ts\` \`clearCache\` empties the sign-in value

Found by: a, b
Command: \`${RUN} a ${SEATS}/a/signin\`
Printed: exit 1, \`1 failed: the form finds an empty cache\`
Required: sign-in reads the cache after sign-out (design, Shared state)
Breaks: the second sign-in on one page load never fetches the value

## Dropped

- a: 1, the command exited 0, so the failure did not show (finding 2)
- b: none

## Not run

- \`npm run e2e -- signout\`: no browser here, in any seat

## Verdict

changes-requested
`;

const REPLY = `# Task 2, round 2, reply

- R1.2 fixed: \`retryJob\` returns before the first call when \`maxAttempts\` is 0. ran: \`${RUN} a ${SEATS}/a/retry-zero\`; saw: exit 0; ${SIBLINGS}
- R2.1 disagree: the cache is meant to be empty after sign-out
`;

test("round writes the round file from a draft and a judgement, and the files of the round pass lint", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  roundFile(
    join(R, "task-1-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  const judgement = join(W, "drafts/task-1-round-2-judgement.md");
  write(join(R, "task-1-evidence.md"), EVIDENCE);
  write(join(R, "task-1-round-1-a.md"), SEAT);
  write(join(W, "drafts/task-1-round-2.md"), DRAFT);
  write(judgement, JUDGEMENT);
  const d = flowJson("round", wt, "task-1", judgement);
  assert.deepEqual(
    [d.status, d.verdict, d.open],
    ["ok", "changes-requested", ["R1.2", "R2.1"]],
    JSON.stringify(d),
  );
  assert.equal(read(d.round), ROUND);
  write(join(R, "task-1-round-2-reply.md"), REPLY);
  passes(join(R, "task-1-evidence.md"), "evidence");
  passes(join(R, "task-1-round-1-a.md"), "seat");
  copyFileSync(join(R, "task-1-evidence.md"), join(R, "task-1-round-2-evidence.md"));
  passes(join(R, "task-1-round-2-reply.md"), "reply");
});

test("flow.sh --help exits 0 and names every subcommand with its output, its stops and the files lint checks", () => {
  for (const flag of ["--help", "-h"]) {
    const result = flow(flag);
    assert.equal(result.status, 0, result.stderr);
    const help = result.stdout;
    for (const sub of [
      "run",
      "close",
      "begin",
      "status",
      "design-session",
      "lint",
      "seats",
      "verify",
      "round",
      "record",
      "prompt",
      "decisions",
    ]) {
      assert.match(help, new RegExp(`^flow\\.sh ${sub} `, "mu"), sub);
    }
    for (const shown of [
      '{"status":"ran","seat","snapshot","exit","lines","output"}',
      '"reasons":[{"code","fix"}...]',
      'judgement with "line","why","fix"',
      '{"status":"ok","round","verdict","open","cap","prompt"}',
      '{"status":"ok","scope","round","prompts":[<prompt entry> with "seat"...]}',
      '{"status":"ok","line","phases","diff"}',
      "malformed with",
      "stop  no-run, no-log, no-review",
      "seat file <scope>-round-<r>-<seat>.md",
      "evidence file <scope>-evidence.md",
      "reply <scope>-round-<r>-reply.md",
      "judgement file drafts/<scope>-round-<r>-judgement.md",
    ]) {
      assert.ok(help.includes(shown), shown);
    }
  }
  refused("--help", "lint");
});

test("lint names each reason of a seat file", () => {
  const D = join(tmp, "lint/seat/review");
  const one = join(D, "task-1-round-1-a.md");
  const none = join(D, "task-1-round-1-b.md");
  seatFile(one);
  passes(one, "seat");
  seatFile(none, "none");
  passes(none, "seat");
  assert.doesNotMatch(breaks(one, "sections", ["## Not run", "## Skipped"]), /## Walk/u);
  breaks(one, "sections", ["# Seat", "Seat"]);
  breaks(none, "sections", ["## Findings\n\nNone.", "## Findings\n\nnone"]);
  breaks(one, "sections", [
    "None.",
    "None.\n\n## Walk\n\n- the tests pass\n  - not run: no browser",
  ]);
  breaks(one, "id", ["### 1. ", "### 2. "]);
  breaks(one, "id", ["### 1. ", "### F1. "]);
  breaks(one, "finding", ["Required: the value is fresh", ""]);
  breaks(one, "finding", ["Printed: exit 1, stale", "Printed: exit 1, stale\nPrinted: again"]);
  breaks(one, "command", ["/abs/wt a", "$(pwd) a"]);
  breaks(one, "command", [CMD, bareCMD]);
  breaks(one, "command", ["/abs/wt a /abs/wt/work-reports", "/abs/wt a /abs/other/work-reports"]);
  breaks(one, "command", ["/seats/a/probe", "/seats/a/probe extra"]);
});

test("lint names each reason of a reply", () => {
  const D = join(tmp, "lint/reply/review");
  const first = join(D, "task-1-round-1-reply.md");
  const second = join(D, "task-1-round-2-reply.md");
  roundFile(
    join(D, "task-1-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  roundFile(
    join(D, "task-1-round-2.md"),
    `- R1.1 resolved\n- R1.2 stands again: ran: ${CMD}; saw: exit 1; the value still stays`,
    "None.",
    "changes-requested",
  );
  evidenceFile(join(D, "task-1-round-1-evidence.md"));
  evidenceFile(join(D, "task-1-round-2-evidence.md"));
  replyFile(
    first,
    `- R1.1 ${FIXED}`,
    "  the second line of the answer",
    "- R1.2 disagree: the value is meant to stay",
  );
  replyFile(
    second,
    `- R1.2 fixed: assumed: both fixes took the value to come from the cache; ran: ${CMD}; saw: exit 0; the store is cleared too; ${SIBLINGS}`,
  );
  passes(first, "reply");
  passes(second, "reply");
  breaks(first, "sections", [
    "the value is meant to stay",
    "the value is meant to stay\n\n## Notes",
  ]);
  assert.match(breaks(first, "sections", ["# Reply", "Reply"]), /no `## ` section/u);
  replyFile(join(D, "task-1-round-9-reply.md"), "- R9.1 disagree: there is no such round");
  gives(join(D, "task-1-round-9-reply.md"), ["no-round"]);
  breaks(first, "line", [
    "- R1.2 disagree:",
    "R1.3 disagree: a line with no dash\n- R1.2 disagree:",
  ]);
  breaks(first, "line", ["- R1.2 disagree:", "- R1.3 rejected: no such answer\n- R1.2 disagree:"]);
  breaks(first, "line", ["# Reply\n", "# Reply\n  an indented line under no answer\n"]);
  breaks(first, "missing", ["- R1.2 disagree:", "- R1.3 disagree:"]);
  breaks(second, "missing", ["- R1.2 fixed:", "- R1.1 fixed:"]);
  breaks(first, "ran", [`ran: ${CMD}; saw: exit 0`, "checked it"]);
  breaks(first, "ran", ["; saw: exit 0", ""]);
  breaks(first, "siblings", [`; ${SIBLINGS}`, ""]);
  breaks(first, "siblings", ["; saw: 2 lines, both clear the cache", ""]);
  breaks(second, "siblings", ["siblings: `git grep -n clearCache`", "siblings:"]);
  breaks(
    first,
    "ran",
    [`ran: ${CMD}; saw: exit 0`, "checked it"],
    ["- R1.2 disagree:", "- R1.1 disagree: the rest of it\n- R1.2 disagree:"],
  );
  breaks(second, "assumed", ["assumed: both fixes took the value to come from the cache; ", ""]);
  rmSync(join(D, "task-1-round-1-evidence.md"));
  gives(first, ["no-evidence"]);
  replyFile(
    first,
    "- R1.1 disagree: the value is meant to stay",
    "- R1.2 disagree: the value is meant to stay",
  );
  passes(first, "reply");
});

test("lint names each reason of an evidence file", () => {
  const D = join(tmp, "lint/evidence/review");
  const file = join(D, "task-1-evidence.md");
  evidenceFile(file);
  evidenceFile(join(D, "merge-round-2-evidence.md"));
  passes(file, "evidence");
  passes(join(D, "merge-round-2-evidence.md"), "evidence");
  breaks(file, "sections", ["## Flows", "## Shared state"]);
  assert.match(
    breaks(file, "sections", ["## Acceptance criteria", "## Criteria"]),
    /`## Acceptance criteria`/u,
  );
  breaks(file, "sections", [
    "## Reproduced first\n\n- ran: bash tests/retry.sh before the fix\n  - saw: FAIL stops at zero attempts",
    "## Reproduced first",
  ]);
  breaks(file, "sections", ["## Flows", "## Reproduced first\n\nNone.\n\n## Flows"]);
  breaks(file, "entry", ["  - ran: bash tests/run.sh\n", ""]);
  breaks(file, "entry", ["  - not run: no browser here", "  - skipped: no browser here"]);
  breaks(file, "entry", ["  - saw: 3 passed", "  saw: 3 passed"]);
  breaks(file, "entry", [
    "- ran: bash tests/retry.sh before the fix",
    "- bash tests/retry.sh before the fix",
  ]);
  breaks(file, "entry", ["  - saw: FAIL stops at zero attempts", "  - ran: again"]);
  breaks(file, "entry", ["  - ran: bash tests/retry.sh\n  - saw: PASS\n", ""]);
  breaks(file, "label", ["- keeps: the tests pass", "- the tests pass"]);
  breaks(file, "label", ["- changes: the retry", "- adds: the retry"]);
  breaks(file, "label", ["- keeps: the tests pass", "- keeps:"]);
});

test("lint names each reason of a plan.md: a task with no Reason: line, a numbering gap, and no ## Tasks", () => {
  const file = join(tmp, "lint/plan/plan.md");
  write(
    file,
    "## Tasks\n\n### 1. Add the reader\n\nReason: the reader is judged alone\n\n### 2. Use the reader\n\nReason: the callers are judged alone\n\n```markdown\n### 9. Inside a fence\n```\n",
  );
  passes(file, "plan");
  assert.match(
    breaks(file, "reason", ["Reason: the callers are judged alone\n", "Uses it.\n"]),
    /`Reason: whole`/u,
  );
  breaks(file, "reason", [
    "Reason: the reader is judged alone",
    "reason: the reader is judged alone",
  ]);
  breaks(file, "number", ["### 2. Use the reader", "### 3. Use the reader"]);
  breaks(file, "number", ["### 1. Add the reader", "### 0. Add the reader"]);
  breaks(file, "tasks", ["## Tasks", "## Steps"]);
  write(file, "## Tasks\n\n### 1. Fix the cache\n\nReason: whole\n");
  passes(file, "plan");
  write(file, "## Tasks\n\nNothing yet.\n");
  gives(file, ["tasks"]);
});

test("lint passes each file of a two-round review in the order it is written", () => {
  const D = join(tmp, "lint/flow/review");
  evidenceFile(join(D, "task-1-evidence.md"));
  passes(join(D, "task-1-evidence.md"), "evidence");
  seatFile(join(D, "task-1-round-1-a.md"));
  passes(join(D, "task-1-round-1-a.md"), "seat");
  seatFile(join(D, "task-1-round-1-b.md"), "none");
  passes(join(D, "task-1-round-1-b.md"), "seat");
  roundFile(join(D, "task-1-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  evidenceFile(join(D, "task-1-round-1-evidence.md"));
  passes(join(D, "task-1-round-1-evidence.md"), "evidence");
  replyFile(join(D, "task-1-round-1-reply.md"), `- R1.1 ${FIXED}`);
  passes(join(D, "task-1-round-1-reply.md"), "reply");
  seatFile(join(D, "task-1-round-2-a.md"), "none");
  passes(join(D, "task-1-round-2-a.md"), "seat");
  seatFile(join(D, "task-1-round-2-b.md"), "none");
  passes(join(D, "task-1-round-2-b.md"), "seat");
});

test("lint stops on a missing file and names a file outside Names", () => {
  const D = join(tmp, "lint/names/review");
  const missing = flowJson("lint", join(D, "task-1-evidence.md"));
  assert.deepEqual([missing.status, missing.reason], ["stop", "no-file"]);
  mkdirSync(join(D, "task-1-round-2.md"), { recursive: true });
  const directory = flowJson("lint", join(D, "task-1-round-2.md"));
  assert.deepEqual([directory.status, directory.reason], ["stop", "no-file"]);
  write(join(D, "notes.md"), "# Notes\n");
  const notes = flowJson("lint", join(D, "notes.md"));
  assert.deepEqual(
    [notes.status, notes.ok, notes.kind, codesOf(notes.reasons)],
    ["ok", false, null, ["name"]],
  );
  evidenceFile(join(D, "integration-evidence.md"));
  gives(join(D, "integration-evidence.md"), ["name"]);
  roundFile(join(D, "task-1-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  const round = flowJson("lint", join(D, "task-1-round-1.md"));
  assert.deepEqual(
    [round.status, round.ok, round.kind, codesOf(round.reasons)],
    ["ok", false, null, ["name"]],
  );
  refused("lint");
  refused("lint", "relative.md");
  refused("lint", join(D, "notes.md"), join(D, "notes.md"));
});
