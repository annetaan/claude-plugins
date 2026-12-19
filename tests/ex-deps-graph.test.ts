import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conflictingFiles,
  derive,
  type Edge,
  type GraphIssue,
  mergeJudgement,
  type Plan,
} from "../plugins/annetaan/scripts/pure/deps-graph.ts";
import type { DepsRecord, FileTouch, Need } from "../plugins/annetaan/scripts/pure/deps-record.ts";

type Spec = {
  readonly files?: readonly FileTouch[];
  readonly needs?: readonly number[];
  readonly owned?: readonly number[];
  readonly keptOff?: readonly number[];
  readonly started?: boolean;
  readonly underway?: boolean;
  readonly hold?: boolean;
  readonly inSet?: boolean;
  readonly record?: boolean;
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
  hold: spec.hold ?? false,
  started: spec.started ?? false,
  underway: spec.underway ?? spec.started ?? false,
  record: spec.record === false || spec.hold === true ? null : recordOf(spec),
});

const edge = (blocked: number, by: number): Edge => ({ blocked, by });

const ok = (plan: Plan): Extract<Plan, { readonly status: "ok" }> => {
  assert.equal(plan.status, "ok", JSON.stringify(plan));
  return plan as Extract<Plan, { readonly status: "ok" }>;
};

const pairs = (edges: readonly Edge[]): readonly (readonly [number, number])[] =>
  edges.map((e) => [e.blocked, e.by] as const);

test("a need between two open issues of the set is a wanted edge", () => {
  const plan = ok(derive([issue(1, { needs: [2] }), issue(2)], [], []));
  assert.deepEqual(plan.added, [{ blocked: 1, by: 2, why: "needs #2" }]);
  assert.deepEqual(plan.records.find((r) => r.number === 1)?.owned, [2]);
  assert.deepEqual(ok(derive([issue(1, { needs: [2] }), issue(2)], [edge(1, 2)], [])).added, []);
});

test("two issues whose touches of a file conflict get one edge: a started parent first, then underway, then not waiting on you, then the lower number", () => {
  const files = wide("src/a.ts");
  const one = (issues: readonly GraphIssue[], github: readonly Edge[] = []) =>
    pairs(ok(derive(issues, github, [])).added);
  assert.deepEqual(one([issue(1, { files }), issue(2, { files })]), [[2, 1]]);
  assert.deepEqual(one([issue(1, { files }), issue(2, { files: wide("src/"), underway: true })]), [
    [1, 2],
  ]);
  assert.deepEqual(
    one([issue(1, { files, underway: true }), issue(2, { files, underway: true, started: true })]),
    [[1, 2]],
  );
  assert.deepEqual(
    one([issue(1, { files }), issue(2, { files }), issue(9, { hold: true })], [edge(1, 9)]),
    [[1, 2]],
  );
  assert.deepEqual(
    one([issue(1, { files: wide("src/a.ts") }), issue(2, { files: wide("src/b.ts") })]),
    [],
  );
});

test("a pair already ordered through other edges gets no shared-file edge", () => {
  const files = wide("README.md");
  const plan = ok(
    derive([issue(1, { files }), issue(2), issue(3, { files })], [edge(3, 2), edge(2, 1)], []),
  );
  assert.deepEqual(plan.added, []);
  assert.deepEqual(
    ok(derive([issue(1, { files }), issue(2, { files, needs: [1] })], [], [])).added,
    [{ blocked: 2, by: 1, why: "needs #1" }],
  );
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
        started: next() < 0.1,
        underway: next() < 0.2,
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

const overlaps = (x: FileTouch, y: FileTouch): boolean =>
  x.path === y.path ||
  (x.path.endsWith("/") && y.path.startsWith(x.path)) ||
  (y.path.endsWith("/") && x.path.startsWith(y.path));

const clash = (x: FileTouch, y: FileTouch): boolean =>
  overlaps(x, y) &&
  ([x.kind, y.kind].includes("wide") ||
    (x.kind === "section" && y.kind === "section" && x.section === y.section));

test("no two set issues whose touches conflict are both free of an open blocker, and some that share a file are", () => {
  let sideBySide = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const { issues, github } = generated(seed);
    const plan = derive(issues, github, []);
    if (plan.status === "cycle") {
      continue;
    }
    const final = [
      ...github.filter((e) => !plan.removed.some((r) => r.blocked === e.blocked && r.by === e.by)),
      ...plan.added,
    ];
    const free = (n: number): boolean => !final.some((e) => e.blocked === n);
    const set = issues.filter((i) => i.inSet);
    for (const a of set) {
      for (const b of set) {
        if (a.number >= b.number || !free(a.number) || !free(b.number)) {
          continue;
        }
        const fa = a.record?.files ?? [];
        const fb = b.record?.files ?? [];
        if (fa.some((x) => fb.some((y) => clash(x, y)))) {
          assert.ok(
            plan.unordered.some((u) => u.a === a.number && u.b === b.number),
            `seed ${seed}: #${a.number} and #${b.number} conflict and are both free`,
          );
        } else if (fa.some((x) => fb.some((y) => overlaps(x, y)))) {
          sideBySide += 1;
        }
      }
    }
  }
  assert.ok(sideBySide > 0);
});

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
    const first = derive(issues, github, []);
    assert.deepEqual(derive(issues, github, []), first, `seed ${seed}`);
    if (first.status === "ok") {
      const after = applied(issues, github, first);
      const second = ok(derive(after.issues, after.github, []));
      assert.deepEqual([second.added, second.removed], [[], []], `seed ${seed}`);
    }
  }
});

