import { test } from "node:test";
import assert from "node:assert/strict";
import type { RunResult } from "../plugins/annetaan/scripts/command.ts";
import { loopStep } from "../plugins/annetaan/skills/ex-drive/scripts/pure/loop.ts";

const printing = (answer: unknown): RunResult => ({
  code: 0,
  stdout: `${JSON.stringify(answer)}\n`,
  stderr: "",
});

test("loopStep calls serve again after any status but stop, and says its report", () => {
  for (const status of [
    "message",
    "going",
    "waiting",
    "held",
    "stopping",
    "idle",
    "failing",
    "a status of a later version",
  ]) {
    assert.deepEqual(loopStep(printing({ status, report: "One.\nTwo." })), {
      next: "serve",
      say: "One.\nTwo.",
    });
    assert.deepEqual(loopStep(printing({ status, report: "" })), { next: "serve", say: "" });
  }
});

test("loopStep ends on the stops stopped and not-drive, and says their message", () => {
  for (const reason of ["stopped", "not-drive"]) {
    assert.deepEqual(loopStep(printing({ status: "stop", reason, message: "Over." })), {
      next: "end",
      say: "Over.",
    });
  }
});

test("loopStep waits after any other stop, and says its message", () => {
  for (const reason of [
    "failing",
    "herdr",
    "settings",
    "express-off",
    "gh-auth",
    "a reason of a later version",
  ]) {
    assert.deepEqual(loopStep(printing({ status: "stop", reason, message: "Mend it." })), {
      next: "wait",
      say: "Mend it.",
    });
  }
});

test("loopStep tries again when serve printed no JSON object, and says how it ended", () => {
  assert.deepEqual(loopStep({ code: 1, stdout: "", stderr: "drive: it broke\n" }), {
    next: "retry",
    say: "exit 1: drive: it broke",
  });
  for (const stdout of ["", "not json", "[]", "null", '"stop"']) {
    assert.equal(loopStep({ code: 0, stdout, stderr: "" }).next, "retry", stdout);
  }
});

test("loopStep replaces every control character but the line break with a space", () => {
  const title = "a\u001B]0;x\u0007b\tc\rd\u007Fe\u0085f\u009Bg\nh";
  const said = "a ]0;x b c d e f g\nh";
  assert.equal(loopStep(printing({ status: "idle", report: title })).say, said);
  assert.equal(loopStep(printing({ status: "stop", reason: "failing", message: title })).say, said);
  assert.equal(loopStep({ code: 1, stdout: "", stderr: title }).say, `exit 1: ${said}`);
});
