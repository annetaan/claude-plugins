import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hoursOf,
  minutesUntilOpen,
} from "../plugins/annetaan/skills/explain-decisions/scripts/pure/hours.ts";

test("hoursOf takes two different whole hours", () => {
  assert.deepEqual(hoursOf("22-7"), { from: 22, to: 7 });
  assert.deepEqual(hoursOf("0-23"), { from: 0, to: 23 });
  for (const text of ["", "22", "7-7", "24-7", "22-24", "22:30-7", "a-b", "-1-7"]) {
    assert.equal(hoursOf(text), null, text);
  }
});

test("minutesUntilOpen counts over midnight and within a day", () => {
  const night = { from: 22, to: 7 };
  assert.equal(minutesUntilOpen(night, 22 * 60), 0);
  assert.equal(minutesUntilOpen(night, 0), 0);
  assert.equal(minutesUntilOpen(night, 7 * 60 - 1), 0);
  assert.equal(minutesUntilOpen(night, 7 * 60), 15 * 60);
  assert.equal(minutesUntilOpen(night, 22 * 60 - 1), 1);
  const day = { from: 9, to: 17 };
  assert.equal(minutesUntilOpen(day, 12 * 60), 0);
  assert.equal(minutesUntilOpen(day, 17 * 60), 16 * 60);
  assert.equal(minutesUntilOpen(day, 8 * 60), 60);
});
