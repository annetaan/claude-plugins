import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conflictingFiles,
  conflictsOf,
  derive,
  type Edge,
  type GraphIssue,
  mergeJudgement,
  type Plan,
  reachOf,
} from "../../plugins/drive-issues/scripts/pure/deps-graph.ts";
import type {
  DepsRecord,
  FileTouch,
  Need,
} from "../../plugins/drive-issues/scripts/pure/deps-record.ts";

type Spec = {
  readonly files?: readonly FileTouch[];
  readonly needs?: readonly number[];
  readonly owned?: readonly number[];
  readonly keptOff?: readonly number[];
  readonly hold?: boolean;
  readonly inSet?: boolean;
  readonly record?: boolean;
  readonly designed?: readonly FileTouch[];
};

const wide = (...paths: readonly string[]): readonly FileTouch[] =>
  paths.map((path) => ({ path, kind: "wide" }));

const append = (path: string): FileTouch => ({ path, kind: "append" });

const section = (path: string, name: string): FileTouch => ({
  path,
  kind: "section",
  section: name,
});

const recordOf = (spec: Spec): DepsRecord => ({
  fingerprint: "f".repeat(64),
  files: spec.files ?? [],
  needs: (spec.needs ?? []).map((number) => ({ number, why: `needs #${number}` })),
  owned: spec.owned ?? [],
  keptOff: spec.keptOff ?? [],
});

const issue = (number: number, spec: Spec = {}): GraphIssue => ({
  number,
  inSet: spec.inSet ?? !(spec.hold ?? false),
  orderable: !(spec.hold ?? false),
  hold: spec.hold ?? false,
  record: spec.record === false || spec.hold === true ? null : recordOf(spec),
  designed: spec.designed ?? null,
});

const edge = (blocked: number, by: number): Edge => ({ blocked, by });

const ok = (plan: Plan): Extract<Plan, { readonly status: "ok" }> => {
  assert.equal(plan.status, "ok", JSON.stringify(plan));
  return plan as Extract<Plan, { readonly status: "ok" }>;
};

const pairs = (edges: readonly Edge[]): readonly (readonly [number, number])[] =>
  edges.map((e) => [e.blocked, e.by] as const);

test("a need between two open issues of the set is a wanted edge", () => {
  const plan = ok(derive([issue(1, { needs: [2] }), issue(2)], []));
  assert.deepEqual(plan.added, [{ blocked: 1, by: 2, why: "needs #2" }]);
  assert.deepEqual(plan.records.find((r) => r.number === 1)?.owned, [2]);
  assert.deepEqual(ok(derive([issue(1, { needs: [2] }), issue(2)], [edge(1, 2)])).added, []);
});

test("two issues that conflict and need nothing get no edge, and conflictsOf lists the pair with its files", () => {
  const issues = [
    issue(3, { files: wide("README.md"), needs: [1] }),
    issue(2, { files: wide("src/") }),
    issue(1, { files: wide("src/a.ts", "README.md") }),
    issue(4, { files: wide("src/b.ts"), inSet: false }),
    issue(5, { record: false }),
  ];
  const plan = ok(derive(issues, []));
  assert.deepEqual(plan.added, [{ blocked: 3, by: 1, why: "needs #1" }]);
  assert.deepEqual(conflictsOf(issues, []), [
    { a: 1, b: 2, files: ["src/", "src/a.ts"] },
    { a: 1, b: 3, files: ["README.md"] },
  ]);
});

test("needs holds every need of the set that is not kept off, on GitHub or not", () => {
  const plan = ok(
    derive(
      [
        issue(1, { needs: [2, 3], keptOff: [3] }),
        issue(2, { needs: [3] }),
        issue(3),
        issue(4, { needs: [9] }),
        issue(9, { hold: true }),
      ],
      [edge(1, 2)],
    ),
  );
  assert.deepEqual(plan.needs, [
    { blocked: 1, by: 2, why: "needs #2" },
    { blocked: 2, by: 3, why: "needs #3" },
  ]);
  assert.deepEqual(plan.added, [{ blocked: 2, by: 3, why: "needs #3" }]);
});

