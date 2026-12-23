import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { PlannedIssue } from "../plugins/annetaan/scripts/pure/planned-issue-view.ts";
import { codesOf } from "./lint-codes.ts";

const script = join(import.meta.dirname, "../plugins/annetaan/scripts/planned-issue.sh");

const tmp = mkdtempSync(join(tmpdir(), "planned-issue-lint-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const run = (args: readonly string[], input?: string) =>
  spawnSync("bash", [script, ...args], {
    cwd: tmp,
    env: process.env,
    encoding: "utf8",
    ...(input === undefined ? {} : { input }),
  });

const printed = (result: ReturnType<typeof run>): string => {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

test("planned-issue.sh --help exits 0 and gives the output of each lint and the shape of each file", () => {
  for (const flag of ["--help", "-h"]) {
    const help = printed(run([flag]));
    for (const shown of [
      'printing {"ok","reasons":[{"code","fix"}...]}',
      '"reasons":[{"code","fix","line",',
      "planned issue body, for lint",
      "roadmap file, for roadmap: one of roadmap.md,",
    ]) {
      assert.ok(help.includes(shown), shown);
    }
  }
});

const FIELDS: Record<keyof PlannedIssue, true> = {
  number: true,
  title: true,
  url: true,
  state: true,
  stateReason: true,
  labels: true,
  waitsOn: true,
  startable: true,
  roadmap: true,
  lint: true,
};

test("planned-issue.sh --help explains every field planned-issue.sh show prints", () => {
  const help = printed(run(["--help"]));
  const [, after = ""] = help.split("prints one object:\n");
  const [fields = ""] = after.split("\nlint ");
  const explained = [...fields.matchAll(/^ {2}(\S+(?:, \S+)*) {2,}\S/gmu)].flatMap((m) =>
    (m[1] ?? "").split(", "),
  );
  assert.deepEqual(explained.toSorted(), Object.keys(FIELDS).toSorted());
});

const lintOf = (text: string): unknown => JSON.parse(printed(run(["lint", "-"], text)));

const codes = (text: string): readonly string[] =>
  codesOf((lintOf(text) as { readonly reasons: unknown }).reasons);

const DECISION = `### D1. What does a retry cost?

Only you know: what the customer was promised

- [x] Nothing (recommended)
  The first try already paid.
- [ ] One credit
  Each run costs money.
`;

const body = (decisions = DECISION): string => `Roadmap: \`docs/roadmap.md\` Retry settings

## Goal

Retries can be set.

## Design

Add a setting.

## Decisions

${decisions}
## Out of scope

Nothing.
`;

test("lint names each broken rule and passes a planned issue body in the format", () => {
  const good = body();
  assert.deepEqual(lintOf(good), { ok: true, reasons: [] });
  const cases: readonly (readonly [string, string, readonly string[]])[] = [
    ["Roadmap: with no entry", good.replace(" Retry settings", ""), ["roadmap"]],
    ["Roadmap: on another file", good.replace("`docs/roadmap.md`", "`docs/plan.md`"), ["roadmap"]],
    ["a section missing", good.replace("## Out of scope\n\nNothing.\n", ""), ["sections"]],
    ["a section too many", `${good}\n## Order\n\n1. #2\n`, ["sections"]],
    [
      "two recommended options",
      good.replace("- [ ] One credit", "- [ ] One credit (recommended)"),
      ["decision-shape"],
    ],
    [
      "no Only you know line",
      good.replace("Only you know: what the customer was promised\n\n", ""),
      ["only-you-know"],
    ],
    ["an open decision", good.replace("- [x]", "- [ ]"), ["decisions-open"]],
    [
      "two ticked options",
      good.replace("- [ ] One credit", "- [x] One credit"),
      ["decisions-contradictory"],
    ],
  ];
  for (const [name, text, expected] of cases) {
    assert.deepEqual(codes(text), expected, name);
  }
});

test("lint passes None. and a body that starts at ## Goal", () => {
  const planned = body("None.\n").replace(/^Roadmap: .*\n\n/u, "");
  assert.ok(planned.startsWith("## Goal\n"));
  assert.deepEqual(codes(planned), []);
});

test("lint reads a file as it reads standard input", () => {
  const file = join(tmp, "body.md");
  writeFileSync(file, body());
  assert.deepEqual(JSON.parse(printed(run(["lint", file]))), { ok: true, reasons: [] });
  const missing = run(["lint", join(tmp, "none.md")]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no such file/u);
});

const bin = join(tmp, "bin");
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
case "$1 $2" in
  "repo view") echo o/r ;;
  "api graphql")
    case " $* " in *" owner=o "*" name=r "*" n=7 "*) cat "$FAKE_ANSWER" ;; *) exit 1 ;; esac ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

test("show prints the issue as one object", () => {
  const answer = join(tmp, "answer.json");
  const url = (n: number): string => `https://github.com/o/r/issues/${n}`;
  const blocker = {
    number: 5,
    title: "First",
    url: url(5),
    state: "CLOSED",
    stateReason: "COMPLETED",
  };
  const issue = { number: 7, title: "Retries", url: url(7), state: "OPEN", stateReason: null };
  writeFileSync(
    answer,
    JSON.stringify({
      data: {
        repository: {
          issue: {
            ...issue,
            body: body(),
            labels: { nodes: [{ name: "planned" }] },
            blockedBy: { nodes: [blocker] },
          },
        },
      },
    }),
  );
  const shown = spawnSync("bash", [script, "show", "7"], {
    cwd: tmp,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      FAKE_ANSWER: answer,
    },
    encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(printed(shown)), {
    ...issue,
    labels: ["planned"],
    waitsOn: [{ ...blocker, merged: true }],
    startable: true,
    roadmap: { path: "docs/roadmap.md", entry: "Retry settings" },
    lint: [],
  });
});

test("show refuses an issue that is no number", () => {
  const refused = run(["show", "abc"]);
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, "");
  assert.match(refused.stderr, /the planned issue must be a number: abc/u);
});

test("anything but show <issue>, lint <file|-> and roadmap [<ref>] exits 1 with the usage on stderr", () => {
  for (const args of [
    [],
    ["1"],
    ["show"],
    ["show", "1", "2"],
    ["lint"],
    ["lint", "-", "x"],
    ["roadmap", "a", "b"],
    ...["show", "lint", "roadmap"].flatMap((name) => [[`--${name}`], [`--${name}`, "-"]]),
    ["--help", "x"],
    ["next"],
  ]) {
    const refused = run(args, body());
    assert.equal(refused.status, 1, args.join(" "));
    assert.equal(refused.stdout, "", args.join(" "));
    assert.match(refused.stderr, /^usage: planned-issue\.sh show <issue>/u, args.join(" "));
  }
});
