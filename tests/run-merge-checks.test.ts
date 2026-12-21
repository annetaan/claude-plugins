import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  DRIVER_WAIT,
  ON_MAIN,
  ON_PR,
  REQUIRED,
  calls,
  clone,
  closedComment,
  driveMerge,
  env,
  logged,
  merge,
  polls,
  script,
  settles,
  setup,
  type Merged,
} from "./run-merge-fixtures.ts";

test("merges once every check passes", () => {
  setup(ON_PR, "[]", "pass");
  assert.equal(merge().status, "merged");
  assert.ok(logged("pr checks 3 --json name,bucket,link"), calls().join("\n"));
  assert.ok(!calls().some((line) => line.includes("--watch")), calls().join("\n"));
  assert.ok(logged("pr merge 3 --squash"), calls().join("\n"));
  assert.ok(!calls().some((line) => line.includes("--required")), calls().join("\n"));
});

test("stops on a failing check the base branch does not require", () => {
  setup(ON_PR, "[]", "fail");
  const out = merge();
  assert.deepEqual([out.status, out.reason], ["stop", "checks-failed"]);
  assert.ok(out.message?.includes("test"), out.message);
  assert.ok(
    !calls().some((line) => line.startsWith("pr merge") || line.startsWith("pr ready")),
    calls().join("\n"),
  );
});

test("does not poll when the pull_request workflow names only other branches", () => {
  setup(ON_MAIN, "[]", "pass");
  assert.equal(merge().status, "merged");
  assert.equal(polls(), 0, calls().join("\n"));
  assert.equal(settles(), 1, calls().join("\n"));
});

test("merges with no workflow and no check, without polling", () => {
  setup("", "[]", "none");
  assert.equal(merge().status, "merged");
  assert.equal(polls(), 0, calls().join("\n"));
  assert.equal(settles(), 1, calls().join("\n"));
});

test("waits for the check a pull_request workflow registers", () => {
  setup(ON_PR, "[]", "later");
  assert.equal(merge().status, "merged");
  assert.equal(polls(), 2, calls().join("\n"));
  const order = calls().filter((line) =>
    [
      "pr checks 3 --json name",
      "pr checks 3 --json name,bucket,link",
      "pr merge 3 --squash",
    ].includes(line),
  );
  assert.deepEqual(order, [
    "pr checks 3 --json name",
    "pr checks 3 --json name",
    "pr checks 3 --json name,bucket,link",
    "pr merge 3 --squash",
  ]);
});

test("stops with checks-timeout when a check stays pending past --ceiling", () => {
  setup(ON_PR, "[]", "pending");
  const out = merge("--ceiling", "1");
  assert.deepEqual([out.status, out.reason], ["stop", "checks-timeout"]);
  assert.ok(out.message?.includes("test https://example.com/test"), out.message);
  assert.ok(
    !calls().some(
      (line) =>
        line.startsWith("pr ready") ||
        line.startsWith("pr merge") ||
        line.startsWith("issue close"),
    ),
    calls().join("\n"),
  );
});

test("the driver's background wait caps the ceiling", () => {
  setup(ON_PR, "[]", "pending");
  const began = performance.now();
  const result = spawnSync("bash", [script, "merge", "1", "2", "3", "--comment", closedComment], {
    cwd: clone,
    env: { ...env, [DRIVER_WAIT]: String(5 * 60 * 1000 + 1000) },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const out: Merged = JSON.parse(result.stdout);
  assert.deepEqual([out.status, out.reason], ["stop", "checks-timeout"]);
  assert.ok(performance.now() - began < 30_000, `took ${performance.now() - began} ms`);
  assert.ok(!calls().some((line) => line.startsWith("pr merge")), calls().join("\n"));
});

test("merges once a pending check passes", () => {
  setup(ON_PR, "[]", "slow");
  assert.equal(merge("--ceiling", "30").status, "merged");
  assert.equal(settles(), 2, calls().join("\n"));
});

test("a cancelled check stops with checks-failed", () => {
  setup(ON_PR, "[]", "cancel");
  const out = merge();
  assert.deepEqual([out.status, out.reason], ["stop", "checks-failed"]);
  assert.ok(out.message?.includes("test https://example.com/test"), out.message);
  assert.ok(!calls().some((line) => line.startsWith("pr merge")), calls().join("\n"));
});

test("goes on when a pull_request workflow registers nothing within --wait", () => {
  setup(ON_PR, "[]", "none");
  assert.equal(merge("--wait", "1").status, "merged");
});

test("stops with no-checks when the base branch requires a check and none registers", () => {
  setup("", REQUIRED, "none");
  const out = merge("--wait", "1");
  assert.deepEqual([out.status, out.reason], ["stop", "no-checks"]);
  assert.ok(!calls().some((line) => line.startsWith("pr merge")), calls().join("\n"));
});

test("a branch filter that lets pj/** through leads to a poll", () => {
  setup(
    "on:\n  pull_request:\n    branches: [main, 'pj/**']  # the project branches too",
    "[]",
    "pass",
  );
  assert.equal(merge().status, "merged");
  assert.equal(polls(), 1, calls().join("\n"));
});

test("merge: a drive's run on a sub-issue whose parent moved stops not-driven before gh pr merge", () => {
  setup(ON_PR, "[]", "slow");
  const out = driveMerge("rival", ["project", "driving"]);
  assert.deepEqual([out.status, out.reason], ["stop", "not-driven"]);
  assert.equal(out.message, "#1 is no longer held by the drive that started this run");
  assert.equal(calls().at(-1), "api repos/o/r/issues/1");
  assert.ok(
    !calls().some(
      (line) =>
        line.startsWith("pr ready") ||
        line.startsWith("pr merge") ||
        line.startsWith("issue close"),
    ),
    calls().join("\n"),
  );
});

test("merge: doing on a project issue the drive held stops not-driven before gh pr merge", () => {
  setup(ON_PR, "[]", "pass");
  const out = driveMerge("me", ["project", "driving", "doing"]);
  assert.deepEqual([out.status, out.reason], ["stop", "not-driven"]);
  assert.ok(!calls().some((line) => line.startsWith("pr merge")), calls().join("\n"));
});