test("an owned edge drawn for a conflict is removed, and the same edge not owned is not", () => {
  const files = wide("src/a.ts");
  const removed = (owned: readonly number[]) =>
    ok(derive([issue(1, { files }), issue(2, { files, owned })], [edge(2, 1)])).removed;
  assert.deepEqual(removed([1]), [{ blocked: 2, by: 1, why: "no longer needed" }]);
  assert.deepEqual(removed([]), []);
});

const random = (seed: number): (() => number) => {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
};

const generated = (seed: number): { issues: GraphIssue[]; github: Edge[] } => {
  const next = random(seed);
  const pick = (n: number): number => Math.floor(next() * n);
  const paths = ["a.ts", "b.ts", "c/", "c/d.ts", "e.md"];
  const touch = (path: string): FileTouch => {
    const scopes = [...wide(path), append(path), section(path, "One"), section(path, "Two")];
    return scopes[pick(path.endsWith("/") ? 2 : scopes.length)] ?? append(path);
  };
  const count = 3 + pick(6);
  const issues: GraphIssue[] = [];
  for (let n = 1; n <= count; n++) {
    const hold = next() < 0.15;
    const files = paths.filter(() => next() < 0.4).map(touch);
    const needs = [...Array(count).keys()].map((k) => k + 1).filter((m) => m < n && next() < 0.15);
    issues.push(
      issue(n, {
        hold,
        files,
        needs,
      }),
    );
  }
  const github: Edge[] = [];
  for (let n = 2; n <= count; n++) {
    if (next() < 0.2) {
      github.push(edge(n, 1 + pick(n - 1)));
    }
  }
  return { issues, github };
};

const applied = (issues: readonly GraphIssue[], github: readonly Edge[], plan: Plan) => {
  const done = ok(plan);
  return {
    issues: issues.map((i) => {
      const lists = done.records.find((r) => r.number === i.number);
      return i.record === null || lists === undefined
        ? i
        : { ...i, record: { ...i.record, ...lists } };
    }),
    github: [
      ...github.filter((e) => !done.removed.some((r) => r.blocked === e.blocked && r.by === e.by)),
      ...done.added.map((c) => edge(c.blocked, c.by)),
    ],
  };
};

test("deriving twice from the same input gives the same plan", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const { issues, github } = generated(seed);
    const first = derive(issues, github);
    assert.deepEqual(derive(issues, github), first, `seed ${seed}`);
    if (first.status === "ok") {
      const after = applied(issues, github, first);
      const second = ok(derive(after.issues, after.github));
      assert.deepEqual([second.added, second.removed], [[], []], `seed ${seed}`);
    }
  }
});

test("an edge deps set that is no longer wanted is removed, and one it did not set never is", () => {
  const plan = ok(derive([issue(1, { owned: [2] }), issue(2), issue(3)], [edge(1, 2), edge(1, 3)]));
  assert.deepEqual(pairs(plan.removed), [[1, 2]]);
  assert.deepEqual(plan.records.find((r) => r.number === 1)?.owned, []);
});

