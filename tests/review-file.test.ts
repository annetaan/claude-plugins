import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FIXES,
  lintReasons,
  scopeState,
  sectionsFix,
  type ReviewDir,
} from "../plugins/annetaan/scripts/pure/review-file.ts";

const NAMED = { kind: null, reasons: [{ code: "name", fix: FIXES.name }] };

test("every lint reason carries a fix that names the shape to write", () => {
  for (const [code, fix] of Object.entries(FIXES)) {
    assert.match(fix, /`[^`]+`/u, code);
  }
  assert.match(FIXES.name, /`decisions\.md`/u);
  assert.match(
    FIXES.command,
    /e\.g\. ``Command: `\/\S+\/flow\.sh run \/\S+ a \/\S+\/work-reports\/\S+` ``/u,
  );
});

test("sectionsFix names the sections of each kind", () => {
  const seat = sectionsFix("seat", "task-1", 1);
  assert.match(seat, /`## Findings`, `## Not run` in this order/u);
  assert.doesNotMatch(seat, /Walk/u);
  assert.doesNotMatch(sectionsFix("seat", "integration", 2), /Walk/u);
  assert.match(sectionsFix("seat", "integration", 1), /`## Findings`, `## Not run` and `## Walk`/u);
  assert.match(
    sectionsFix("evidence", "task-1", null),
    /`## Acceptance criteria`, then `## Flows` and `## Reproduced first`/u,
  );
  assert.match(sectionsFix("reply", "task-1", 1), /use no `## ` section/u);
});

const command = "`/x/flow.sh run /wt a /wt/work-reports/2026-01-01-0000-aaaaaaa/seats/a/p`";

const seatFile = [
  "# task-1, round 1, seat a",
  "",
  "## Findings",
  "",
  "### 1. 入力が空のとき壊れる",
  "",
  `Command: ${command}`,
  "Printed: exit 1",
  "Required: 空の入力を受け付ける",
  "",
  "## Not run",
  "",
  "なし。",
  "",
].join("\n");

const roundFile = (r: number, earlier: readonly string[], title: string): string =>
  [
    `# task-1, round ${r}`,
    "",
    "Seats: a",
    "",
    "## Earlier findings",
    "",
    ...(earlier.length > 0 ? earlier : ["None."]),
    "",
    "## New findings",
    "",
    `### R${r}.1 ${title}`,
    "",
    "Found by: a",
    `Command: ${command}`,
    "Printed: exit 1",
    "Required: 直す",
    "Breaks: 設計の意図",
    "",
    "## Dropped",
    "",
    "- a: none",
    "",
    "## Not run",
    "",
    "None.",
    "",
    "## Verdict",
    "",
    "changes-requested",
    "",
  ].join("\n");

test("lintReasons passes a seat file whose finding title is written in Japanese", () => {
  const dir: ReviewDir = { "review/task-1-round-1-a.md": seatFile };
  assert.deepEqual(lintReasons(dir, "review/task-1-round-1-a.md"), { kind: "seat", reasons: [] });
});

test("lintReasons names a file that is no review file, and a round file", () => {
  assert.deepEqual(lintReasons({}, "review/notes.md"), NAMED);
  const dir: ReviewDir = { "review/task-1-round-1.md": roundFile(1, [], "日本語のタイトル") };
  assert.deepEqual(lintReasons(dir, "review/task-1-round-1.md"), NAMED);
});

const evidenceFile = (...criteria: readonly string[]): ReviewDir => ({
  "review/task-1-evidence.md": [
    "# task-1, evidence",
    "",
    "## Acceptance criteria",
    "",
    ...criteria,
    "",
  ].join("\n"),
});

const evidenceReasons = (...criteria: readonly string[]): readonly string[] =>
  lintReasons(evidenceFile(...criteria), "review/task-1-evidence.md").reasons.map(
    ({ code }) => code,
  );

test("lintReasons passes labelled criteria with an optional before-run and an after-run", () => {
  assert.deepEqual(
    evidenceReasons(
      "- changes: `bash tests/retry.sh` prints PASS",
      "  - before: exit 1, FAIL",
      "  - ran: `bash tests/retry.sh`",
      "  - saw: PASS",
      "- keeps: 既存のテストが通る",
      "  - ran: `bash tests/run.sh`",
      "  - saw: ok",
      "- changes: the browser flow signs in",
      "  - not run: no browser here",
    ),
    [],
  );
});

test("lintReasons names a criterion with no label or an unknown one as label", () => {
  assert.deepEqual(
    evidenceReasons("- the tests pass", "  - ran: `bash tests/run.sh`", "  - saw: ok"),
    ["label"],
  );
  assert.deepEqual(
    evidenceReasons("- adds: the tests pass", "  - ran: `bash tests/run.sh`", "  - saw: ok"),
    ["label"],
  );
});

test("lintReasons names a criterion with a before-run and no after-run as entry", () => {
  assert.deepEqual(evidenceReasons("- changes: the retry stops", "  - before: exit 1, FAIL"), [
    "entry",
  ]);
});

test("lintReasons names both entry and label when a criterion has neither", () => {
  assert.deepEqual(evidenceReasons("- the retry stops", "  - before: exit 1, FAIL"), [
    "entry",
    "label",
  ]);
});

test("scopeState reads a finding titled in Japanese, its stands mark and the reply", () => {
  const dir: ReviewDir = {
    "review/task-1-round-1.md": roundFile(1, [], "日本語のタイトル"),
    "review/task-1-round-2.md": roundFile(2, ["- R1.1 stands: まだ壊れる"], "別の指摘"),
    "review/task-1-round-2-reply.md": [
      "# task-1, round 2, reply",
      "",
      "- R1.1 fixed: 空の入力を通した。ran: `bash t.sh`; saw: ok",
      "- R2.1 disagree: 設計どおり",
      "",
    ].join("\n"),
  };
  const state = scopeState(dir, "task-1");
  assert.equal(state.round, 3);
  assert.equal(state.verdict, "changes-requested");
  assert.equal(state.cap, false);
  assert.deepEqual(state.open, [
    { id: "R1.1", stood: 1, reply: "fixed" },
    { id: "R2.1", stood: 0, reply: "disagree" },
  ]);
});

test("scopeState sorts rounds as numbers", () => {
  const dir: ReviewDir = Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => [
      `review/task-1-round-${i + 1}.md`,
      roundFile(i + 1, [], "指摘"),
    ]),
  );
  const state = scopeState(dir, "task-1");
  assert.equal(state.round, 11);
  assert.equal(state.cap, true);
  assert.deepEqual(
    state.open.map((one) => one.id),
    ["R10.1"],
  );
});

