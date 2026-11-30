import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  ON_PR,
  calls,
  clone,
  closedComment,
  env,
  merge,
  script,
  setup,
  unmarked,
  type Merged,
} from "./run-merge-fixtures.ts";

test("merge takes --wait and --ceiling in either order, each once", () => {
  for (const flags of [
    ["--ceiling", "1", "--wait", "1"],
    ["--wait", "1", "--ceiling", "1"],
  ]) {
    setup(ON_PR, "[]", "pass");
    assert.equal(merge(...flags).status, "merged", flags.join(" "));
  }
  for (const flags of [
    ["--wait", "1", "--wait", "1"],
    ["--ceiling", "x"],
    ["--ceiling"],
    ["--other", "1"],
  ]) {
    setup(ON_PR, "[]", "pass");
    const result = spawnSync(
      "bash",
      [script, "merge", "1", "2", "3", "--comment", closedComment, ...flags],
      { cwd: clone, env, encoding: "utf8" },
    );
    assert.equal(result.status, 1, `${flags.join(" ")}: ${result.stdout}`);
    assert.deepEqual(calls(), [], flags.join(" "));
  }
});

test("merge refuses an unmarked comment before it reads or merges anything", () => {
  setup(ON_PR, "[]", "pass");
  const result = spawnSync("bash", [script, "merge", "1", "2", "3", "--comment", unmarked], {
    cwd: clone,
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const out: Merged = JSON.parse(result.stdout);
  assert.deepEqual([out.status, out.reason], ["stop", "no-marker"]);
  assert.deepEqual(calls(), []);
});

test("merge closes the issue through issue.sh close", () => {
  setup(ON_PR, "[]", "pass");
  assert.equal(merge().issue, "closed");
  const writes = calls().filter(
    (line) => line.startsWith("issue ") && !line.startsWith("issue view"),
  );
  assert.deepEqual(writes, [
    "issue close 2 --reason completed --comment **[pj4-running]** closed ",
  ]);
});