test("an edge deps set that is gone from GitHub is kept off until either issue is judged for another text", () => {
  const first = ok(derive([issue(1, { needs: [2], owned: [2] }), issue(2)], []));
  assert.deepEqual(first.added, []);
  assert.deepEqual(pairs(first.keptOff), [[1, 2]]);
  const lists = first.records.find((r) => r.number === 1);
  assert.deepEqual([lists?.owned, lists?.keptOff], [[], [2]]);
  const kept = ok(derive([issue(1, { needs: [2], keptOff: [2] }), issue(2)], []));
  assert.deepEqual([kept.added, pairs(kept.keptOff)], [[], [[1, 2]]]);
  const cases = [1, 2].flatMap((judged) =>
    [
      { fingerprint: "e".repeat(64), added: [[1, 2]], keptOff: [] },
      { fingerprint: "f".repeat(64), added: [], keptOff: [[1, 2]] },
    ].map((each) => ({ judged, ...each })),
  );
  for (const { judged, fingerprint, added, keptOff } of cases) {
    const records = new Map([
      [1, recordOf({ needs: [2], keptOff: [2] })],
      [2, recordOf({})],
    ]);
    const merged = mergeJudgement(
      records,
      {
        issues: [
          {
            number: judged,
            fingerprint,
            files: [],
            needs: judged === 1 ? [{ number: 2, why: "still" }] : [],
            neededBy: judged === 2 ? [{ number: 1, why: "still" }] : [],
          },
        ],
      },
      new Set(),
    );
    const plan = ok(
      derive(
        [1, 2].map((n) => ({ ...issue(n), record: merged.get(n) ?? null })),
        [],
      ),
    );
    assert.deepEqual(pairs(plan.added), added, `judged #${judged}`);
    assert.deepEqual(pairs(plan.keptOff), keptOff, `judged #${judged}`);
  }
});

test("needs that close a cycle with the existing edges stop with the cycle and plan no write", () => {
  const plan = derive([issue(1, { needs: [2] }), issue(2), issue(3)], [edge(2, 3), edge(3, 1)]);
  assert.deepEqual(plan, { status: "cycle", cycle: [1, 2, 3, 1] });
});

test("an issue blocked through open issues by an open ask, decision or excluded issue waits on you, with it as the hold", () => {
  const plan = ok(
    derive(
      [issue(1), issue(2), issue(3), issue(7, { hold: true }), issue(8, { inSet: false })],
      [edge(1, 8), edge(8, 7), edge(2, 1)],
    ),
  );
  assert.deepEqual(plan.waitsOnYou, [
    { number: 1, holds: [7] },
    { number: 2, holds: [7] },
  ]);
});

test("an edge deps set to an issue that now carries an excluded label is removed, and a hold gets no edge", () => {
  const files = wide("a.ts");
  const plan = ok(
    derive(
      [issue(1, { files, needs: [5], owned: [5] }), issue(5, { hold: true, files })],
      [edge(1, 5)],
    ),
  );
  assert.deepEqual(plan.removed, [{ blocked: 1, by: 5, why: "out of the set" }]);
  assert.deepEqual(
    [plan.added, conflictsOf([issue(1, { files }), issue(5, { hold: true, files })], [])],
    [[], []],
  );
});

test("an edge deps drew stays, still owned, while one of its issues is unmarked", () => {
  const needing = { needs: [2], owned: [2] };
  for (const issues of [
    [issue(1, needing), issue(2, { inSet: false })],
    [issue(1, { ...needing, inSet: false }), issue(2)],
  ]) {
    const plan = ok(derive(issues, [edge(1, 2)]));
    assert.deepEqual([plan.added, plan.removed], [[], []]);
    assert.deepEqual(plan.records.find(({ number }) => number === 1)?.owned, [2]);
  }
  const held = ok(derive([issue(1, needing), issue(2, { hold: true })], [edge(1, 2)]));
  assert.deepEqual(held.removed, [{ blocked: 1, by: 2, why: "out of the set" }]);
  assert.deepEqual(held.records.find(({ number }) => number === 1)?.owned, []);
});