test("an edge ex-deps set that is no longer wanted is removed, and one it did not set never is", () => {
  const plan = ok(
    derive([issue(1, { owned: [2] }), issue(2), issue(3)], [edge(1, 2), edge(1, 3)], []),
  );
  assert.deepEqual(pairs(plan.removed), [[1, 2]]);
  assert.deepEqual(plan.records.find((r) => r.number === 1)?.owned, []);
});

test("an edge ex-deps set that is gone from GitHub is kept off until either issue is judged again", () => {
  const first = ok(derive([issue(1, { needs: [2], owned: [2] }), issue(2)], [], []));
  assert.deepEqual(first.added, []);
  assert.deepEqual(pairs(first.keptOff), [[1, 2]]);
  const lists = first.records.find((r) => r.number === 1);
  assert.deepEqual([lists?.owned, lists?.keptOff], [[], [2]]);
  const kept = ok(derive([issue(1, { needs: [2], keptOff: [2] }), issue(2)], [], []));
  assert.deepEqual([kept.added, pairs(kept.keptOff)], [[], [[1, 2]]]);
  for (const judged of [1, 2]) {
    const records = new Map([
      [1, recordOf({ needs: [2], keptOff: [2] })],
      [2, recordOf({})],
    ]);
    const merged = mergeJudgement(records, {
      issues: [
        {
          number: judged,
          fingerprint: "e".repeat(64),
          files: [],
          needs: judged === 1 ? [{ number: 2, why: "still" }] : [],
          neededBy: judged === 2 ? [{ number: 1, why: "still" }] : [],
        },
      ],
    });
    const plan = ok(
      derive(
        [1, 2].map((n) => ({ ...issue(n), record: merged.get(n) ?? null })),
        [],
        [],
      ),
    );
    assert.deepEqual(pairs(plan.added), [[1, 2]], `judged #${judged}`);
  }
});

test("a need a person kept off is never drawn the other way round as a shared-file edge", () => {
  const plan = ok(
    derive(
      [
        issue(1, { files: wide("src/a.ts"), needs: [2], keptOff: [2] }),
        issue(2, { files: wide("src/a.ts") }),
      ],
      [],
      [],
    ),
  );
  assert.deepEqual(plan.added, []);
  assert.deepEqual(plan.unordered, [{ a: 1, b: 2, files: ["src/a.ts"] }]);
});

test("an add or remove on a parent whose base branch exists is held", () => {
  const plan = ok(
    derive(
      [issue(1, { started: true, needs: [2], owned: [3] }), issue(2), issue(3)],
      [edge(1, 3)],
      [],
    ),
  );
  assert.deepEqual([plan.added, plan.removed], [[], []]);
  assert.deepEqual(
    plan.held.map((h) => [h.blocked, h.by, h.action]),
    [
      [1, 2, "add"],
      [1, 3, "remove"],
    ],
  );
  assert.deepEqual(plan.records.find((r) => r.number === 1)?.owned, [3]);
});

test("needs that close a cycle with the existing edges stop with the cycle and plan no write", () => {
  const plan = derive([issue(1, { needs: [2] }), issue(2), issue(3)], [edge(2, 3), edge(3, 1)], []);
  assert.deepEqual(plan, { status: "cycle", cycle: [1, 2, 3, 1] });
});

test("an issue blocked through open issues by an open ask, decision or excluded issue waits on you, with it as the hold", () => {
  const plan = ok(
    derive(
      [issue(1), issue(2), issue(3), issue(7, { hold: true }), issue(8, { inSet: false })],
      [edge(1, 8), edge(8, 7), edge(2, 1)],
      [],
    ),
  );
  assert.deepEqual(plan.waitsOnYou, [
    { number: 1, holds: [7] },
    { number: 2, holds: [7] },
  ]);
});

