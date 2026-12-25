import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../plugins/annetaan/scripts/command.ts";

const BOM = String.fromCharCode(0xfeff);
const REPLACEMENT = String.fromCharCode(0xfffd);

test("run keeps a leading byte order mark", () => {
  const result = run([
    "bash",
    "-c",
    "printf '\\357\\273\\277out\\377'; printf '\\357\\273\\277err' >&2",
  ]);
  assert.equal(result.code, 0);
  assert.equal(result.stdout, `${BOM}out${REPLACEMENT}`);
  assert.equal(result.stderr, `${BOM}err`);
});

test("run cuts off a call over timeoutMs and returns 143", () => {
  assert.equal(run(["sleep", "30"], { timeoutMs: 100 }).code, 143);
  assert.equal(run(["true"], { timeoutMs: 10_000 }).code, 0);
});

test("run returns 143 for a call cut off that ends itself with 0", () => {
  const result = run(
    ["node", "-e", "process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000)"],
    { timeoutMs: 2_000 },
  );
  assert.equal(result.code, 143);
});