test("a judgement replaces the needs of every pair with the judged issue on one side, and keeps the others", () => {
  const needs = (...numbers: readonly number[]): readonly Need[] =>
    numbers.map((number) => ({ number, why: `needs #${number}` }));
  const records = new Map([
    [1, { ...recordOf({}), needs: needs(2, 3) }],
    [2, { ...recordOf({}), needs: needs(3) }],
    [3, { ...recordOf({}), needs: needs(4) }],
    [4, recordOf({})],
  ]);
  const merged = mergeJudgement(
    records,
    {
      issues: [
        {
          number: 3,
          fingerprint: "e".repeat(64),
          files: wide("x.ts"),
          needs: [],
          neededBy: [{ number: 4, why: "4 uses 3" }],
        },
      ],
    },
    new Set(),
  );
  const numbers = (n: number) => merged.get(n)?.needs.map((need) => need.number);
  assert.deepEqual([numbers(1), numbers(2), numbers(3), numbers(4)], [[2], [], [], [3]]);
  assert.deepEqual(merged.get(3)?.files, wide("x.ts"));
  assert.equal(merged.get(3)?.fingerprint, "e".repeat(64));
});

test("a judgement keeps the needs and the kept-off edges of a pair whose other issue the judge did not see", () => {
  const need = (number: number): Need => ({ number, why: `needs #${number}` });
  const merge = (judged: number, unseen: readonly number[]) => {
    const merged = mergeJudgement(
      new Map([
        [1, { ...recordOf({ keptOff: [3] }), needs: [need(2), need(3)] }],
        [2, recordOf({})],
        [3, recordOf({})],
      ]),
      {
        issues: [
          { number: judged, fingerprint: "e".repeat(64), files: [], needs: [], neededBy: [] },
        ],
      },
      new Set(unseen),
    );
    const first = merged.get(1);
    return [first?.needs.map(({ number }) => number), first?.keptOff];
  };
  assert.deepEqual(merge(1, [2, 3]), [[2, 3], [3]]);
  assert.deepEqual(merge(1, [2]), [[2], []]);
  assert.deepEqual(merge(1, []), [[], []]);
  assert.deepEqual(merge(2, [1]), [[2, 3], [3]]);
  assert.deepEqual(merge(3, [1]), [[2, 3], [3]]);
  assert.deepEqual(merge(3, []), [[2], []]);
});

test("reachOf counts each number once, through others and in a cycle, and never the start", () => {
  const next = new Map([
    [1, [2, 3]],
    [2, [4]],
    [3, [4]],
    [4, [5]],
    [6, [7]],
    [7, [8, 6]],
    [8, [7]],
  ]);
  const reached = (from: number) => [...reachOf(next, from)].toSorted((a, b) => a - b);
  assert.deepEqual(reached(1), [2, 3, 4, 5]);
  assert.deepEqual(reached(5), []);
  assert.deepEqual(reached(6), [7, 8]);
  assert.deepEqual(reached(7), [6, 8]);
});

const SETTLED = ["plugins/*/plugin.json", "ceilings.json"];

test("of the 16 pairs of kinds on one path, wide conflicts with every kind, a section with the same section, and nothing else conflicts", () => {
  const path = "a.md";
  const touches: Readonly<Record<FileTouch["kind"], FileTouch>> = {
    append: append(path),
    section: section(path, "One"),
    unknown: { path, kind: "unknown" },
    wide: { path, kind: "wide" },
  };
  const table: Readonly<Record<FileTouch["kind"], readonly FileTouch["kind"][]>> = {
    append: ["wide"],
    section: ["section", "wide"],
    unknown: ["wide"],
    wide: ["append", "section", "unknown", "wide"],
  };
  const conflicting = Object.fromEntries(
    Object.entries(touches).map(([kind, x]) => [
      kind,
      Object.values(touches)
        .filter((y) => conflictingFiles([x], [y], []).length > 0)
        .map((y) => y.kind),
    ]),
  );
  assert.deepEqual(conflicting, table);
});

test("two sections of one path conflict only under the same name, spaces aside, and two paths never do", () => {
  const files = (x: FileTouch, y: FileTouch) => conflictingFiles([x], [y], []);
  const ordered = section("a.md", "What is ordered");
  assert.deepEqual(files(ordered, section("a.md", " What  is\tordered ")), ["a.md"]);
  assert.deepEqual(files(ordered, section("a.md", "The lock")), []);
  assert.deepEqual(files({ path: "a.md", kind: "wide" }, { path: "b.md", kind: "wide" }), []);
});

