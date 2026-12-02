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
  flowJson,
  gives,
  passes,
  read,
  refused,
  replyFile,
  reviewFiles,
  roundFile,
  seatFile,
  setup,
  STANDALONE,
  tmp,
  twoFindings,
  WALK,
  write,
  wt,
} from "./flow-fixtures.ts";

const bareCMD = CMD.replaceAll("`", "");

test("the examples in review-files.md pass lint, and round writes the round example from the draft and judgement examples", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  roundFile(
    join(R, "task-2-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  const judgement = join(W, "drafts/task-2-round-2-judgement.md");
  const names = new Map([
    ["# Task 2, evidence", join(R, "task-2-evidence.md")],
    ["# Task 2, round 1, seat a", join(R, "task-2-round-1-a.md")],
    ["# task-2, round 2, draft", join(W, "drafts/task-2-round-2.md")],
    ["Seats: a on opus, b on fable", judgement],
  ]);
  const blocks = new Map(
    [...read(reviewFiles).matchAll(/^```markdown\n([\s\S]*?)^```$/gm)].map(
      ([, block = ""]) => [block.split("\n", 1)[0] ?? "", block] as const,
    ),
  );
  for (const [first, path] of names) {
    write(path, blocks.get(first) ?? "");
  }
  const d = flowJson("round", wt, "task-2", judgement);
  assert.deepEqual(
    [d.status, d.verdict, d.open],
    ["ok", "changes-requested", ["R1.2", "R2.1"]],
    JSON.stringify(d),
  );
  assert.equal(read(d.round), blocks.get("# task-2, round 2"));
  write(join(R, "task-2-round-2-reply.md"), blocks.get("# Task 2, round 2, reply") ?? "");
  passes(join(R, "task-2-evidence.md"), "evidence");
  passes(join(R, "task-2-round-1-a.md"), "seat");
  copyFileSync(join(R, "task-2-evidence.md"), join(R, "task-2-round-2-evidence.md"));
  passes(join(R, "task-2-round-2-reply.md"), "reply");
});

test("lint names each reason of a seat file", () => {
  const D = join(tmp, "lint/seat/review");
  const one = join(D, "task-5-round-1-a.md");
  const none = join(D, "task-5-round-1-b.md");
  const walked = join(D, "integration-round-1-a.md");
  seatFile(one);
  passes(one, "seat");
  seatFile(none, "none");
  passes(none, "seat");
  seatFile(walked, "one", WALK);
  passes(walked, "seat");
  breaks(one, "sections", ["## Not run", "## Skipped"]);
  breaks(one, "sections", ["# Seat", "Seat"]);
  breaks(none, "sections", ["## Findings\n\nNone.", "## Findings\n\nnone"]);
  breaks(one, "sections", [
    "None.",
    "None.\n\n## Walk\n\n- the tests pass\n  - not run: no browser",
  ]);
  breaks(walked, "sections", ["## Walk", "## Walking"]);
  breaks(one, "id", ["### 1. ", "### 2. "]);
  breaks(one, "id", ["### 1. ", "### F1. "]);
  breaks(one, "finding", ["Required: the value is fresh", ""]);
  breaks(one, "finding", ["Printed: exit 1, stale", "Printed: exit 1, stale\nPrinted: again"]);
  breaks(one, "command", ["/abs/wt a", "$(pwd) a"]);
  breaks(one, "command", [CMD, bareCMD]);
  breaks(one, "command", ["/abs/wt a /abs/wt/work-reports", "/abs/wt a /abs/other/work-reports"]);
  breaks(one, "command", ["/seats/a/probe", "/seats/a/probe extra"]);
  breaks(walked, "entry", ["  - saw: ok\n", ""]);
  breaks(walked, "entry", ["  - not run: no browser here", "  - skipped"]);
});

test("lint names each reason of a reply", () => {
  const D = join(tmp, "lint/reply/review");
  const first = join(D, "task-3-round-1-reply.md");
  const second = join(D, "task-3-round-2-reply.md");
  roundFile(
    join(D, "task-3-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  roundFile(
    join(D, "task-3-round-2.md"),
    `- R1.1 resolved\n- R1.2 stands again: ran: ${CMD}; saw: exit 1; the value still stays`,
    "None.",
    "changes-requested",
  );
  evidenceFile(join(D, "task-3-round-1-evidence.md"));
  evidenceFile(join(D, "task-3-round-2-evidence.md"));
  replyFile(
    first,
    `- R1.1 ${FIXED}`,
    "  the second line of the answer",
    "- R1.2 disagree: the value is meant to stay",
  );
  replyFile(
    second,
    `- R1.2 fixed: assumed: both fixes took the value to come from the cache; ran: ${CMD}; saw: exit 0; the store is cleared too`,
  );
  passes(first, "reply");
  passes(second, "reply");
  breaks(first, "sections", [
    "the value is meant to stay",
    "the value is meant to stay\n\n## Notes",
  ]);
  breaks(first, "sections", ["# Reply", "Reply"]);
  replyFile(join(D, "task-3-round-9-reply.md"), "- R9.1 disagree: there is no such round");
  gives(join(D, "task-3-round-9-reply.md"), ["no-round"]);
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
  breaks(
    first,
    "ran",
    [`ran: ${CMD}; saw: exit 0`, "checked it"],
    ["- R1.2 disagree:", "- R1.1 disagree: the rest of it\n- R1.2 disagree:"],
  );
  breaks(second, "assumed", ["assumed: both fixes took the value to come from the cache; ", ""]);
  rmSync(join(D, "task-3-round-1-evidence.md"));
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
  const file = join(D, "task-6-evidence.md");
  evidenceFile(file);
  evidenceFile(join(D, "merge-round-2-evidence.md"));
  passes(file, "evidence");
  passes(join(D, "merge-round-2-evidence.md"), "evidence");
  breaks(file, "sections", ["## Flows", "## Shared state"]);
  breaks(file, "sections", ["## Acceptance criteria", "## Criteria"]);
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
  mkdirSync(join(D, "task-1-round-1.md"), { recursive: true });
  const directory = flowJson("lint", join(D, "task-1-round-1.md"));
  assert.deepEqual([directory.status, directory.reason], ["stop", "no-file"]);
  write(join(D, "notes.md"), "# Notes\n");
  const notes = flowJson("lint", join(D, "notes.md"));
  assert.deepEqual(
    [notes.status, notes.ok, notes.kind, notes.reasons],
    ["ok", false, null, ["name"]],
  );
  evidenceFile(join(D, "integration-evidence.md"));
  gives(join(D, "integration-evidence.md"), ["name"]);
  roundFile(join(D, "task-2-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  const round = flowJson("lint", join(D, "task-2-round-1.md"));
  assert.deepEqual(
    [round.status, round.ok, round.kind, round.reasons],
    ["ok", false, null, ["name"]],
  );
  refused("lint");
  refused("lint", "relative.md");
  refused("lint", join(D, "notes.md"), join(D, "notes.md"));
});
