import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import {
  captured,
  dirty,
  env,
  git,
  gitResult,
  isDir,
  lines,
  main,
  mergeInProgress,
  printed,
  probe,
  read,
  report,
  runAsync,
  setup,
  startFlow,
  startFlowJson,
  tmp,
  write,
  wt,
} from "./flow-fixtures.ts";
import { closeSeats } from "../plugins/annetaan/scripts/flow.ts";
import { within } from "./within.ts";

const a = join(main, ".claude/worktrees/review-run-test-a");
const b = join(main, ".claude/worktrees/review-run-test-b");

const notZero = (...args: readonly string[]): void => {
  assert.notEqual(startFlow(...args).status, 0, `flow.sh ${args.join(" ")} exited 0`);
};

test("run puts the seat at a snapshot holding the changed and the untracked files and no ignored one, and leaves the run's status and index as they were", () => {
  setup();
  dirty();
  const statusBefore = git(wt, "status", "--porcelain");
  const indexBefore = git(wt, "diff", "--cached");
  const p = probe("a", "list", "cat a c b; ls node_modules 2>&1 || true; git rev-parse HEAD");
  const out = startFlowJson("run", wt, "a", p);
  assert.equal(out.status, "ran");
  assert.equal(out.seat, "a");
  assert.equal(out.exit, 0);
  const snap: string = out.snapshot;
  assert.equal(git(wt, "rev-parse", `${snap}^`), git(wt, "rev-parse", "HEAD"));
  assert.equal(captured(git(a, "rev-parse", "HEAD")), snap);
  assert.equal(gitResult(a, "symbolic-ref", "-q", "HEAD").stdout, "");
  assert.equal(captured(read(join(a, "a"))), "two");
  assert.equal(captured(read(join(a, "c"))), "staged");
  assert.equal(captured(read(join(a, "b"))), "new");
  assert.ok(!existsSync(join(a, "node_modules")), "seat a holds an ignored file");
  assert.deepEqual(lines(out.output).slice(0, 3), ["two", "staged", "new"]);
  assert.equal(git(wt, "status", "--porcelain"), statusBefore);
  assert.equal(git(wt, "diff", "--cached"), indexBefore);
  assert.ok(!existsSync(b), "run created seat b");
});

test("run copies the probe's tree over the snapshot, runs run.sh at the seat's root, and prints its exit and its last 40 lines", () => {
  setup();
  dirty();
  const p = probe(
    "b",
    "tree",
    "pwd; cat t/new.test; for i in $(seq 1 50); do echo line$i; done; exit 3",
  );
  write(join(p, "tree/t/new.test"), "fixture\n");
  const out = startFlowJson("run", wt, "b", p);
  assert.equal(out.exit, 3);
  assert.equal(out.lines, 52);
  assert.equal(lines(out.output).length, 40);
  assert.equal(lines(out.output).at(-1), "line50");
  assert.equal(captured(read(join(b, "t/new.test"))), "fixture");
  assert.ok(!existsSync(join(wt, "t")), "the probe's tree reached the run");
  const where = startFlowJson("run", wt, "b", probe("b", "where", "pwd"));
  assert.equal(captured(where.output), b);
});

test("a second run removes what the first left untracked, restores a tracked edit, and keeps ignored files", () => {
  setup();
  dirty();
  printed(
    startFlow(
      "run",
      wt,
      "a",
      probe(
        "a",
        "first",
        "echo repro > repro.sh; mkdir -p node_modules; echo dep > node_modules/y; echo edit > a; echo mine > d",
      ),
    ),
  );
  write(join(wt, "a"), "three\n");
  write(join(wt, "d"), "fromrun\n");
  const out = startFlowJson("run", wt, "a", probe("a", "second", "cat a d"));
  assert.deepEqual(lines(out.output), ["three", "fromrun"]);
  assert.ok(!existsSync(join(a, "repro.sh")), "second run kept an untracked file of the first");
  assert.equal(captured(read(join(a, "node_modules/y"))), "dep");
  assert.equal(captured(read(join(a, "a"))), "three");
  assert.equal(captured(read(join(a, "d"))), "fromrun");
});

