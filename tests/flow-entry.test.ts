import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { flow, setup, startFlow, tmp, wt } from "./flow-fixtures.ts";

const outside = join(tmp, "nowhere");

const ENDINGS = [
  { ending: "ok", args: ["find", wt, "one"], status: 0, stdout: /"status":"ok"/u, stderr: /^$/u },
  { ending: "stop", args: ["status", wt], status: 0, stdout: /"status":"stop"/u, stderr: /^$/u },
  {
    ending: "usage error",
    args: ["begin", wt, "--nope"],
    status: 1,
    stdout: /^$/u,
    stderr: /^usage: flow\.sh [^]*\nflow: .+\n$/u,
  },
  {
    ending: "failure",
    args: ["find", outside, "one"],
    status: 1,
    stdout: /^$/u,
    stderr: /^flow: .+\n$/u,
  },
] as const;

for (const { ending, args, status, stdout, stderr } of ENDINGS) {
  test(`flow.sh and the flow the tests call end alike: ${ending}`, () => {
    setup();
    const script = startFlow(...args);
    assert.equal(script.status, status, script.stderr);
    assert.match(script.stdout, stdout);
    assert.match(script.stderr, stderr);
    assert.deepEqual(flow(...args), {
      status: script.status,
      stdout: script.stdout,
      stderr: script.stderr,
    });
  });
}

test("a call of flow leaves the working directory and the environment as they were", () => {
  setup();
  const cwd = process.cwd();
  const home = process.env["HOME"];
  flow("find", wt, "one");
  assert.equal(process.cwd(), cwd);
  assert.equal(process.env["HOME"], home);
});
