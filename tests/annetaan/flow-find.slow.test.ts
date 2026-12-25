import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { flowJson, refused, setup, write, wt } from "./flow-fixtures.ts";

test("find matches a phrase across spaces and line breaks in the md files of the worktree", () => {
  setup();
  write(join(wt, "docs/a.md"), "# A\n\nOnly `issue.sh take`\n  gives the doing\nlabel.\n");
  write(join(wt, "b.md"), "only issue.sh take gives the doing label\n");
  write(join(wt, "c.ts"), "// only `issue.sh take` gives the doing label\n");
  write(join(wt, "work-reports/x/d.md"), "only `issue.sh take` gives the doing label\n");
  const d = flowJson("find", wt, "`issue.sh take` gives the doing label", "no such phrase");
  assert.deepEqual(d, {
    status: "ok",
    hits: [
      {
        phrase: "`issue.sh take` gives the doing label",
        path: "docs/a.md",
        line: 3,
        text: "Only `issue.sh take` gives the doing label.",
      },
    ],
  });
});

test("find takes a phrase that starts with -- as it is", () => {
  setup();
  write(join(wt, "docs/a.md"), "Pass --decisions issue\nor --help.\n");
  assert.deepEqual(
    flowJson("find", wt, "--decisions", "--help").hits.map(
      (hit: { readonly phrase: string; readonly line: number }) => [hit.phrase, hit.line],
    ),
    [
      ["--decisions", 1],
      ["--help", 2],
    ],
  );
});

test("find reads md files only", () => {
  setup();
  assert.deepEqual(flowJson("find", wt, "one").hits, []);
});

test("find takes at least one phrase and an absolute worktree", () => {
  refused("find", wt);
  refused("find", "rel", "x");
});