test("a new seat worktree holds the listed ignored files", () => {
  setup();
  appendFileSync(join(main, ".git/info/exclude"), ".env.local\n.env.other\n.worktreeinclude\n");
  write(join(main, ".env.local"), "secret\n");
  write(join(main, ".env.other"), "other\n");
  write(join(main, ".worktreeinclude"), "/.env.local\n");
  const out = startFlowJson(
    "run",
    wt,
    "a",
    probe("a", "env", "cat .env.local; git status --porcelain"),
  );
  assert.equal(out.exit, 0);
  assert.equal(captured(out.output), "secret");
  assert.ok(!existsSync(join(a, ".env.other")), "seat a holds an unlisted file");
});

test("the same tree gives the same snapshot", () => {
  setup();
  dirty();
  const p = probe("a", "same", "true");
  const first = startFlowJson("run", wt, "a", p).snapshot;
  const second = startFlowJson("run", wt, "b", p).snapshot;
  assert.equal(first, second);
});

test("run after the working tree changed runs on the new tree", () => {
  setup();
  dirty();
  const p = probe("a", "tree", "cat a");
  const out = startFlowJson("run", wt, "a", p);
  assert.equal(captured(out.output), "two");
  write(join(wt, "a"), "four\n");
  const changed = startFlowJson("run", wt, "a", p);
  assert.equal(captured(changed.output), "four");
  assert.notEqual(changed.snapshot, out.snapshot);
});

test("run during a merge in progress leaves MERGE_HEAD in place", () => {
  setup();
  mergeInProgress();
  const out = startFlowJson(
    "run",
    wt,
    "a",
    probe("a", "merge", "git diff --name-only --diff-filter=U; head -1 a"),
  );
  assert.equal(out.status, "ran");
  assert.ok(existsSync(join(main, ".git/worktrees/run-test/MERGE_HEAD")), "run removed MERGE_HEAD");
  assert.notEqual(git(wt, "diff", "--name-only", "--diff-filter=U"), "");
});

test("run stops with outside, no-script, busy and unknown, a lock file nobody holds is no lock, and a run that ended frees its seat", async () => {
  setup();
  dirty();
  const p = probe("a", "ok", "true");
  assert.equal(startFlowJson("run", wt, "a", tmp).reason, "outside");
  mkdirSync(join(wt, "work-reports-x"), { recursive: true });
  assert.equal(startFlowJson("run", wt, "a", join(wt, "work-reports-x")).reason, "outside");
  mkdirSync(join(report, "seats/a/empty"), { recursive: true });
  assert.equal(startFlowJson("run", wt, "a", join(report, "seats/a/empty")).reason, "no-script");
  write(join(main, ".git/panel-run-test-a.lock"), "stale\n");
  assert.equal(startFlowJson("run", wt, "a", p).status, "ran");
  const marker = join(tmp, "held");
  const slow = runAsync("run", wt, "a", probe("a", "slow", `touch '${marker}'; sleep 3`));
  for (let poll = 0; poll < 20; poll += 1) {
    if (existsSync(marker)) {
      break;
    }
    await setTimeout(200);
  }
  assert.equal(startFlowJson("run", wt, "a", p).reason, "busy");
  assert.equal(startFlowJson("run", wt, "b", p).status, "ran");
  const held = await slow;
  assert.equal(held.code, 0, held.stderr);
  assert.equal(JSON.parse(held.stdout).status, "ran");
  assert.equal(startFlowJson("run", wt, "a", probe("a", "fails", "exit 7")).exit, 7);
  assert.equal(startFlowJson("run", wt, "a", p).status, "ran");
  assert.equal(startFlowJson("run", tmp, "a", p).reason, "unknown");
  notZero("run", wt, "c", p);
});

