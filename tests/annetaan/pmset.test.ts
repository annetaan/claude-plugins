import { test } from "node:test";
import assert from "node:assert/strict";
import { acSleepOf, powerSourceOf } from "../../plugins/annetaan/scripts/pure/pmset.ts";

test("acSleepOf reads the sleep under AC Power and not the one on battery", () => {
  const battery = "Battery Power:\n displaysleep         10\n sleep                5\n";
  const ac =
    "AC Power:\n displaysleep         180\n sleep                0\n disksleep            10\n";
  assert.equal(acSleepOf(battery + ac), 0);
  assert.equal(acSleepOf(ac + battery), 0);
  assert.equal(acSleepOf(battery), null);
  assert.equal(acSleepOf("AC Power:\n displaysleep 180\nBattery Power:\n sleep 5\n"), null);
});

test("powerSourceOf reads the source the Mac draws from now", () => {
  const charge = " -InternalBattery-0 (id=1)\t100%; charged; 0:00 remaining present: true\n";
  assert.equal(powerSourceOf(`Now drawing from 'AC Power'\n${charge}`), "ac");
  assert.equal(powerSourceOf(`Now drawing from 'Battery Power'\n${charge}`), "battery");
});
