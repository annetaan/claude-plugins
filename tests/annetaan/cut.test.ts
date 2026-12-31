import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conflictingParts,
  readCutPlan,
  type CutPart,
} from "../../plugins/annetaan/scripts/pure/cut.ts";
import { FILE_SHAPE, type PostedTouch } from "../../plugins/annetaan/scripts/pure/file-list.ts";

const wide = (path: string): PostedTouch => ({ path, kind: "wide" });

const append = (path: string): PostedTouch => ({ path, kind: "append" });

const section = (path: string, name: string): PostedTouch => ({
  path,
  kind: "section",
  section: name,
});

const part = (
  id: string,
  files: readonly PostedTouch[],
  waitsOn: readonly string[] = [],
): CutPart => ({ id, title: `Part ${id}`, body: `/${id}.md`, waitsOn, files });

const conflicts = (...parts: readonly CutPart[]) => conflictingParts({ parts });

test("two parts conflict on the same section and on a wide change against any touch", () => {
  for (const [x, y] of [
    [section("a.ts", "readA"), section("a.ts", "readA")],
    [section("a.ts", "read  A"), section("a.ts", "read A")],
    [wide("a.ts"), wide("a.ts")],
    [wide("a.ts"), section("a.ts", "readA")],
    [append("a.ts"), wide("a.ts")],
  ] as const) {
    assert.deepEqual(
      conflicts(part("PI1", [x]), part("PI2", [y])),
      [{ parts: ["PI1", "PI2"], files: ["a.ts"] }],
      JSON.stringify([x, y]),
    );
  }
});

test("two parts do not conflict on different sections, two appends or different files", () => {
  for (const [x, y] of [
    [section("a.ts", "readA"), section("a.ts", "readB")],
    [append("a.ts"), append("a.ts")],
    [append("a.ts"), section("a.ts", "readA")],
    [wide("a.ts"), wide("b.ts")],
  ] as const) {
    assert.deepEqual(conflicts(part("PI1", [x]), part("PI2", [y])), [], JSON.stringify([x, y]));
  }
});

test("a pair that waits, directly or through a third part, is left out", () => {
  const files = [wide("a.ts")];
  assert.deepEqual(conflicts(part("PI1", files), part("PI2", files, ["PI1"])), []);
  assert.deepEqual(
    conflicts(
      part("PI1", files),
      part("PI2", [wide("b.ts")], ["PI1"]),
      part("PI3", files, ["PI2"]),
    ),
    [],
  );
});

test("each conflicting pair comes in the order of the numbers, its files once and sorted", () => {
  assert.deepEqual(
    conflicts(
      part("PI10", [wide("src/")]),
      part("PI2", [section("src/b.ts", "x"), section("src/b.ts", "y"), append("src/a.ts")]),
      part("PI1", [wide("src/b.ts"), wide("c.ts")]),
    ),
    [
      { parts: ["PI1", "PI2"], files: ["src/b.ts"] },
      { parts: ["PI1", "PI10"], files: ["src/", "src/b.ts"] },
      { parts: ["PI2", "PI10"], files: ["src/", "src/a.ts", "src/b.ts"] },
    ],
  );
});

const planText = (files: unknown): string =>
  JSON.stringify({ parts: [{ id: "PI1", title: "t", body: "/b.md", waitsOn: [], files }] });

test("the lines of files are read into the parts of files they name", () => {
  const lines = ["- `a.ts`: section readA", "- `b.ts`: append", "- `c.ts`: wide"];
  assert.deepEqual(readCutPlan(planText(lines)), {
    plan: {
      parts: [
        {
          id: "PI1",
          title: "t",
          body: "/b.md",
          waitsOn: [],
          files: [section("a.ts", "readA"), append("b.ts"), wide("c.ts")],
        },
      ],
    },
  });
});

const problemsIn = (files: unknown): readonly string[] => {
  const read = readCutPlan(planText(files));
  return "problems" in read ? read.problems : [];
};

test("no files, or files that is no list of strings, is a problem of the shape of the plan", () => {
  for (const files of [undefined, "- `a.ts`: wide", [{ path: "a.ts", kind: "wide" }]]) {
    const problems = problemsIn(files);
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? "", /not JSON of the shape .*"files":/u);
  }
});

test("an empty list and each line of another shape are problems that name the part", () => {
  assert.deepEqual(problemsIn([]), ["PI1 names no file"]);
  assert.deepEqual(problemsIn(["- `a.ts`: wide", "a.ts", "- `b.ts`: function x", ""]), [
    `PI1: "a.ts" is not of the shape ${FILE_SHAPE}`,
    `PI1: "- \`b.ts\`: function x" is not of the shape ${FILE_SHAPE}`,
    `PI1: "" is not of the shape ${FILE_SHAPE}`,
  ]);
});