test("a seat whose .git is gone is refused, and run leaves the main clone alone", () => {
  setup();
  dirty();
  const p = probe("a", "ok", "true");
  printed(startFlow("run", wt, "a", p));
  rmSync(join(a, ".git"));
  write(join(main, "a"), "mainedit\n");
  const branchBefore = git(main, "rev-parse", "--abbrev-ref", "HEAD");
  notZero("run", wt, "a", p);
  assert.equal(git(main, "rev-parse", "--abbrev-ref", "HEAD"), branchBefore);
  assert.equal(captured(read(join(main, "a"))), "mainedit");
});

const closed = (): readonly string[] => within(main, env, () => closeSeats(wt));

const noSeatRegistered = (): void => {
  assert.ok(
    !git(main, "worktree", "list", "--porcelain").includes("review-"),
    "closeSeats left a registered seat",
  );
};

test("closeSeats removes seats a and b, and gives an empty list when there is none", () => {
  setup();
  assert.deepEqual(closed(), []);
  dirty();
  const p = probe("a", "ok", "echo repro > repro.sh");
  printed(startFlow("run", wt, "a", p));
  printed(startFlow("run", wt, "b", p));
  assert.deepEqual(closed(), [a, b]);
  assert.ok(!existsSync(a) && !existsSync(b), "closeSeats left a seat");
  noSeatRegistered();
  assert.ok(isDir(wt), "closeSeats removed the run's worktree");
});

test("closeSeats removes a lone seat a", () => {
  setup();
  dirty();
  printed(startFlow("run", wt, "a", probe("a", "ok", "true")));
  assert.deepEqual(closed(), [a]);
  assert.ok(!existsSync(a), "closeSeats left seat a");
  noSeatRegistered();
});

test("closeSeats still removes the seats after the run's worktree is gone", () => {
  setup();
  const p = probe("a", "ok", "true");
  printed(startFlow("run", wt, "a", p));
  printed(startFlow("run", wt, "b", p));
  git(main, "worktree", "remove", "--force", wt);
  assert.deepEqual(closed(), [a, b]);
  assert.ok(!existsSync(a) && !existsSync(b), "closeSeats left a seat of a worktree that is gone");
  noSeatRegistered();
});

test("a trailing slash in <WT> changes nothing, a relative <WT> and a wrong argument count are refused", () => {
  setup();
  dirty();
  const p = probe("a", "ok", "true");
  assert.equal(startFlowJson("run", `${wt}/`, "a", p).status, "ran");
  assert.ok(isDir(a) && !existsSync(join(wt, "review--a")), "a seat landed in the wrong place");
  notZero("run", "relative/wt", "a", p);
  notZero("open", wt);
  notZero("run", wt, "a");
});

test("a finding end to end: a probe that fails, the same line again, a change in the run's worktree, the same line passing", () => {
  setup();
  dirty();
  const p = probe("a", "finding", 'test "$(cat a)" = fixed || { echo "a is $(cat a)"; exit 1; }');
  const out = startFlowJson("run", wt, "a", p);
  assert.equal(out.exit, 1);
  assert.equal(captured(out.output), "a is two");
  const again = startFlowJson("run", wt, "a", p);
  assert.deepEqual([again.exit, again.output], [out.exit, out.output]);
  write(join(wt, "a"), "fixed\n");
  assert.equal(startFlowJson("run", wt, "a", p).exit, 0);
});

test("two runs of one seat started together give one ran and one busy", async () => {
  setup();
  dirty();
  const slow = probe("a", "slow", "sleep 1");
  printed(startFlow("run", wt, "a", slow));
  const both = await Promise.all([runAsync("run", wt, "a", slow), runAsync("run", wt, "a", slow)]);
  const statuses = both.map((one) => {
    assert.equal(one.code, 0, `${one.stdout}${one.stderr}`);
    assert.equal(one.stderr, "");
    const d = JSON.parse(one.stdout);
    return `${d.status}:${d.reason ?? ""}`;
  });
  assert.ok(
    ["ran: stop:busy", "stop:busy ran:"].includes(statuses.join(" ")),
    `two runs of one seat at once gave: ${statuses.join(" ")}`,
  );
});