test("scopeState lists the seats that wrote a file for the next round, in seat order", () => {
  const before: ReviewDir = { "review/task-1-round-1-b.md": seatFile };
  assert.deepEqual(scopeState(before, "task-1").seatFiles, ["b"]);
  const both: ReviewDir = { ...before, "review/task-1-round-1-a.md": seatFile };
  assert.deepEqual(scopeState(both, "task-1").seatFiles, ["a", "b"]);
  const next: ReviewDir = { ...both, "review/task-1-round-1.md": roundFile(1, [], "指摘") };
  assert.deepEqual(scopeState(next, "task-1").seatFiles, []);
  const second: ReviewDir = { ...next, "review/task-1-round-2-a.md": seatFile };
  assert.deepEqual(scopeState(second, "task-1").seatFiles, ["a"]);
  assert.deepEqual(scopeState(second, "task-2").seatFiles, []);
});

test("scopeState reports the evidence file the next round reads", () => {
  const evidence = "# Evidence\n";
  assert.equal(scopeState({}, "task-1").evidence, false);
  assert.equal(scopeState({ "review/task-1-evidence.md": evidence }, "task-1").evidence, true);
  assert.equal(scopeState({ "review/merge-evidence.md": evidence }, "merge").evidence, true);
  assert.equal(
    scopeState({ "review/integration-evidence.md": evidence }, "integration").evidence,
    false,
  );
  const round: ReviewDir = {
    "review/task-1-evidence.md": evidence,
    "review/task-1-round-1.md": roundFile(1, [], "指摘"),
  };
  assert.equal(scopeState(round, "task-1").evidence, false);
  assert.equal(
    scopeState({ ...round, "review/task-1-round-1-evidence.md": evidence }, "task-1").evidence,
    true,
  );
  const integration: ReviewDir = {
    "review/integration-round-1.md": roundFile(1, [], "指摘"),
    "review/integration-round-1-evidence.md": evidence,
  };
  assert.equal(scopeState(integration, "integration").evidence, true);
});
