import { test } from "node:test";
import assert from "node:assert/strict";
import { dirty, flow, printed, probe, runAsync, setup, wt } from "./flow-fixtures.ts";

test("two runs of one seat started together give one ran and one busy, eight times", async () => {
  setup();
  dirty();
  const slow = probe("a", "slow", "sleep 1");
  printed(flow("run", wt, "a", slow));
  for (let trial = 1; trial <= 8; trial += 1) {
    const both = await Promise.all([
      runAsync("run", wt, "a", slow),
      runAsync("run", wt, "a", slow),
    ]);
    const statuses = both.map((one) => {
      assert.equal(one.code, 0, `trial ${trial}: ${one.stdout}${one.stderr}`);
      assert.equal(one.stderr, "", `trial ${trial}`);
      const d = JSON.parse(one.stdout);
      return `${d.status}:${d.reason ?? ""}`;
    });
    assert.ok(
      ["ran: stop:busy", "stop:busy ran:"].includes(statuses.join(" ")),
      `trial ${trial}: two runs of one seat at once gave: ${statuses.join(" ")}`,
    );
  }
});
