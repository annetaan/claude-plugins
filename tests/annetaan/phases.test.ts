import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closeOpenPhases,
  closePhase,
  isoSeconds,
  openPhase,
  parsePhaseLine,
  phaseBucket,
  phaseDurationSeconds,
  phaseLine,
  summarizePhases,
  transitionPhase,
  type ClosedPhase,
  type PhaseEntry,
  type PhaseEvent,
} from "../../plugins/annetaan/scripts/pure/phases.ts";
import { PROMPT_KINDS, type PromptCall } from "../../plugins/annetaan/scripts/pure/prompt-kinds.ts";
import { MIN_SAMPLE_RUNS } from "../../plugins/annetaan/scripts/pure/samples.ts";

const at = (minute: number): string => `2026-12-03T01:${String(minute).padStart(2, "0")}:00Z`;

const prompt = (call: PromptCall, round = 1): PhaseEvent => ({
  kind: "prompt",
  step:
    "scope" in call
      ? PROMPT_KINDS[call.kind].phase(call.scope, round)
      : PROMPT_KINDS[call.kind].phase,
});

const walk = (events: readonly PhaseEvent[], from: readonly PhaseEntry[] = []) =>
  events.reduce<readonly PhaseEntry[]>(
    (phases, event, i) => transitionPhase(phases, event, at(i + 1)),
    from,
  );

const shape = (phases: readonly PhaseEntry[]) =>
  phases.map((entry) => `${entry.phase} ${entry.start}..${entry.end ?? ""}`);

test("isoSeconds drops the milliseconds and keeps UTC", () => {
  assert.equal(isoSeconds(new Date(Date.UTC(2026, 11, 3, 1, 2, 3, 456))), "2026-12-03T01:02:03Z");
});

test("openPhase, closePhase and closeOpenPhases leave the given array alone and return it when nothing changes", () => {
  const given: readonly PhaseEntry[] = Object.freeze([
    Object.freeze({ phase: "design", start: at(0), end: null }),
  ]);
  assert.equal(openPhase(given, "design", at(1)), given);
  assert.equal(closePhase(given, "task-1", at(1)), given);
  const closed = closeOpenPhases(given, at(2));
  assert.deepEqual(closed, [{ phase: "design", start: at(0), end: at(2) }]);
  assert.equal(closeOpenPhases(closed, at(3)), closed);
  assert.deepEqual(openPhase(closed, "design", at(4)), [
    ...closed,
    { phase: "design", start: at(4), end: null },
  ]);
  assert.deepEqual(given, [{ phase: "design", start: at(0), end: null }]);
});

test("a run from an issue walks design, the work, its rounds, a respond and the finish", () => {
  const phases = walk(
    [
      { kind: "design-session" },
      prompt({ kind: "work", scope: "task-1" }),
      prompt({ kind: "seat", scope: "task-1", seat: "a" }, 1),
      prompt({ kind: "seat", scope: "task-1", seat: "a" }, 1),
      { kind: "round", scope: "task-1", round: 1 },
      prompt({ kind: "respond", scope: "task-1" }, 2),
      prompt({ kind: "again", scope: "task-1" }, 2),
      { kind: "round", scope: "task-1", round: 2 },
      prompt({ kind: "commit", scope: "task-1" }),
      prompt({ kind: "report" }),
      { kind: "record" },
      { kind: "record" },
    ],
    transitionPhase([], { kind: "begin", entry: "issue" }, at(0)),
  );
  assert.deepEqual(shape(phases), [
    `design ${at(0)}..${at(1)}`,
    `task-1 ${at(2)}..${at(3)}`,
    `task-1-round-1 ${at(3)}..${at(5)}`,
    `task-1-respond-1 ${at(6)}..${at(7)}`,
    `task-1-round-2 ${at(7)}..${at(8)}`,
    `finish ${at(10)}..${at(11)}`,
  ]);
});