test("an edge ex-deps set to an issue that now carries an excluded label is removed, and a hold gets no edge", () => {
  const files = wide("a.ts");
  const plan = ok(
    derive(
      [issue(1, { files, needs: [5], owned: [5] }), issue(5, { hold: true, files })],
      [edge(1, 5)],
      [],
    ),
  );
  assert.deepEqual(plan.removed, [{ blocked: 1, by: 5, why: "out of the set" }]);
  assert.deepEqual([plan.added, plan.unordered], [[], []]);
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
  const merged = mergeJudgement(records, {
    issues: [
      {
        number: 3,
        fingerprint: "e".repeat(64),
        files: wide("x.ts"),
        needs: [],
        neededBy: [{ number: 4, why: "4 uses 3" }],
      },
    ],
  });
  const numbers = (n: number) => merged.get(n)?.needs.map((need) => need.number);
  assert.deepEqual([numbers(1), numbers(2), numbers(3), numbers(4)], [[2], [], [], [3]]);
  assert.deepEqual(merged.get(3)?.files, wide("x.ts"));
  assert.equal(merged.get(3)?.fingerprint, "e".repeat(64));
});

const SETTLED = ["plugins/*/plugin.json", "ceilings.json"];

test("conflictingFiles names a file only when one side is wide or both change the same section", () => {
  const path = "a.md";
  const both = (x: FileTouch, y: FileTouch) => [
    conflictingFiles([x], [y], []),
    conflictingFiles([y], [x], []),
  ];
  const one = section(path, "One");
  const whole: FileTouch = { path, kind: "wide" };
  for (const [x, y] of [
    [append(path), append(path)],
    [append(path), one],
    [one, section(path, "Two")],
  ] as const) {
    assert.deepEqual(both(x, y), [[], []], JSON.stringify([x, y]));
  }
  for (const [x, y] of [
    [whole, whole],
    [whole, append(path)],
    [whole, one],
    [section(path, "What is ordered"), section(path, " What  is\tordered ")],
  ] as const) {
    assert.deepEqual(both(x, y), [[path], [path]], JSON.stringify([x, y]));
  }
  assert.deepEqual(both(whole, { path: "b.md", kind: "wide" }), [[], []]);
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

test("two issues that change different sections of one file get no edge, and the same section orders them", () => {
  const added = (name: string) =>
    ok(
      derive(
        [
          issue(1, { files: [section("README.md", "One")] }),
          issue(2, { files: [section("README.md", name)] }),
        ],
        [],
        [],
      ),
    ).added;
  assert.deepEqual(added("Two"), []);
  assert.deepEqual(added("One"), [{ blocked: 2, by: 1, why: "both change README.md" }]);
});

test("two issues that share only a settled file get no edge, and the pattern matches a whole path with * inside one segment", () => {
  const added = (a: readonly string[], b: readonly string[]) =>
    pairs(
      ok(derive([issue(1, { files: wide(...a) }), issue(2, { files: wide(...b) })], [], SETTLED))
        .added,
    );
  const both = (path: string) => added([path], [path]);
  assert.deepEqual(both("plugins/a/plugin.json"), []);
  assert.deepEqual(added(["ceilings.json", "src/a.ts"], ["ceilings.json", "src/b.ts"]), []);
  for (const path of [
    "plugins/a/b/plugin.json",
    "plugins/a/pluginXjson",
    "x/plugins/a/plugin.json",
    "ceilings.json.bak",
    "plugins/a/",
  ]) {
    assert.deepEqual(both(path), [[2, 1]], path);
  }
});

test("a directory is never settled, whatever the pattern", () => {
  const files = wide("plugins/a/");
  const plan = ok(derive([issue(1, { files }), issue(2, { files })], [], ["plugins/*/"]));
  assert.deepEqual(pairs(plan.added), [[2, 1]]);
});

test("an edge drawn only for a settled file is removed, and a need between two issues that share it stays", () => {
  const files = wide("plugins/a/plugin.json");
  const plan = ok(
    derive(
      [
        issue(1, { files }),
        issue(2, { files, owned: [1] }),
        issue(3, { files, needs: [1], owned: [1] }),
      ],
      [edge(2, 1), edge(3, 1)],
      SETTLED,
    ),
  );
  assert.deepEqual(plan.removed, [{ blocked: 2, by: 1, why: "no longer needed" }]);
  assert.deepEqual([plan.added, plan.unordered, plan.held], [[], [], []]);
  assert.deepEqual(
    plan.records.map((r) => [r.number, r.owned]),
    [
      [1, []],
      [2, []],
      [3, [1]],
    ],
  );
});

test("a directory shares nothing with a settled file under it, and an ordinary file under it leaves the settled file out of the why", () => {
  const added = (files: readonly string[]) =>
    ok(
      derive(
        [issue(1, { files: wide("plugins/a/") }), issue(2, { files: wide(...files) })],
        [],
        SETTLED,
      ),
    ).added;
  assert.deepEqual(added(["plugins/a/plugin.json"]), []);
  assert.deepEqual(added(["plugins/a/README.md", "plugins/a/plugin.json"]), [
    { blocked: 2, by: 1, why: "both change plugins/a/, plugins/a/README.md" },
  ]);
});
