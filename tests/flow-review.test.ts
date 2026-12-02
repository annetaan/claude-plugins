import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  begun,
  captured,
  CMD,
  evidenceFile,
  FACT_KEYS,
  finding,
  FIXED,
  flow,
  flowJson,
  git,
  gives,
  lines,
  type Pair,
  passes,
  probe,
  read,
  RECORD_KEYS,
  refused,
  replyFile,
  report,
  roundFile,
  roundFromJudgement,
  scoped,
  script,
  seatFile,
  setup,
  STANDALONE,
  WALK,
  write,
  wt,
} from "./flow-fixtures.ts";

const hasLine = (path: string, line: string): boolean => lines(read(path)).includes(line);

const excerpt = (text: string, from: RegExp, to?: RegExp): string => {
  const all = lines(text);
  const start = all.findIndex((line) => from.test(line));
  if (start === -1) {
    return "";
  }
  const end = to === undefined ? -1 : all.findIndex((line, i) => i > start && to.test(line));
  return captured(all.slice(start, end === -1 ? undefined : end + 1).join("\n"));
};

const noSuchScope = (...args: readonly string[]): void => {
  const result = flow(...args);
  assert.notEqual(result.status, 0, `flow.sh ${args.join(" ")} exited 0`);
  assert.equal(
    captured(result.stdout + result.stderr),
    `flow: no such scope: ${args.at(-1) ?? ""}`,
  );
};

test("status reports round, cap, verdict and open for a scope", () => {
  setup();
  const R = join(begun(...STANDALONE, "--level", "high", "--source", "default"), "review");
  assert.deepEqual(Object.keys(flowJson("status", wt)), ["status", ...RECORD_KEYS, ...FACT_KEYS]);
  let d = scoped("task-1");
  assert.deepEqual(Object.keys(d), [
    "status",
    ...RECORD_KEYS,
    ...FACT_KEYS,
    "scope",
    "round",
    "cap",
    "verdict",
    "open",
    "seatFiles",
    "evidence",
  ]);
  assert.deepEqual(
    [d.scope, d.round, d.cap, d.verdict, d.open, d.seatFiles, d.evidence],
    ["task-1", 1, false, null, [], [], false],
  );
  assert.deepEqual(
    [d.start, d.level, d.source],
    [captured(git(wt, "rev-parse", "HEAD")), "high", "default"],
  );
  roundFile(
    join(R, "task-1-round-1.md"),
    "None.",
    `${captured(finding("R1.1"))}\n${captured(finding("R1.2"))}`,
    "changes-requested",
  );
  d = scoped("task-1");
  assert.deepEqual(
    [d.round, d.cap, d.verdict, d.open],
    [
      2,
      false,
      "changes-requested",
      [
        { id: "R1.1", stood: 0, reply: null },
        { id: "R1.2", stood: 0, reply: null },
      ],
    ],
  );
  replyFile(
    join(R, "task-1-round-1-reply.md"),
    `- R1.1 ${FIXED}`,
    "- R1.2 disagree: the value is meant to stay",
  );
  assert.deepEqual(scoped("task-1").open, [
    { id: "R1.1", stood: 0, reply: "fixed" },
    { id: "R1.2", stood: 0, reply: "disagree" },
  ]);
  roundFile(
    join(R, "task-1-round-2.md"),
    `- R1.1 resolved\n- R1.2 stands: ran: ${CMD}; saw: exit 1; the value has to go.`,
    "None.",
    "changes-requested",
  );
  d = scoped("task-1");
  assert.deepEqual(
    [d.round, d.verdict, d.open],
    [3, "changes-requested", [{ id: "R1.2", stood: 1, reply: null }]],
  );
  replyFile(join(R, "task-1-round-2-reply.md"), "- R1.2 disagree: the value is meant to stay");
  roundFile(
    join(R, "task-1-round-3.md"),
    `- R1.2 stands again: ran: ${CMD}; saw: exit 1; the value still has to go.`,
    "None.",
    "changes-requested",
  );
  d = scoped("task-1");
  assert.deepEqual([d.round, d.cap, d.open], [4, false, [{ id: "R1.2", stood: 2, reply: null }]]);
  for (const bad of ["task-x", "task-0", "review"]) {
    noSuchScope("status", wt, bad);
  }
  refused("status", wt, "task-1", "task-2");
  refused("status", "relative/wt", "task-1");
});