test("a plan of two tasks walks task-1 and its round, then task-2 and task-2-round-1, and the detail prompt opens and closes nothing", () => {
  const phases = walk([
    prompt({ kind: "work", scope: "task-1" }),
    prompt({ kind: "seat", scope: "task-1", seat: "a" }, 1),
    { kind: "round", scope: "task-1", round: 1 },
    prompt({ kind: "commit", scope: "task-1" }),
    prompt({ kind: "detail", scope: "task-2" }),
    prompt({ kind: "work", scope: "task-2" }),
    prompt({ kind: "seat", scope: "task-2", seat: "a" }, 1),
    prompt({ kind: "detail", scope: "task-3" }),
    { kind: "round", scope: "task-2", round: 1 },
  ]);
  assert.deepEqual(shape(phases), [
    `task-1 ${at(1)}..${at(2)}`,
    `task-1-round-1 ${at(2)}..${at(3)}`,
    `task-2 ${at(6)}..${at(7)}`,
    `task-2-round-1 ${at(7)}..${at(9)}`,
  ]);
  assert.deepEqual(
    summarizePhases([phases.filter((entry): entry is ClosedPhase => entry.end !== null)]).map(
      (one) => [one.phase, one.entries],
    ),
    [
      ["implement", 2],
      ["review", 2],
    ],
  );
});

test("a run from an issue with a design review opens design-review on its prompt and closes it on the work prompt", () => {
  const phases = walk(
    [
      prompt({ kind: "design" }),
      { kind: "design-session" },
      prompt({ kind: "design-review" }),
      prompt({ kind: "design-review" }),
      prompt({ kind: "work", scope: "task-1" }),
    ],
    transitionPhase([], { kind: "begin", entry: "issue" }, at(0)),
  );
  assert.deepEqual(shape(phases), [
    `design ${at(0)}..${at(2)}`,
    `design-review ${at(3)}..${at(5)}`,
    `task-1 ${at(5)}..`,
  ]);
});

test("prompt design-review closes any phase still open before it opens", () => {
  const given: readonly PhaseEntry[] = [{ phase: "design", start: at(0), end: null }];
  assert.deepEqual(shape(transitionPhase(given, prompt({ kind: "design-review" }), at(1))), [
    `design ${at(0)}..${at(1)}`,
    `design-review ${at(1)}..`,
  ]);
});

test("a run from an issue opens design only on its design prompt", () => {
  for (const entry of ["pr"] as const) {
    assert.deepEqual(transitionPhase([], { kind: "begin", entry }, at(0)), [], entry);
  }
  const phases = walk([
    prompt({ kind: "design" }),
    prompt({ kind: "design" }),
    { kind: "design-session" },
    prompt({ kind: "work", scope: "task-1" }),
    prompt({ kind: "seat", scope: "task-1", seat: "a" }, 1),
    { kind: "round", scope: "task-1", round: 1 },
    prompt({ kind: "commit", scope: "task-1" }),
    prompt({ kind: "decisions" }),
  ]);
  assert.deepEqual(shape(phases), [
    `design ${at(1)}..${at(3)}`,
    `task-1 ${at(4)}..${at(5)}`,
    `task-1-round-1 ${at(5)}..${at(6)}`,
  ]);
});

test("a merge walks its work, its rounds and a respond", () => {
  const phases = walk([
    prompt({ kind: "work", scope: "merge" }),
    prompt({ kind: "seat", scope: "merge", seat: "a" }, 1),
    { kind: "round", scope: "merge", round: 1 },
    prompt({ kind: "respond", scope: "merge" }, 2),
    prompt({ kind: "again", scope: "merge" }, 2),
    { kind: "round", scope: "merge", round: 2 },
  ]);
  assert.deepEqual(shape(phases), [
    `merge ${at(1)}..${at(2)}`,
    `merge-round-1 ${at(2)}..${at(3)}`,
    `merge-respond-1 ${at(4)}..${at(5)}`,
    `merge-round-2 ${at(5)}..${at(6)}`,
  ]);
});

test("record closes the finish alone and leaves an abandoned phase open", () => {
  const phases = walk([prompt({ kind: "work", scope: "task-1" }), { kind: "record" }]);
  assert.deepEqual(shape(phases), [`task-1 ${at(1)}..`]);
});

