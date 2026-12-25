import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { declaredOf, replayLine, verdictOf } from "../../tools/model-verdict.ts";

const repository = join(import.meta.dirname, "../..");

const tmp = mkdtempSync(join(tmpdir(), "model-check-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const model = (name: string, lines: readonly string[]): string => {
  const path = join(tmp, `${name}.qnt`);
  writeFileSync(path, `module ${name} {\n${lines.map((line) => `  ${line}\n`).join("")}}\n`);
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