test("status reports seatFiles and evidence of the next round for a scope", () => {
  setup();
  const R = join(begun(...STANDALONE, "--level", "high", "--source", "default"), "review");
  const progressOf = (scope: string) => {
    const d = scoped(scope);
    return [d.round, d.seatFiles, d.evidence];
  };
  assert.deepEqual(progressOf("task-1"), [1, [], false]);
  evidenceFile(join(R, "task-1-evidence.md"));
  assert.deepEqual(progressOf("task-1"), [1, [], true]);
  seatFile(join(R, "task-1-round-1-b.md"), "none");
  assert.deepEqual(progressOf("task-1"), [1, ["b"], true]);
  seatFile(join(R, "task-1-round-1-a.md"), "one");
  assert.deepEqual(progressOf("task-1"), [1, ["a", "b"], true]);
  roundFile(join(R, "task-1-round-1.md"), "None.", captured(finding("R1.1")), "changes-requested");
  assert.deepEqual(progressOf("task-1"), [2, [], false]);
  evidenceFile(join(R, "task-1-round-1-evidence.md"));
  assert.deepEqual(progressOf("task-1"), [2, [], true]);
  seatFile(join(R, "task-1-round-2-a.md"), "none");
  assert.deepEqual(progressOf("task-1"), [2, ["a"], true]);
  assert.deepEqual(progressOf("integration"), [1, [], false]);
  seatFile(join(R, "integration-round-1-a.md"), "none", WALK);
  assert.deepEqual(progressOf("integration"), [1, ["a"], false]);
  assert.deepEqual(progressOf("merge"), [1, [], false]);
  evidenceFile(join(R, "merge-evidence.md"));
  assert.deepEqual(progressOf("merge"), [1, [], true]);
});

const rounds = (R: string, scope: string, from: number, to: number): void => {
  for (let r = from; r <= to; r += 1) {
    roundFile(
      join(R, `${scope}-round-${r}.md`),
      r === 1 ? "None." : `- R${r - 1}.1 resolved`,
      captured(finding(`R${r}.1`)),
      "changes-requested",
    );
  }
};

test("status counts the cap the same for task, integration and merge", () => {
  setup();
  const R = join(begun(...STANDALONE, "--level", "high", "--source", "default"), "review");
  for (const scope of ["task-1", "integration", "merge"]) {
    rounds(R, scope, 1, 4);
    let d = scoped(scope);
    assert.deepEqual([d.round, d.cap], [5, false], `${scope} cap after four rounds`);
    rounds(R, scope, 5, 5);
    d = scoped(scope);
    assert.deepEqual(
      [d.round, d.cap, d.verdict],
      [6, true, "changes-requested"],
      `${scope} cap after five rounds`,
    );
    rounds(R, scope, 6, 6);
    d = scoped(scope);
    assert.deepEqual([d.round, d.cap], [7, true], `${scope} cap after six rounds`);
    rmSync(join(R, `${scope}-round-6.md`));
    roundFile(join(R, `${scope}-round-5.md`), "- R4.1 resolved", "None.", "approve");
    d = scoped(scope);
    assert.deepEqual(
      [d.round, d.cap, d.verdict, d.open],
      [6, false, "approve", []],
      `${scope} cap when round 5 approves`,
    );
  }
  const d = scoped("task-2");
  assert.deepEqual([d.round, d.cap, d.verdict, d.open], [1, false, null, []]);
});

test("status refuses a bad scope before begin, and stops with no-run on a good one", () => {
  setup();
  assert.equal(flowJson("status", wt, "task-1").reason, "no-run");
  noSuchScope("status", wt, "task-x");
});

const ranLine = (seat: string, dir: string): string => `\`${script} run ${wt} ${seat} ${dir}\``;