test("phaseLine and parsePhaseLine read each other back, and parsePhaseLine refuses anything else", () => {
  const entry: ClosedPhase = { phase: "task-1-round-2", start: at(1), end: at(3) };
  const line = phaseLine(entry);
  assert.equal(line, `Phase: task-1-round-2 ${at(1)}..${at(3)}`);
  assert.deepEqual(parsePhaseLine(line), entry);
  assert.deepEqual(parsePhaseLine(`Phase: design ${at(1)}..${at(1)}`), {
    phase: "design",
    start: at(1),
    end: at(1),
  });
  for (const bad of [
    `Phase: task-1 ${at(3)}..${at(1)}`,
    `Phase: Work ${at(1)}..${at(3)}`,
    `Phase: task-1 ${at(1)}..`,
    `Phase: task-1 ${at(1)}..${at(3)} `,
    ` Phase: task-1 ${at(1)}..${at(3)}`,
    `Phase: task-1 2026-13-40T99:00:00Z..${at(3)}`,
    `Phase: task-1 2026-12-03T01:00:00.000Z..${at(3)}`,
    "The phase of this change",
  ]) {
    assert.equal(parsePhaseLine(bad), null, bad);
  }
});

test("phaseBucket sorts each phase name into its bucket, and an unknown name into none", () => {
  const cases: readonly (readonly [string, string | null])[] = [
    ["design", "design"],
    ["design-review", "design"],
    ["task-1", "implement"],
    ["task-1-respond-3", "implement"],
    ["task-1-round-1", "review"],
    ["merge", "merge"],
    ["merge-round-1", "merge"],
    ["merge-respond-1", "merge"],
    ["finish", "finish"],
    ["task-2", "implement"],
    ["task-2-respond-1", "implement"],
    ["task-2-round-1", "review"],
    ["task-12-round-3", "review"],
    ["work", null],
    ["work-respond-1", null],
    ["work-round-1", null],
    ["task-0", null],
    ["task-0-round-1", null],
    ["integration", null],
    ["integration-round-2", null],
    ["task-1-round", null],
    ["task-1-round-0", null],
    ["designs", null],
    ["design-reviews", null],
    ["design-review-1", null],
    ["other", null],
  ];
  for (const [phase, bucket] of cases) {
    assert.equal(phaseBucket(phase), bucket, phase);
  }
});

test("phaseDurationSeconds counts whole seconds", () => {
  assert.equal(phaseDurationSeconds({ phase: "design", start: at(1), end: at(3) }), 120);
  assert.equal(
    phaseDurationSeconds({
      phase: "design",
      start: "2026-12-03T01:00:00Z",
      end: "2026-12-03T01:00:07Z",
    }),
    7,
  );
});

test("summarizePhases sums each run per bucket and gives the median, the mean and the counts", () => {
  const runs: readonly (readonly ClosedPhase[])[] = [
    [
      { phase: "design", start: at(0), end: at(10) },
      { phase: "task-1", start: at(10), end: at(20) },
      { phase: "task-1-respond-1", start: at(30), end: at(35) },
      { phase: "task-1-round-1", start: at(20), end: at(30) },
      { phase: "unknown", start: at(0), end: at(59) },
    ],
    [{ phase: "design", start: at(0), end: at(20) }],
    [{ phase: "design", start: at(0), end: at(40) }],
  ];
  const summary = summarizePhases(runs);
  assert.deepEqual(
    summary.map((one) => [
      one.phase,
      one.runs,
      one.entries,
      one.totalSeconds,
      one.medianSeconds,
      one.meanSeconds,
    ]),
    [
      ["design", 3, 3, 4200, 1200, 1400],
      ["implement", 1, 2, 900, 900, 900],
      ["review", 1, 1, 600, 600, 600],
    ],
  );
  assert.equal(
    summary[0]?.sampleNote,
    "only 3 runs; ten runs is not enough to compare two designs",
  );
  assert.equal(summary[1]?.sampleNote, "only 1 run; ten runs is not enough to compare two designs");
  assert.deepEqual(summarizePhases([]), []);
});

test("summarizePhases notes the sample at ten runs and drops the note at eleven", () => {
  const run = (minutes: number): readonly ClosedPhase[] => [
    { phase: "finish", start: at(0), end: at(minutes) },
  ];
  const ten = Array.from({ length: MIN_SAMPLE_RUNS }, (_, i) => run(i + 1));
  const [atTen] = summarizePhases(ten);
  assert.deepEqual(
    [atTen?.runs, atTen?.medianSeconds, atTen?.meanSeconds, atTen?.sampleNote],
    [10, 330, 330, "only 10 runs; ten runs is not enough to compare two designs"],
  );
  const [atEleven] = summarizePhases([...ten, run(11)]);
  assert.deepEqual(
    [atEleven?.runs, atEleven?.medianSeconds, atEleven?.meanSeconds, atEleven?.sampleNote],
    [11, 360, 360, null],
  );
});
