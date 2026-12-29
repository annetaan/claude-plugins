import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  bin,
  blockText,
  captured,
  designText,
  env,
  fakePath,
  finding,
  flowJson,
  git,
  gitResult,
  ISO_SECONDS,
  settingsSh,
  lines,
  main,
  NO_FORK,
  printed,
  read,
  refused,
  replyFile,
  roundFile,
  seatFile,
  setup,
  FROM_ISSUE,
  swap,
  tmp,
  twoFindings,
  write,
  wt,
} from "./flow-fixtures.ts";

const origin = join(tmp, "record-origin.git");

const recorded = () => {
  const run = flowJson("status", wt);
  if (run.status === "ok") {
    if (gitResult(main, "remote", "get-url", "origin").status !== 0) {
      rmSync(origin, { recursive: true, force: true });
      git(tmp, "init", "-q", "--bare", origin);
      git(main, "remote", "add", "origin", origin);
    }
    git(wt, "push", "-q", "-f", "origin", `${run.start}:refs/heads/${run.base}`);
  }
  return flowJson("record", wt);
};

const issueRun = (...level: readonly string[]): string => {
  const workdir = begun(...FROM_ISSUE, ...level);
  write(join(workdir, "design.md"), designText());
  return workdir;
};

const historyOf = (body: string) =>
  JSON.parse(
    printed(
      spawnSync("bash", [settingsSh, "history", wt], {
        cwd: main,
        env: {
          ...env,
          FX_GH_JSON: JSON.stringify([
            {
              number: 9,
              url: "u9",
              title: "the run",
              body,
              mergedAt: "2026-11-12T00:00:00Z",
              mergeCommit: null,
              headRefName: "feat/9",
              labels: [],
            },
          ]),
          PATH: fakePath,
        },
        encoding: "utf8",
      }),
    ),
  );