const findingsFile = (path: string, ...pairs: readonly Pair[]): void => {
  const body = pairs
    .map(
      ([title, command], i) =>
        `### ${i + 1}. ${title}\n\nCommand: ${command}\nPrinted: exit 1\nRequired: the design holds\n\n`,
    )
    .join("");
  write(path, `# Seat\n\n## Findings\n\n${body === "" ? "None." : body}\n\n## Not run\n\nNone.\n`);
};

const verified = (scope: string) => flowJson("verify", wt, scope);

test("verify sorts the findings of both seats by the probe's exit", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  const fails = probe(
    "a",
    "fails",
    "printf '%s\\n' 'the value is two' 'last `tick`' '' '   '; exit 1",
  );
  const later = probe("a", "later", "echo fine");
  const other = probe("b", "other", "echo b sees it; exit 2");
  findingsFile(
    join(R, "task-1-round-1-a.md"),
    ["the value is two", ranLine("a", fails)],
    ["the value is fine", ranLine("a", later)],
  );
  findingsFile(join(R, "task-1-round-1-b.md"), ["b sees it", ranLine("b", other)]);
  passes(join(R, "task-1-round-1-a.md"), "seat");
  passes(join(R, "task-1-round-1-b.md"), "seat");
  let d = verified("task-1");
  assert.deepEqual(
    [d.status, d.scope, d.round, d.draft, d.dropouts, d.earlier],
    ["ok", "task-1", 1, `${W}/drafts/task-1-round-1.md`, [], []],
  );
  assert.deepEqual(
    d.new.map((f: { id: string; seat: string; number: number; title: string; exit: number }) => [
      f.id,
      f.seat,
      f.number,
      f.title,
      f.exit,
    ]),
    [
      ["R1.1", "a", 1, "the value is two", 1],
      ["R1.2", "b", 1, "b sees it", 2],
    ],
  );
  assert.deepEqual(
    [d.new[0].command, lines(d.new[0].output).at(-1)],
    [`${script} run ${wt} a ${fails}`, "   "],
  );
  assert.deepEqual(
    d.dropped.map(
      (f: { seat: string; number: number; title: string; command: string; why: string }) => [
        f.seat,
        f.number,
        f.title,
        f.command,
        f.why,
      ],
    ),
    [["a", 2, "the value is fine", `${script} run ${wt} a ${later}`, "exit-0"]],
  );
  const draft = join(W, "drafts/task-1-round-1.md");
  assert.equal(
    read(draft),
    `# task-1, round 1, draft

## Earlier findings

None.

## New findings

### R1.1 the value is two

Found by: a
Command: ${ranLine("a", fails)}
Printed: exit 1, \`\` last \`tick\` \`\`

### R1.2 b sees it

Found by: b
Command: ${ranLine("b", other)}
Printed: exit 2, \`b sees it\`

## Dropped

- a: 1, the command exited 0, so the failure did not show (finding 2)
- b: none
`,
  );
  writeFileSync(join(later, "run.sh"), "echo now it fails; exit 1\n");
  d = verified("task-1");
  assert.deepEqual(
    [
      ...d.new.map((f: { id: string; seat: string; number: number }) => [f.id, f.seat, f.number]),
      d.dropped,
    ],
    [["R1.1", "a", 1], ["R1.2", "a", 2], ["R1.3", "b", 1], []],
  );
  assert.ok(hasLine(draft, "### R1.3 b sees it"), "the second verify did not overwrite the draft");
  assert.ok(hasLine(draft, "- a: none"), "the second verify kept the old dropped line");
  roundFromJudgement("task-1");
});

const ids = (findings: readonly { id: string }[]) => findings.map((f) => f.id);

