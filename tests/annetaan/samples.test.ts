import { test } from "node:test";
import assert from "node:assert/strict";
import {
  median,
  MIN_SAMPLE_RUNS,
  sampleNote,
} from "../../plugins/annetaan/scripts/pure/samples.ts";

test("sampleNote speaks at ten or fewer and is null above ten", () => {
  assert.equal(MIN_SAMPLE_RUNS, 10);
  assert.equal(sampleNote(1, "run"), "only 1 run; ten runs is not enough to compare two designs");
  assert.equal(
    sampleNote(10, "run"),
    "only 10 runs; ten runs is not enough to compare two designs",
  );
  assert.equal(
    sampleNote(0, "wait"),
    "only 0 waits; ten waits is not enough to compare two designs",
  );
  assert.equal(
    sampleNote(1, "wait"),
    "only 1 wait; ten waits is not enough to compare two designs",
  );
  assert.equal(sampleNote(11, "run"), null);
  assert.equal(sampleNote(11, "wait"), null);
});

test("median takes the middle value, or the rounded mean of the two middle values", () => {
  assert.equal(median([300, 100, 200]), 200);
  assert.equal(median([100, 400, 200, 301]), 251);
  assert.equal(median([]), 0);
});