const reviewed = (R: string): void => {
  roundFile(
    join(R, "task-1-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  roundFile(join(R, "task-1-round-2.md"), "- R1.1 resolved\n- R1.2 resolved", "None.", "approve");
  roundFile(join(R, "task-2-round-1.md"), "None.", "None.", "approve");
  roundFile(join(R, "merge-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  seatFile(join(R, "task-1-round-1-a.md"));
  replyFile(join(R, "task-1-round-1-reply.md"), "- R1.1 disagree: meant", "- R1.2 disagree: meant");
};

const LINE = "Level: standard (file) · design none · tasks 2 · rounds 3 · findings 2";
const logWant = `Closes #5\n\n## What changed\n\nthe body\n\n${NO_FORK}\n\n${LINE}\n`;
let recordW = "";
let logBefore = "";

test("record: writes Closes #<n> from --issue as the head and the Level: line with the counts", () => {
  setup();
  recordW = issueRun("--level", "standard", "--source", "file");
  reviewed(join(recordW, "review"));
  write(join(recordW, "log.md"), "## What changed\n\nthe body\n\n\n");
  const d = recorded();
  assert.deepEqual([d.status, d.line], ["ok", LINE]);
  assert.equal(read(join(recordW, "log.md")), logWant);
});

test("record: run twice leaves one head and one Level: line", () => {
  assert.equal(recorded().status, "ok");
  const log = read(join(recordW, "log.md"));
  assert.equal(log, logWant);
  assert.deepEqual(
    [
      lines(log).filter((line) => line.startsWith("Closes ")).length,
      lines(log).filter((line) => line.startsWith("Level: ")).length,
    ],
    [1, 1],
  );
});

test("record: a head copied from another pull request is replaced", () => {
  write(join(recordW, "log.md"), "Closes #99\n\nCloses #98\n\n## What changed\n\nthe body\n");
  assert.equal(recorded().status, "ok");
  assert.equal(read(join(recordW, "log.md")), logWant);
});

test("record: settings.sh history reads the recorded log.md back", () => {
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "gh"),
    '#!/usr/bin/env bash\nif [ "$1" = "api" ]; then exit 0; fi\nprintf "%s\\n" "$FX_GH_JSON"\n',
    { mode: 0o755 },
  );
  const d = historyOf(read(join(recordW, "log.md")));
  assert.deepEqual(
    [
      d.since,
      ...d.runs.map(
        (r: {
          pr: number;
          level: string;
          source: string;
          tasks: number;
          rounds: number;
          findings: number;
        }) => [r.pr, r.level, r.source, r.tasks, r.rounds, r.findings],
      ),
    ],
    [null, [9, "standard", "file", 2, 3, 2]],
  );
});

test("record counts round files it cannot lint", () => {
  const R = join(recordW, "review");
  logBefore = read(join(recordW, "log.md"));
  swap(join(R, "task-1-round-1.md"), ["### R1.1 the", "### F1. the"]);
  swap(join(R, "merge-round-1.md"), ["changes-requested", "changes requested: R1.1"]);
  assert.ok(!existsSync(join(recordW, "drafts")), "the round files have drafts");
  const d = recorded();
  assert.deepEqual([d.status, d.line], ["ok", LINE]);
  assert.equal(read(join(recordW, "log.md")), logBefore);
});

test("record: no log.md gives stop no-log, no review/ gives stop no-review", () => {
  const R = join(recordW, "review");
  rmSync(R, { recursive: true });
  let d = recorded();
  assert.deepEqual([d.status, d.reason], ["stop", "no-review"]);
  assert.equal(read(join(recordW, "log.md")), logBefore);
  rmSync(join(recordW, "log.md"));
  mkdirSync(R);
  d = recorded();
  assert.deepEqual([d.status, d.reason], ["stop", "no-log"]);
  assert.ok(!existsSync(join(recordW, "log.md")), "record without log.md wrote one");
});

test("record: on a run from a pull request the top of log.md is left alone", () => {
  setup();
  const pr = [
    "--entry",
    "pr",
    "--base",
    "main",
    "--pr",
    "7",
    "--head",
    "feat/x",
    "--mode",
    "normal",
  ];
  const W = begun(...pr, "--level", "high", "--source", "default");
  write(
    join(W, "log.md"),
    "Closes #7\r\n\r\nbody\r\nLevel: high (file) · design claude · tasks 1 · rounds 1 · findings 0\r\n",
  );
  const line = "Level: high (default) · design none · tasks 0 · rounds 0 · findings 0";
  assert.equal(recorded().line, line);
  assert.deepEqual(
    readFileSync(join(W, "log.md")),
    Buffer.from(`Closes #7\r\n\r\nbody\n\n${line}\n`),
  );
});

test("record: the Level: line names the runner design-session recorded last", () => {
  for (const [calls, runner] of [
    [[["claude"]], "claude"],
    [[["agy", "conv-1"]], "agy"],
    [[["agy", "conv-1"], ["claude"]], "claude"],
  ] as const) {
    setup();
    const W = issueRun("--level", "standard", "--source", "file");
    reviewed(join(W, "review"));
    for (const args of calls) {
      assert.equal(flowJson("design-session", wt, ...args).status, "ok", args.join(" "));
    }
    write(join(W, "log.md"), "## What changed\n\nthe body\n");
    assert.equal(
      recorded().line,
      `Level: standard (file) · design ${runner} · tasks 2 · rounds 3 · findings 2`,
      calls.join(" then "),
    );
  }
});

test("record: no run.json gives stop no-run, and a missing, relative or extra argument exits 1", () => {
  setup();
  const d = recorded();
  assert.deepEqual([d.status, d.reason], ["stop", "no-run"]);
  refused("record");
  refused("record", "relative/wt");
  refused("record", wt, "extra");
});

const COMPARED = `## Approaches\n\n${blockText("Answered: One file")}`;

test("record: log.md holds ## Approaches of design.md once, before the first Phase: line, also after a second record", () => {
  for (const section of [COMPARED, NO_FORK]) {
    const W = lifecycle();
    write(join(W, "design.md"), designText(section));
    const d = recorded();
    const want = `Closes #5\n\n## What changed\n\nthe body\n\n${section}\n\n${d.phases.join("\n")}\n${d.line}\n`;
    assert.ok(d.phases.length > 0);
    assert.equal(read(join(W, "log.md")), want);
    assert.equal(recorded().status, "ok");
    assert.equal(read(join(W, "log.md")), want);
  }
});

test("record: a section the design no longer holds is replaced, wherever it stands in log.md", () => {
  const W = lifecycle();
  write(join(W, "log.md"), `${COMPARED}\n\n## What changed\n\nthe body\n`);
  assert.equal(recorded().status, "ok");
  const log = read(join(W, "log.md"));
  assert.ok(!log.includes("Where the queue lives"), log);
  assert.ok(
    log.startsWith(`Closes #5\n\n## What changed\n\nthe body\n\n${NO_FORK}\n\nPhase: `),
    log,
  );
});

test("record: a run from an issue with no design.md or no ## Approaches stops with no-approaches and writes nothing", () => {
  const W = lifecycle();
  const before = read(join(W, "log.md"));
  rmSync(join(W, "design.md"));
  for (const design of [null, "# Design\n"]) {
    if (design !== null) {
      write(join(W, "design.md"), design);
    }
    const d = recorded();
    assert.deepEqual([d.status, d.reason], ["stop", "no-approaches"]);
    assert.equal(read(join(W, "log.md")), before);
    assert.ok(!existsSync(join(W, "changes.diff")));
  }
});

type Phase = { readonly phase: string; readonly start: string; readonly end: string | null };

const phasesIn = (W: string): readonly Phase[] => JSON.parse(read(join(W, "run.json"))).phases;

const NONE_JUDGED =
  "Seats: a on opus\n\n## Keep\n\nNone.\n\n## Drop\n\nNone.\n\n## Earlier\n\nNone.\n\n## Not run\n\nNone.\n";

const lifecycle = (): string => {
  setup();
  const W = issueRun("--level", "high", "--source", "default");
  const steps: readonly (readonly [readonly string[], readonly (readonly [string, boolean])[]])[] =
    [
      [["design-session", wt, "claude"], [["design", true]]],
      [
        ["prompt", wt, "work", "task-1"],
        [
          ["design", true],
          ["task-1", false],
        ],
      ],
      [
        ["seats", wt, "task-1"],
        [
          ["design", true],
          ["task-1", true],
          ["task-1-round-1", false],
        ],
      ],
    ];
  write(join(wt, "a"), "changed\n");
  write(
    join(W, "review/task-1-evidence.md"),
    "# Evidence\n\n## Acceptance criteria\n\n- keeps: the tests pass\n  - ran: bash tests/run.sh\n  - saw: ok\n",
  );
  for (const [args, want] of steps) {
    assert.equal(flowJson(...args).status, "ok", args.join(" "));
    assert.deepEqual(
      phasesIn(W).map((entry) => [entry.phase, entry.end !== null]),
      want,
      args.join(" "),
    );
  }
  write(
    join(W, "drafts/task-1-round-1.md"),
    "# task-1, round 1, draft\n\n## Earlier findings\n\nNone.\n\n## New findings\n\nNone.\n\n## Dropped\n\n- a: none\n- b: none\n",
  );
  const judgement = join(W, "drafts/task-1-round-1-judgement.md");
  write(judgement, NONE_JUDGED);
  assert.equal(flowJson("round", wt, "task-1", judgement).verdict, "approve");
  assert.ok(
    phasesIn(W).every((entry) => entry.end !== null),
    JSON.stringify(phasesIn(W)),
  );
  assert.equal(flowJson("prompt", wt, "report").status, "ok");
  assert.deepEqual(
    phasesIn(W).map((entry) => [entry.phase, entry.end !== null]),
    [
      ["design", true],
      ["task-1", true],
      ["task-1-round-1", true],
      ["finish", false],
    ],
  );
  write(join(W, "log.md"), "## What changed\n\nthe body\n");
  return W;
};

test("record: writes changes.diff, git diff origin/<base>...HEAD, and prints its path as diff", () => {
  const W = lifecycle();
  git(wt, "commit", "-q", "-am", "the change");
  const d = recorded();
  assert.equal(d.diff, join(W, "changes.diff"));
  const want = git(wt, "diff", "origin/main...HEAD");
  assert.match(want, /^\+changed$/mu);
  assert.equal(read(d.diff), want);
  write(join(wt, "c"), "more\n");
  git(wt, "commit", "-q", "-am", "more");
  assert.equal(read(recorded().diff), git(wt, "diff", "origin/main...HEAD"));
  assert.match(read(d.diff), /^\+more$/mu);
});

test("record: phase times from begin to record land in run.json and as Phase: lines before Level:", () => {
  const W = lifecycle();
  const d = recorded();
  const phases = phasesIn(W);
  assert.deepEqual(
    phases.map((entry) => entry.phase),
    ["design", "task-1", "task-1-round-1", "finish"],
  );
  for (const entry of phases) {
    assert.match(entry.start, ISO_SECONDS);
    assert.match(entry.end ?? "", ISO_SECONDS);
    assert.ok((entry.end ?? "") >= entry.start, JSON.stringify(entry));
  }
  const want = phases.map((entry) => `Phase: ${entry.phase} ${entry.start}..${entry.end}`);
  assert.deepEqual(d.phases, want);
  const line = "Level: high (default) · design claude · tasks 1 · rounds 1 · findings 0";
  assert.equal(d.line, line);
  assert.equal(
    read(join(W, "log.md")),
    `Closes #5\n\n## What changed\n\nthe body\n\n${NO_FORK}\n\n${want.join("\n")}\n${line}\n`,
  );
});

test("record: run twice leaves one set of Phase: lines and keeps the finish end", () => {
  const W = lifecycle();
  recorded();
  const log = read(join(W, "log.md"));
  const runJson = read(join(W, "run.json"));
  const again = recorded();
  assert.equal(read(join(W, "log.md")), log);
  assert.equal(read(join(W, "run.json")), runJson);
  assert.equal(again.phases.length, 4);
  assert.equal(lines(log).filter((one) => one.startsWith("Phase: ")).length, 4);
});

test("record: an abandoned phase stays open and out of log.md", () => {
  setup();
  const W = issueRun("--level", "high", "--source", "default");
  assert.equal(flowJson("prompt", wt, "work", "task-1").status, "ok");
  write(
    join(W, "log.md"),
    "body\nPhase: task-1-round-9 2026-01-01T00:00:00Z..2026-01-01T00:01:00Z\n",
  );
  const d = recorded();
  assert.deepEqual(d.phases, [`Phase: design ${phasesIn(W)[0]?.start}..${phasesIn(W)[0]?.end}`]);
  assert.deepEqual(
    phasesIn(W).map((entry) => [entry.phase, entry.end !== null]),
    [
      ["design", true],
      ["task-1", false],
    ],
  );
  assert.ok(!read(join(W, "log.md")).includes("task-1-round-9"), read(join(W, "log.md")));
});

test("record: settings.sh history reads the Level: line and the Phase: lines back", () => {
  const W = lifecycle();
  recorded();
  const d = historyOf(read(join(W, "log.md")));
  assert.deepEqual(
    d.runs.map((r: { pr: number; level: string; rounds: number }) => [r.pr, r.level, r.rounds]),
    [[9, "high", 1]],
  );
  assert.equal(d.runs[0].designRunner, "claude");
  assert.deepEqual(
    d.designRunners.map((g: { designRunner: string; runs: number }) => [g.designRunner, g.runs]),
    [["claude", 1]],
  );
  assert.deepEqual(d.unread, []);
  const phases = phasesIn(W);
  assert.deepEqual(
    d.runs[0].phases,
    phases.map((entry) => ({ phase: entry.phase, start: entry.start, end: entry.end })),
  );
  assert.deepEqual(
    d.phases.map((p: { phase: string; runs: number; entries: number }) => [
      p.phase,
      p.runs,
      p.entries,
    ]),
    [
      ["design", 1, 1],
      ["implement", 1, 1],
      ["review", 1, 1],
      ["finish", 1, 1],
    ],
  );
});