test("verify lists a seat with no file as a dropout", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  findingsFile(join(R, "task-1-round-1-a.md"), [
    "the value is two",
    ranLine("a", probe("a", "fails", "echo two; exit 1")),
  ]);
  let d = verified("task-1");
  assert.deepEqual([d.dropouts, ids(d.new), d.dropped], [["b"], ["R1.1"], []]);
  assert.ok(hasLine(join(W, "drafts/task-1-round-1.md"), "- b: no seat file"));
  roundFromJudgement("task-1");
  d = verified("merge");
  assert.deepEqual(
    [d.scope, d.round, d.draft, d.dropouts, d.new, d.dropped],
    ["merge", 1, `${W}/drafts/merge-round-1.md`, ["a", "b"], [], []],
  );
  const mergeDraft = join(W, "drafts/merge-round-1.md");
  assert.equal(
    lines(excerpt(read(mergeDraft), /^## New findings/, /^## Dropped/)).filter(
      (line) => line === "None.",
    ).length,
    1,
  );
  assert.ok(hasLine(mergeDraft, "- a: no seat file") && hasLine(mergeDraft, "- b: no seat file"));
});

test("verify at standard reads seat a alone", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "standard", "--source", "default");
  const R = join(W, "review");
  findingsFile(join(R, "task-1-round-1-a.md"), [
    "the value is two",
    ranLine("a", probe("a", "fails", "echo two; exit 1")),
  ]);
  const d = verified("task-1");
  assert.deepEqual([d.dropouts, ids(d.new), d.dropped], [[], ["R1.1"], []]);
  assert.equal(
    excerpt(read(join(W, "drafts/task-1-round-1.md")), /^## Dropped/),
    "## Dropped\n\n- a: none",
  );
  roundFromJudgement("task-1");
  assert.deepEqual(verified("merge").dropouts, ["a"]);
  assert.ok(
    !lines(read(join(W, "drafts/merge-round-1.md"))).some((line) => line.startsWith("- b:")),
    "the merge draft at standard names seat b",
  );
});

test("verify drops a command that cannot be run again", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  const empty = join(report, "seats/a/empty");
  mkdirSync(empty, { recursive: true });
  const bare = `${script} run ${wt} a ${probe("a", "bare", "exit 1")}`;
  findingsFile(
    join(R, "task-1-round-1-a.md"),
    ["no script", ranLine("a", empty)],
    ["no backticks", bare],
    ["it fails", ranLine("a", probe("a", "fails", "echo two; exit 1"))],
    ["no script again", ranLine("a", empty)],
  );
  const d = verified("task-1");
  assert.deepEqual(
    d.dropped.map((f: { number: number; command: string; why: string }) => [
      f.number,
      f.command,
      f.why,
    ]),
    [
      [1, `${script} run ${wt} a ${empty}`, "no-script"],
      [2, bare, "command"],
      [4, `${script} run ${wt} a ${empty}`, "no-script"],
    ],
  );
  assert.deepEqual(
    d.new.map((f: { id: string; number: number }) => [f.id, f.number]),
    [["R1.1", 3]],
  );
  assert.equal(
    excerpt(read(join(W, "drafts/task-1-round-1.md")), /^## Dropped/),
    "## Dropped\n\n- a: 2, the command could not be run again, no-script (findings 1, 4)\n- a: 1, the command could not be run again, command (finding 2)\n- b: no seat file",
  );
  roundFromJudgement("task-1");
});

