import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  bin,
  captured,
  env,
  fakePath,
  finding,
  flowJson,
  issueFlags,
  levelSh,
  lines,
  main,
  printed,
  read,
  refused,
  replyFile,
  roundFile,
  seatFile,
  setup,
  STANDALONE,
  swap,
  tmp,
  twoFindings,
  WALK,
  write,
  wt,
} from "./flow-fixtures.ts";

const recorded = () => flowJson("record", wt);

const reviewed = (R: string): void => {
  roundFile(
    join(R, "task-1-round-1.md"),
    "None.",
    twoFindings("R1.1", "R1.2"),
    "changes-requested",
  );
  roundFile(join(R, "task-1-round-2.md"), "- R1.1 resolved\n- R1.2 resolved", "None.", "approve");
  roundFile(join(R, "task-2-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  seatFile(join(R, "integration-round-1-a.md"), "none", WALK);
  roundFile(
    join(R, "integration-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  roundFile(join(R, "integration-round-2.md"), "- R1.1 resolved", "None.", "approve");
  roundFile(join(R, "merge-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  seatFile(join(R, "task-1-round-1-a.md"));
  replyFile(join(R, "task-1-round-1-reply.md"), "- R1.1 disagree: meant", "- R1.2 disagree: meant");
};

const LINE = "Level: standard (file) · tasks 2 · task rounds 3 · integration rounds 2 · findings 4";
const logWant = `Implements #3\nPart of #1\n\n## What changed\n\nthe body\n\n${LINE}\n`;
let recordW = "";
let logBefore = "";

test("record: writes the head from --issue and --parent and the Level: line with the counts", () => {
  setup();
  recordW = begun(...issueFlags("3", "1"), "--level", "standard", "--source", "file");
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
      lines(log).filter((line) => line.startsWith("Implements ")).length,
      lines(log).filter((line) => line.startsWith("Level: ")).length,
    ],
    [1, 1],
  );
});

test("record: a head copied from another pull request is replaced", () => {
  write(join(recordW, "log.md"), "Implements #99\n\nPart of #98\n\n## What changed\n\nthe body\n");
  assert.equal(recorded().status, "ok");
  assert.equal(read(join(recordW, "log.md")), logWant);
});

test("record: a run from an issue drops a Closes head at the top", () => {
  write(join(recordW, "log.md"), "Closes #9\n\nImplements #99\n\n## What changed\n\nthe body\n");
  assert.equal(recorded().status, "ok");
  assert.equal(read(join(recordW, "log.md")), logWant);
});

test("record: level.sh history reads the recorded log.md back", () => {
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh"), '#!/usr/bin/env bash\nprintf "%s\\n" "$FX_GH_JSON"\n', {
    mode: 0o755,
  });
  const ghJson = JSON.stringify([
    { number: 9, url: "u9", mergedAt: "2026-11-12T00:00:00Z", body: read(join(recordW, "log.md")) },
  ]);
  const d = JSON.parse(
    printed(
      spawnSync("bash", [levelSh, "history", wt], {
        cwd: main,
        env: { ...env, FX_GH_JSON: ghJson, PATH: fakePath },
        encoding: "utf8",
      }),
    ),
  );
  assert.deepEqual(
    [
      d.since,
      ...d.runs.map(
        (r: {
          pr: number;
          level: string;
          source: string;
          tasks: number;
          taskRounds: number;
          integrationRounds: number;
          findings: number;
        }) => [r.pr, r.level, r.source, r.tasks, r.taskRounds, r.integrationRounds, r.findings],
      ),
    ],
    [null, [9, "standard", "file", 2, 3, 2, 4]],
  );
});

test("record counts round files it cannot lint", () => {
  const R = join(recordW, "review");
  logBefore = read(join(recordW, "log.md"));
  swap(join(R, "task-2-round-1.md"), ["### R1.1 the", "### F1. the"]);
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

test("record: outside an issue run the top of log.md is left alone", () => {
  const sync = ["--entry", "sync", "--base", "pj/88", "--parent", "88", "--from", "main"];
  for (const flags of [STANDALONE, [...sync, "--tmp", tmp]]) {
    setup();
    const W = begun(...flags, "--level", "high", "--source", "default");
    write(
      join(W, "log.md"),
      "Implements #7\r\n\r\nbody\r\nLevel: high (file) · tasks 1 · task rounds 1 · integration rounds 0 · findings 0\r\n",
    );
    const line =
      "Level: high (default) · tasks 0 · task rounds 0 · integration rounds 0 · findings 0";
    assert.equal(recorded().line, line);
    assert.deepEqual(
      readFileSync(join(W, "log.md")),
      Buffer.from(`Implements #7\r\n\r\nbody\n\n${line}\n`),
    );
  }
});

const standaloneWant = `Closes #5\n\n## What changed\n\nthe body\n\n${LINE}\n`;

const standaloneTaken = (): string => {
  setup();
  const W = begun(...STANDALONE, "--issue", "5", "--level", "standard", "--source", "file");
  reviewed(join(W, "review"));
  return W;
};

test("record: a standalone run with an issue writes Closes #<n> as the head", () => {
  const W = standaloneTaken();
  write(join(W, "log.md"), "## What changed\n\nthe body\n");
  const d = recorded();
  assert.deepEqual([d.status, d.line], ["ok", LINE]);
  assert.equal(read(join(W, "log.md")), standaloneWant);
});

test("record: a standalone run with an issue run twice leaves one Closes head", () => {
  const W = standaloneTaken();
  write(join(W, "log.md"), "## What changed\n\nthe body\n");
  assert.equal(recorded().status, "ok");
  assert.equal(recorded().status, "ok");
  const log = read(join(W, "log.md"));
  assert.equal(log, standaloneWant);
  assert.equal(lines(log).filter((line) => line.startsWith("Closes ")).length, 1);
});

test("record: a standalone run with an issue replaces a head already there", () => {
  const W = standaloneTaken();
  write(join(W, "log.md"), "Implements #7\n\nCloses #9\n\n## What changed\n\nthe body\n");
  assert.equal(recorded().status, "ok");
  assert.equal(read(join(W, "log.md")), standaloneWant);
});

test("record: no run.json gives stop no-run, and a missing, relative or extra argument exits 1", () => {
  setup();
  const d = recorded();
  assert.deepEqual([d.status, d.reason], ["stop", "no-run"]);
  refused("record");
  refused("record", "relative/wt");
  refused("record", wt, "extra");
});
