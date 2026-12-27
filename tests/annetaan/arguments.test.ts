import { test } from "node:test";
import assert from "node:assert/strict";
import { called } from "../../plugins/annetaan/scripts/command-line.ts";
import {
  callOf,
  command,
  helpOf,
  many,
  matching,
  oneOf,
  optional,
  optionalPair,
  present,
  required,
  some,
  text,
  usageOf,
  type Form,
} from "../../plugins/annetaan/scripts/pure/arguments.ts";

const count = matching(
  "<n>",
  (word) => (/^[1-9][0-9]*$/u.test(word) ? Number(word) : null),
  "a whole number from 1",
);

const FORM: Form<string> = {
  script: "demo",
  lead: "What every subcommand does.",
  commands: {
    open: command({
      about: "File it.",
      takes: {},
      flags: { "--title": required(text("title")), "--body": required(text("file")) },
      run: (given) => JSON.stringify([given["--title"], given["--body"]]),
    }),
    find: command({
      about: "Search.\n\n  Indented.",
      takes: { tree: required(text("tree")), phrases: some(text("phrase")) },
      flags: {},
      run: ({ tree, phrases }) => JSON.stringify([tree, phrases]),
    }),
    show: command({
      about: "Show it.",
      takes: { n: required(count), level: optional(oneOf(["low", "high"])) },
      flags: {
        "--express": present,
        "--keep": optional(count),
        "--entry": optionalPair("path", "heading"),
        "--seat": many(oneOf(["a", "b"])),
        "--tag": some(text("tag")),
      },
      run: (given) => JSON.stringify(given),
    }),
    pick: command({
      about: "Pick some.",
      takes: { picks: many(count) },
      flags: {},
      run: ({ picks }) => JSON.stringify(picks),
    }),
  },
  tail: "Files.",
};

const SINGLE: Form<string> = {
  script: "check",
  lead: "",
  command: command({
    about: "Check it.",
    takes: { ref: optional(text("ref")) },
    flags: { "--all": present },
    run: (given) => JSON.stringify([given.ref, given["--all"]]),
  }),
  tail: "",
};

const ran = (form: Form<string>, words: readonly string[]): unknown => {
  const call = callOf(form, Object.freeze([...words]));
  return "problem" in call ? call.problem : (JSON.parse(call.value.run()) as unknown);
};

const SHOWN = { n: 4, level: null, "--express": false, "--keep": null, "--entry": null };

test("a flag takes its next words as they are, whatever they start with", () => {
  assert.deepEqual(ran(FORM, ["open", "--title", "--foo is ignored", "--body", "-h"]), [
    "--foo is ignored",
    "-h",
  ]);
  assert.deepEqual(ran(FORM, ["open", "--title", "--body", "--body", ""]), ["--body", ""]);
  assert.deepEqual(ran(FORM, ["show", "4", "--tag", "x", "--entry", "--a", "--b"]), {
    ...SHOWN,
    "--entry": ["--a", "--b"],
    "--seat": [],
    "--tag": ["x"],
  });
});

test("a flag whose value was left out is refused by what follows it", () => {
  assert.equal(ran(FORM, ["open", "--title", "--body", "f"]), "unexpected argument: f");
});

test("flags stand anywhere after the subcommand, in any order, and a many or some flag repeats", () => {
  const wanted = {
    n: 4,
    level: "high",
    "--express": true,
    "--keep": 2,
    "--entry": null,
    "--seat": ["b", "a"],
    "--tag": ["x", "y"],
  };
  const flags = ["--seat", "b", "--tag", "x", "--express", "--seat", "a", "--keep", "2"];
  assert.deepEqual(ran(FORM, ["show", "4", "high", ...flags, "--tag", "y"]), wanted);
  assert.deepEqual(ran(FORM, ["show", ...flags, "4", "--tag", "y", "high"]), wanted);
});

test("a word that starts with - is an unknown flag beside declared flags, and - alone is a positional", () => {
  for (const flag of ["--nope", "-x", "--help", "--toString"]) {
    assert.equal(ran(FORM, ["show", "4", flag]), `unknown flag: ${flag}`);
  }
  assert.deepEqual(ran(SINGLE, ["-"]), ["-", false]);
});

test("a subcommand that declares no flag reads every word as a positional", () => {
  assert.deepEqual(ran(FORM, ["find", "/t", "--decisions", "-h", "one two"]), [
    "/t",
    ["--decisions", "-h", "one two"],
  ]);
});

test("many takes none or more words and some one or more", () => {
  assert.deepEqual(ran(FORM, ["pick"]), []);
  assert.deepEqual(ran(FORM, ["pick", "1", "2"]), [1, 2]);
  assert.equal(ran(FORM, ["find", "/t"]), "missing <phrase>");
});