test("conflictingFiles sets a directory against the files under it and drops a settled file", () => {
  const under = [
    append("docs/a.md"),
    section("docs/b.md", "One"),
    ...wide("docs/c.md", "src/d.ts"),
  ];
  assert.deepEqual(conflictingFiles([append("docs/")], under, []), ["docs/", "docs/c.md"]);
  assert.deepEqual(conflictingFiles(wide("docs/"), under, []), [
    "docs/",
    "docs/a.md",
    "docs/b.md",
    "docs/c.md",
  ]);
  assert.deepEqual(conflictingFiles(wide("ceilings.json"), wide("ceilings.json"), SETTLED), []);
});

test("conflictsOf leaves out two issues that change different sections of one file and lists two that change the same one", () => {
  const pairsWith = (name: string) =>
    conflictsOf(
      [
        issue(1, { files: [section("README.md", "One")] }),
        issue(2, { files: [section("README.md", name)] }),
      ],
      [],
    );
  assert.deepEqual(pairsWith("Two"), []);
  assert.deepEqual(pairsWith("One"), [{ a: 1, b: 2, files: ["README.md"] }]);
});

test("conflictsOf compares the design's files where an issue has them, also with no record, and the record's otherwise", () => {
  const recorded = issue(1, { files: wide("README.md") });
  const designed = issue(1, {
    files: wide("README.md"),
    designed: [section("README.md", "One"), append("src/new.ts")],
  });
  const two = issue(2, { files: [section("README.md", "Two")] });
  const one = issue(3, { files: [section("README.md", "One")] });
  const unrecorded = issue(4, { record: false, designed: wide("src/new.ts") });
  const pairsOf = (...issues: readonly GraphIssue[]) =>
    conflictsOf(issues, []).map(({ a, b, files }) => [a, b, ...files]);
  assert.deepEqual(pairsOf(recorded, two, one, unrecorded), [
    [1, 2, "README.md"],
    [1, 3, "README.md"],
  ]);
  assert.deepEqual(pairsOf(designed, two, one, unrecorded), [
    [1, 3, "README.md"],
    [1, 4, "src/new.ts"],
  ]);
});

const settledPairs = (
  a: readonly string[],
  b: readonly string[],
  settled: readonly string[] = SETTLED,
) => conflictsOf([issue(1, { files: wide(...a) }), issue(2, { files: wide(...b) })], settled);

test("two issues that share only a settled file do not conflict, and the pattern matches a whole path with * inside one segment", () => {
  const both = (path: string) => settledPairs([path], [path]);
  assert.deepEqual(both("plugins/a/plugin.json"), []);
  assert.deepEqual(settledPairs(["ceilings.json", "src/a.ts"], ["ceilings.json", "src/b.ts"]), []);
  for (const path of [
    "plugins/a/b/plugin.json",
    "plugins/a/pluginXjson",
    "x/plugins/a/plugin.json",
    "ceilings.json.bak",
    "plugins/a/",
  ]) {
    assert.deepEqual(both(path), [{ a: 1, b: 2, files: [path] }], path);
  }
});

test("a directory is never settled, whatever the pattern", () => {
  assert.equal(settledPairs(["plugins/a/"], ["plugins/a/"], ["plugins/*/"]).length, 1);
});

test("a directory shares nothing with a settled file under it, and an ordinary file under it leaves the settled file out", () => {
  assert.deepEqual(settledPairs(["plugins/a/"], ["plugins/a/plugin.json"]), []);
  assert.deepEqual(settledPairs(["plugins/a/"], ["plugins/a/README.md", "plugins/a/plugin.json"]), [
    { a: 1, b: 2, files: ["plugins/a/", "plugins/a/README.md"] },
  ]);
});
