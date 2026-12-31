import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { declaredOf, replayLine, verdictOf } from "../../tools/model-verdict.ts";
import { temporaryDirectory } from "../helpers/git-repository.ts";

const repository = join(import.meta.dirname, "../..");

const tmp = temporaryDirectory("model-check");

const moduleOf = (name: string, lines: readonly string[]): string =>
  `module ${name} {\n${lines.map((line) => `  ${line}\n`).join("")}}\n`;

const model = (
  name: string,
  lines: readonly string[],
  library: readonly string[] | null = null,
): string => {
  const path = join(tmp, `${name}.qnt`);
  writeFileSync(
    path,
    `${library === null ? "" : moduleOf("lib", library)}${moduleOf(name, lines)}`,
  );
  return path;
};

const COUNTER = ["var n: int", "action init = n' = 0", "action step = n' = n + 1"];

const checkIn = (
  env: Readonly<Record<string, string>>,
  args: readonly string[],
): { readonly code: number; readonly out: string } => {
  const result = spawnSync("bash", ["tools/model-check.sh", ...args], {
    cwd: repository,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { code: result.status ?? 1, out: `${result.stdout}${result.stderr}` };
};

const check = (...args: readonly string[]): { readonly code: number; readonly out: string } =>
  checkIn({}, args);

test("a broken invariant fails with a replay line, and the replay shows the trace and fails", () => {
  const path = model("broken", [...COUNTER, "invariant small = n < 3", "observation two = n == 2"]);
  const searched = check(path);
  assert.equal(searched.code, 1);
  const replay = /^Replay: bash tools\/model-check\.sh (--seed=0x[0-9a-f]+) (.+)$/mu.exec(
    searched.out,
  );
  assert.notEqual(replay, null, searched.out);
  assert.equal(replay?.[2], path);
  const replayed = check(replay?.[1] ?? "", replay?.[2] ?? "");
  assert.equal(replayed.code, 1);
  assert.match(replayed.out, /\[State 3\]/u);
});

test("an observation no state reaches fails and is named", () => {
  const searched = check(
    model("unreached", [
      ...COUNTER,
      "invariant positive = n >= 0",
      "observation negative = n < 0",
      "observation one = n == 1",
    ]),
  );
  assert.equal(searched.code, 1);
  assert.match(searched.out, /no trace reached negative,/u);
  assert.doesNotMatch(searched.out, /Replay:/u);
});

test("an observation no state reaches fails with FORCE_COLOR set", () => {
  const searched = checkIn({ FORCE_COLOR: "1" }, [
    model("colour", [
      ...COUNTER,
      "invariant positive = n >= 0",
      "observation negative = n < 0",
      "observation one = n == 1",
    ]),
  ]);
  assert.equal(searched.code, 1, searched.out);
  assert.match(searched.out, /no trace reached negative,/u);
});

test("a model with no invariant fails", () => {
  const searched = check(model("noinvariant", [...COUNTER, "observation one = n == 1"]));
  assert.equal(searched.code, 1);
  assert.match(searched.out, /declares no invariant,/u);
});

test("a model with no observation fails", () => {
  const searched = check(model("noobservation", [...COUNTER, "invariant positive = n >= 0"]));
  assert.equal(searched.code, 1);
  assert.match(searched.out, /declares no observation,/u);
});

test("a model whose invariants hold and observations are reached passes", () => {
  const searched = check(
    model("fine", [...COUNTER, "invariant positive = n >= 0", "observation one = n == 1"]),
  );
  assert.equal(searched.code, 0, searched.out);
  assert.match(searched.out, /^ok /mu);
});

const ROLLING = [
  "var n: int",
  "action init = n' = 0",
  "invariant positive = n >= 0",
  "observation one = n == 1",
];

const stepWith = (...body: readonly string[]): readonly string[] => [
  "action step = {",
  "  nondet roll = 1.to(4).oneOf()",
  ...body.map((line) => `  ${line}`),
  "}",
];

const refuses = (path: string, ...rolls: readonly string[]): void => {
  const searched = check(path);
  assert.equal(searched.code, 1, searched.out);
  assert.equal(
    searched.out,
    `FAIL ${path}: a guard reads the roll ${rolls.join(", ")}, so Quint draws it again until the step applies, and its odds do not hold\n`,
  );
};

const accepts = (path: string): void => {
  const searched = check(path);
  assert.equal(searched.code, 0, searched.out);
  assert.equal(searched.out, `ok ${path}\n`);
};

test("a roll a guard reads fails and is named with its action", () => {
  refuses(
    model("guarded", [...ROLLING, ...stepWith("all { roll == 1, n' = n + 1 }")]),
    "roll in step",
  );
});

test("every guarded roll is named", () => {
  refuses(
    model("several", [
      ...ROLLING,
      "action other = {",
      "  nondet dice = 1.to(6).oneOf()",
      "  all { dice > 2, n' = n }",
      "}",
      ...stepWith("any { all { roll == 1, n' = n + 1 }, other }"),
    ]),
    "dice in other",
    "roll in step",
  );
});

test("a roll that reaches a guard through an argument fails and names the action that draws it", () => {
  refuses(
    model("passed", [
      ...ROLLING,
      "action adds(hit: bool): bool = all { hit, n' = n + 1 }",
      ...stepWith("adds(roll == 1)"),
    ]),
    "roll in step",
  );
});

test("a roll that reaches a guard through a local definition fails", () => {
  refuses(
    model("local", [...ROLLING, ...stepWith("val hit = roll == 1", "all { hit, n' = n + 1 }")]),
    "roll in step",
  );
});

test("a roll that picks between two actions fails", () => {
  refuses(
    model("picks", [...ROLLING, ...stepWith("if (roll == 1) n' = n + 1 else n' = n")]),
    "roll in step",
  );
});

test("a roll a draw reads fails", () => {
  refuses(
    model("redrawn", [
      ...ROLLING,
      ...stepWith("nondet more = Set(1, 2).filter(k => k >= roll).oneOf()", "n' = n + more"),
    ]),
    "roll in step",
  );
});

test("a roll a guard reads inside a branch of a match fails", () => {
  refuses(
    model("matched", [
      ...ROLLING,
      "type Way = Up(int) | Stay",
      "val way: Way = if (n < 9) Up(1) else Stay",
      ...stepWith(
        "match way {",
        "  | Up(by) => all { roll == 1, n' = n + by }",
        "  | Stay => n' = n",
        "}",
      ),
    ]),
    "roll in step",
  );
});

test("a roll read only in what a step writes passes", () => {
  accepts(model("written", [...ROLLING, ...stepWith("n' = if (roll == 1) n + 1 else n")]));
});

test("a roll passed to an action that reads it only in what it writes passes", () => {
  accepts(
    model("handed", [
      ...ROLLING,
      "action adds(hit: bool): bool = all { n < 9, n' = if (hit) n + 1 else n }",
      ...stepWith("any { adds(roll == 1), n' = n }"),
    ]),
  );
});

test("a roll written inside a branch of an if or a match on the state passes", () => {
  accepts(
    model("branch", [
      ...ROLLING,
      ...stepWith("if (n < 9) n' = n + (if (roll == 1) 1 else 0) else n' = n"),
    ]),
  );
  accepts(
    model("matchbranch", [
      ...ROLLING,
      "type Way = Up(int) | Stay",
      "val way: Way = if (n < 9) Up(1) else Stay",
      ...stepWith(
        "match way {",
        "  | Up(by) => n' = if (roll == 1) n + by else n",
        "  | Stay => n' = n",
        "}",
      ),
    ]),
  );
});

test("a guard may read a draw from a set that is no range", () => {
  accepts(
    model("choice", [
      ...ROLLING,
      "action step = {",
      "  nondet k = Set(1, 2).oneOf()",
      "  all { k == 1, n' = n + k }",
      "}",
    ]),
  );
});

const GUARDS = "action adds(hit: bool): bool = all { hit, n' = n + 1 }";
const WRITES = "action adds(hit: bool): bool = n' = if (hit) n + 1 else n";

const IMPORTING = [
  "import lib as l",
  "action init = l::init",
  "invariant positive = l::n >= 0",
  "observation one = l::n == 1",
];

test("an action of the same name in another module does not stand in for the one that is called", () => {
  const library = (adds: string): readonly string[] => [
    "var n: int",
    "action init = n' = 0",
    adds,
    "action turn = {",
    "  nondet roll = 1.to(4).oneOf()",
    "  any { adds(roll == 1), n' = n }",
    "}",
  ];
  const importing = (adds: string): readonly string[] => [
    ...IMPORTING,
    adds.replaceAll(/\bn\b/gu, "l::n"),
    "action step = l::turn",
  ];
  refuses(model("samename", importing(WRITES), library(GUARDS)), "roll in turn");
  accepts(model("samenamewrites", importing(GUARDS), library(WRITES)));
});

test("a roll passed to an action imported under a qualifier is followed into it", () => {
  const library = ["var n: int", "action init = n' = 0"];
  const step = stepWith("l::adds(roll == 1)");
  refuses(model("importedguard", [...IMPORTING, ...step], [...library, GUARDS]), "roll in step");
  accepts(model("importedwrite", [...IMPORTING, ...step], [...library, WRITES]));
});

test("a roll is followed into an action defined inside the step", () => {
  refuses(
    model("localguard", [...ROLLING, ...stepWith(GUARDS, "adds(roll == 1)")]),
    "roll in step",
  );
  accepts(model("localwrite", [...ROLLING, ...stepWith(WRITES, "adds(roll == 1)")]));
  refuses(
    model("innerguard", [
      ...ROLLING,
      ...stepWith("action adds = all { roll == 1, n' = n + 1 }", "adds"),
    ]),
    "roll in step",
  );
  accepts(
    model("innerwrite", [
      ...ROLLING,
      ...stepWith("action adds = n' = if (roll == 1) n + 1 else n", "adds"),
    ]),
  );
});

type Way = {
  readonly beside?: readonly string[];
  readonly inside?: readonly string[];
  readonly call: string;
};

const APPLIES = "action applies(f: bool => bool, h: bool): bool = f(h)";

const WAYS: Readonly<Record<string, Way>> = {
  name: { call: "adds(roll == 1)" },
  alias: { beside: ["action other = adds"], call: "other(roll == 1)" },
  aliasofalias: {
    beside: ["action other = adds", "action third = other"],
    call: "third(roll == 1)",
  },
  aliasinside: { inside: ["action other = adds"], call: "other(roll == 1)" },
  aliasinblock: { beside: ["action other = { val one = 1 adds }"], call: "other(roll == 1)" },
  lambda: { beside: ["action other = (h) => adds(h)"], call: "other(roll == 1)" },
  operand: { beside: [APPLIES], call: "applies(adds, roll == 1)" },
  operandlambda: { beside: [APPLIES], call: "applies(h => adds(h and roll == 1), true)" },
  operandnested: { beside: [APPLIES], call: "applies(h => applies(adds, h), roll == 1)" },
};

test("a roll is followed into the action however the call names it", () => {
  for (const [way, { beside = [], inside = [], call }] of Object.entries(WAYS)) {
    const calling = (adds: string): readonly string[] => [
      ...ROLLING,
      adds,
      ...beside,
      ...stepWith(...inside, call),
    ];
    refuses(model(`${way}guard`, calling(GUARDS)), "roll in step");
    accepts(model(`${way}write`, calling(WRITES)));
  }
});

test("a model that does not parse fails with Quint's error", () => {
  const path = model("unparsed", ["var n: int", "action init = n' ="]);
  const searched = check(path);
  assert.equal(searched.code, 1);
  assert.ok(searched.out.startsWith(`FAIL ${path}\n`), searched.out);
  assert.match(searched.out, /parsing failed/u);
});

test("a replay does not read the rolls", () => {
  const replayed = check(
    "--seed=0x5",
    model("replayed", [...ROLLING, ...stepWith("all { roll == 1, n' = n + 1 }")]),
  );
  assert.equal(replayed.code, 0, replayed.out);
  assert.match(replayed.out, /\[State 1\]/u);
});

test("an argument the script does not take is a usage error", () => {
  const searched = check("--seed=0x1");
  assert.equal(searched.code, 2);
  assert.match(searched.out, /^usage: /mu);
});

test("declaredOf counts the invariant and observation declarations", () => {
  assert.deepEqual(
    declaredOf(
      "module m {\n  invariant a = true\n  invariant b = true\n  observation c = true\n  val invariantish = 1\n}\n",
    ),
    { invariants: 2, observations: 1 },
  );
  assert.deepEqual(declaredOf("module m {\n  val x = 1\n}\n"), { invariants: 0, observations: 0 });
});

const DECLARED = "invariant a = true\nobservation b = true\n";

test("verdictOf reads Quint's exit and output", () => {
  assert.deepEqual(
    verdictOf(
      DECLARED,
      "error: Invariant violated\nUse --seed=0x6afe91ef203fa966 --backend=rust",
      1,
    ),
    { kind: "broken", seed: "0x6afe91ef203fa966" },
  );
  assert.deepEqual(verdictOf(DECLARED, "error: parse error", 1), { kind: "broken", seed: null });
  assert.deepEqual(
    verdictOf(
      DECLARED,
      "[warning] No violation found, but no trace reached b, c (10ms at 10000 traces/second).",
      0,
    ),
    { kind: "unreached", observations: ["b", "c"] },
  );
  assert.deepEqual(verdictOf("invariant a = true\n", "", 0), {
    kind: "unchecked",
    missing: ["observation"],
  });
  assert.deepEqual(verdictOf("", "", 0), {
    kind: "unchecked",
    missing: ["invariant", "observation"],
  });
  assert.deepEqual(
    verdictOf(
      DECLARED,
      "\u001b[33m[warning]\u001b[39m No violation found, but no trace reached \u001b[33mb\u001b[39m \u001b[90m(14ms at 7143 traces/second).\u001b[39m",
      0,
    ),
    { kind: "unreached", observations: ["b"] },
  );
  assert.deepEqual(verdictOf(DECLARED, "[ok] No violation found", 0), { kind: "ok" });
});

test("replayLine names the seed and the model", () => {
  assert.equal(replayLine("m.qnt", "0x1f"), "Replay: bash tools/model-check.sh --seed=0x1f m.qnt");
});