test("verify marks earlier findings resolved, stands and stands again", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  const fixme = probe("a", "fixme", 'test "$(cat a)" = fixed || { echo "a is $(cat a)"; exit 1; }');
  const still = probe("a", "still", "echo still broken; exit 1");
  const meant = probe("a", "meant", "echo meant to be; exit 1");
  findingsFile(
    join(R, "task-1-round-1-a.md"),
    ["a is not fixed", ranLine("a", fixme)],
    ["still broken", ranLine("a", still)],
    ["meant to be", ranLine("a", meant)],
  );
  findingsFile(join(R, "task-1-round-1-b.md"));
  assert.deepEqual(ids(verified("task-1").new), ["R1.1", "R1.2", "R1.3"]);
  roundFromJudgement("task-1");
  evidenceFile(join(R, "task-1-round-1-evidence.md"));
  replyFile(
    join(R, "task-1-round-1-reply.md"),
    `- R1.1 ${FIXED}`,
    `- R1.2 ${FIXED}`,
    "- R1.3 disagree: the value is meant to stay",
  );
  write(join(wt, "a"), "fixed\n");
  findingsFile(join(R, "task-1-round-2-a.md"));
  findingsFile(join(R, "task-1-round-2-b.md"));
  let d = verified("task-1");
  assert.deepEqual(
    [
      d.round,
      d.earlier.map((f: { id: string; state: string; exit: number; reply: string }) => [
        f.id,
        f.state,
        f.exit,
        f.reply,
      ]),
      d.new,
    ],
    [
      2,
      [
        ["R1.1", "resolved", 0, "fixed"],
        ["R1.2", "stands", 1, "fixed"],
        ["R1.3", "stands", 1, "disagree"],
      ],
      [],
    ],
  );
  assert.equal(
    excerpt(read(join(W, "drafts/task-1-round-2.md")), /^## Earlier findings/, /^## New findings/),
    `## Earlier findings

- R1.1 resolved: ran: ${ranLine("a", fixme)}; saw: exit 0
- R1.2 stands: ran: ${ranLine("a", still)}; saw: exit 1, \`still broken\`
- R1.3 stands: ran: ${ranLine("a", meant)}; saw: exit 1, \`meant to be\`; reply: disagree

## New findings`,
  );
  roundFromJudgement("task-1");
  evidenceFile(join(R, "task-1-round-2-evidence.md"));
  replyFile(
    join(R, "task-1-round-2-reply.md"),
    `- R1.2 fixed: assumed: the value came from the cache; ran: ${CMD}; saw: exit 0`,
    "- R1.3 disagree: the value is meant to stay",
  );
  findingsFile(join(R, "task-1-round-3-a.md"));
  findingsFile(join(R, "task-1-round-3-b.md"));
  d = verified("task-1");
  assert.deepEqual(
    [
      d.round,
      d.earlier.map((f: { id: string; state: string; reply: string }) => [f.id, f.state, f.reply]),
    ],
    [
      3,
      [
        ["R1.2", "stands again", "fixed"],
        ["R1.3", "stands again", "disagree"],
      ],
    ],
  );
  assert.equal(
    excerpt(read(join(W, "drafts/task-1-round-3.md")), /^## Earlier findings/, /^## New findings/),
    `## Earlier findings

- R1.2 stands again: ran: ${ranLine("a", still)}; saw: exit 1, \`still broken\`
- R1.3 stands again: ran: ${ranLine("a", meant)}; saw: exit 1, \`meant to be\`; reply: disagree

## New findings`,
  );
  roundFromJudgement("task-1");
  passes(join(R, "task-1-round-1-reply.md"), "reply");
  passes(join(R, "task-1-round-2-reply.md"), "reply");
  replyFile(
    join(R, "task-1-round-3-reply.md"),
    "- R1.2 disagree: the value is meant to stay",
    "- R1.3 disagree: the value is meant to stay",
  );
  gives(join(R, "task-1-round-3-reply.md"), ["assumed"]);
  replyFile(
    join(R, "task-1-round-3-reply.md"),
    "- R1.2 disagree: assumed: both took the cache for the source; the value is meant to stay",
  );
  gives(join(R, "task-1-round-3-reply.md"), ["missing"]);
});

test("verify exits 1 when an earlier finding's probe is gone", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const R = join(W, "review");
  const gone = probe("a", "gone", "echo two; exit 1");
  findingsFile(join(R, "task-1-round-1-a.md"), ["the value is two", ranLine("a", gone)]);
  verified("task-1");
  roundFromJudgement("task-1");
  rmSync(gone, { recursive: true });
  const result = flow("verify", wt, "task-1");
  assert.equal(result.status, 1, result.stdout);
  assert.ok(result.stderr.startsWith("flow: R1."), result.stderr);
  assert.ok(
    !existsSync(join(W, "drafts/task-1-round-2.md")),
    "verify wrote a draft after an earlier probe was gone",
  );
});

test("verify refuses a bad scope before begin, and stops with no-run on a good one", () => {
  setup();
  const d = flowJson("verify", wt, "task-1");
  assert.deepEqual([d.status, d.reason], ["stop", "no-run"]);
  noSuchScope("verify", wt, "task-x");
  refused("verify", wt);
  refused("verify", wt, "task-1", "x");
  refused("verify", "relative/wt", "task-1");
});