test("each problem has its message", () => {
  const cases: readonly (readonly [readonly string[], string])[] = [
    [[], "missing subcommand"],
    [["frob"], "unknown subcommand: frob"],
    [["toString"], "unknown subcommand: toString"],
    [["--title", "x"], "unknown subcommand: --title"],
    [["open", "--titel", "x"], "unknown flag: --titel"],
    [["open", "--title", "a", "--title", "b"], "--title given twice"],
    [["show", "--express", "--express"], "--express given twice"],
    [["open", "--title"], "--title needs <title>"],
    [["show", "--entry", "p"], "--entry needs <path> <heading>"],
    [["open"], "missing --title, --body"],
    [["show"], "missing <n>, --tag"],
    [["show", "4", "high", "x", "--tag", "t"], "unexpected argument: x"],
    [["show", "0", "--tag", "t"], "<n>: not a whole number from 1: 0"],
    [["show", "4", "mid", "--tag", "t"], "low|high: not low, high: mid"],
    [["show", "4", "--tag", "t", "--keep", "x"], "--keep: not a whole number from 1: x"],
    [["show", "4", "--tag", "t", "--seat", "a", "--seat", "c"], "--seat: not a, b: c"],
    [["pick", "1", "x"], "<n>: not a whole number from 1: x"],
  ];
  for (const [words, problem] of cases) {
    assert.equal(ran(FORM, words), problem, words.join(" "));
  }
});

test("a form with one command reads its words with no subcommand", () => {
  assert.deepEqual(ran(SINGLE, []), [null, false]);
  assert.deepEqual(ran(SINGLE, ["--all", "main"]), ["main", true]);
  assert.equal(ran(SINGLE, ["a", "b"]), "unexpected argument: b");
  assert.equal(usageOf(SINGLE, ["a", "b"]), "usage: check.sh [<ref>] [--all]");
});

const SYNOPSES = {
  open: "demo.sh open --title <title> --body <file>",
  find: "demo.sh find <tree> <phrase>...",
  show: "demo.sh show <n> [low|high] [--express] [--keep <n>] [--entry <path> <heading>] [--seat a|b]... --tag <tag>...",
  pick: "demo.sh pick [<n>]...",
} as const;

const USAGE = `usage: ${Object.values(SYNOPSES).join("\n       ")}`;

test("the usage is the synopsis of the called subcommand, or of all when it is missing or unknown", () => {
  for (const [name, synopsis] of Object.entries(SYNOPSES)) {
    assert.equal(usageOf(FORM, [name, "x"]), `usage: ${synopsis}`);
  }
  assert.equal(usageOf(FORM, []), USAGE);
  assert.equal(usageOf(FORM, ["frob"]), USAGE);
});

test("the help holds the usage, the lead, each subcommand with its text indented, and the tail", () => {
  assert.equal(
    helpOf(FORM),
    `${USAGE}

What every subcommand does.

${SYNOPSES.open}
  File it.
${SYNOPSES.find}
  Search.

    Indented.
${SYNOPSES.show}
  Show it.
${SYNOPSES.pick}
  Pick some.

Files.
`,
  );
  assert.equal(
    helpOf(SINGLE),
    "usage: check.sh [<ref>] [--all]\n\ncheck.sh [<ref>] [--all]\n  Check it.\n",
  );
});

test("--help and -h alone print the help, and a problem goes to stderr after the usage", () => {
  for (const form of [FORM, SINGLE]) {
    for (const flag of ["--help", "-h"]) {
      assert.deepEqual(called(form, [flag]), { code: 0, stdout: helpOf(form), stderr: "" });
    }
  }
  assert.deepEqual(called(FORM, ["pick", "2"]), { code: 0, stdout: "[2]", stderr: "" });
  assert.deepEqual(called(FORM, ["--help", "pick"]), {
    code: 1,
    stdout: "",
    stderr: `${USAGE}\ndemo: unknown subcommand: --help\n`,
  });
  assert.deepEqual(called(SINGLE, ["--nope"], { usage: 2, failure: 2 }), {
    code: 2,
    stdout: "",
    stderr: "usage: check.sh [<ref>] [--all]\ncheck: unknown flag: --nope\n",
  });
});

test("the types give each slot its value and refuse a flag that is not declared", () => {
  command({
    about: "",
    takes: { n: required(count), level: optional(oneOf(["low", "high"])) },
    flags: { "--express": present },
    run: (given) => {
      const n: number = given.n;
      const level: "low" | "high" | null = given.level;
      const express: boolean = given["--express"];
      // @ts-expect-error --nope is not declared
      const nope: unknown = given["--nope"];
      return [n, level, express, nope];
    },
  });
});
