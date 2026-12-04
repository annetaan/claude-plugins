import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  bashReads,
  differencesOf,
  formatReads,
  keyOf,
  sessionReads,
  type Read,
  type SessionLog,
} from "./role-reads.ts";
import type { RoleSpec } from "./role-words-model.ts";

const SCRIPT = join(import.meta.dirname, "role-words.sh");
const S = "plugins/annetaan/skills";
const SH = "plugins/annetaan/shared";
const CHECKOUT = "/home/me/claude-plugins/plugins/annetaan";

const tmp = mkdtempSync(join(tmpdir(), "role-reads-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const tool = (name: string, input: Readonly<Record<string, unknown>>): unknown => ({
  type: "tool_use",
  name,
  input,
});
const assistant = (...blocks: readonly unknown[]): unknown => ({
  type: "assistant",
  message: { role: "assistant", content: blocks },
});
const typed = (skill: string): unknown => ({
  type: "user",
  message: {
    role: "user",
    content: `<command-message>${skill}</command-message>\n<command-name>/${skill}</command-name>`,
  },
});
const read = (path: string, more: Readonly<Record<string, number>> = {}): unknown =>
  assistant(tool("Read", { file_path: `${CHECKOUT}/${path}`, ...more }));
const bash = (command: string): unknown => assistant(tool("Bash", { command }));
const skill = (name: string): unknown => assistant(tool("Skill", { skill: name }));

const role = (spec: Partial<RoleSpec> & Pick<RoleSpec, "name" | "entry">): RoleSpec => ({
  always: [],
  may: [],
  notRead: [],
  alwaysCeiling: 0,
  ...spec,
});

const readsOf = (...lines: readonly unknown[]): readonly Read[] =>
  sessionReads({ path: "agent.jsonl", agentType: "t", lines: [] }, [
    { path: "agent.jsonl", agentType: "t", lines },
  ])[0]?.reads ?? [];

test("a Read call is a whole read, and its offset and limit are lines", () => {
  assert.deepEqual(
    readsOf(
      read("shared/a.md"),
      read("shared/b.md", { offset: 44, limit: 87 }),
      read("shared/c.md", { limit: 20 }),
      read("shared/d.md", { offset: 5 }),
      read("shared/b.md", { offset: 200, limit: 25 }),
      read("shared/e.ts"),
    ),
    [
      { path: `${SH}/a.md` },
      { path: `${SH}/b.md`, part: "lines 44-130; lines 200-224" },
      { path: `${SH}/c.md`, part: "lines 1-20" },
      { path: `${SH}/d.md`, part: "lines 5-" },
    ],
  );
  assert.deepEqual(readsOf(read("shared/a.md", { limit: 5 }), read("shared/a.md")), [
    { path: `${SH}/a.md` },
  ]);
});

test("cat is a whole read, sed -n a,bp and head are lines, tail, a pattern range and grep with context are the segment", () => {
  const a = `${CHECKOUT}/shared/a.md`;
  const b = `${CHECKOUT}/shared/b.md`;
  assert.deepEqual(bashReads(`cat ${a} '${b}'`), [{ path: `${SH}/a.md` }, { path: `${SH}/b.md` }]);
  assert.deepEqual(bashReads(`sed -n '10,40p' ${a}`), [
    { path: `${SH}/a.md`, part: "lines 10-40" },
  ]);
  assert.deepEqual(bashReads(`head -n 30 ${a} && head -5 ${b}; head ${CHECKOUT}/shared/c.md`), [
    { path: `${SH}/a.md`, part: "lines 1-30" },
    { path: `${SH}/b.md`, part: "lines 1-5" },
    { path: `${SH}/c.md`, part: "lines 1-10" },
  ]);
  assert.deepEqual(bashReads(`tail -n 20 ${a}`), [{ path: `${SH}/a.md`, part: "tail -n 20" }]);
  assert.deepEqual(bashReads(`sed -n '/^## One/,/^## Two/p' ${a}`), [
    { path: `${SH}/a.md`, part: "sed -n '/^## One/,/^## Two/p'" },
  ]);
  assert.deepEqual(bashReads(`awk '/^## A b/,/^## [^A]/' ${a} | head -3`), [
    { path: `${SH}/a.md`, part: "awk '/^## A b/,/^## [^A]/'" },
  ]);
  assert.deepEqual(bashReads(`grep -n "x|y" -A 40 ${a}`), [
    { path: `${SH}/a.md`, part: 'grep -n "x|y" -A 40' },
  ]);
  assert.deepEqual(bashReads(`grep -nB2 'x' ${a}\ncat ${b}`), [
    { path: `${SH}/a.md`, part: "grep -nB2 'x'" },
    { path: `${SH}/b.md` },
  ]);
  assert.deepEqual(bashReads(`cat > out.md <<'EOF'\ncat ${a}\nEOF\ncat ${b}`), [
    { path: `${SH}/b.md` },
  ]);
});

test("grep without context, git grep, wc, sed -i and a segment with > are no read", () => {
  const a = `${CHECKOUT}/shared/a.md`;
  for (const command of [
    `grep -n 'x' ${a}`,
    `git grep -n x -- ${a}`,
    `wc -w ${a}`,
    `sed -i '' 's/a/b/' ${a}`,
    `sed -n '5p' ${a}`,
    `cat ${a} > /tmp/copy.md`,
    `ls ${a}`,
    `test -f ${a}`,
  ]) {
    assert.deepEqual(bashReads(command), [], command);
  }
  assert.deepEqual(bashReads(`grep -n '->' ${a}; grep -A2 x ${a}`), [
    { path: `${SH}/a.md`, part: "grep -A2 x" },
  ]);
});

test("a path is keyed from skills/ or shared/ after an annetaan component, in a checkout, a worktree, a relative path and the plugin cache, and another plugin's skills/ is not", () => {
  assert.equal(
    keyOf("/home/me/claude-plugins/plugins/annetaan/shared/x.md"),
    "plugins/annetaan/shared/x.md",
  );
  assert.equal(
    keyOf("/home/me/claude-plugins/.claude/worktrees/run-1/plugins/annetaan/skills/w/SKILL.md"),
    "plugins/annetaan/skills/w/SKILL.md",
  );
  assert.equal(keyOf("plugins/annetaan/skills/w/roles/work.md"), `${S}/w/roles/work.md`);
  assert.equal(
    keyOf("/home/me/.claude/plugins/cache/annetaan/annetaan/1.2.3/shared/x.md"),
    "plugins/annetaan/shared/x.md",
  );
  assert.equal(
    keyOf("/home/me/claude-plugins/plugins/remote-launcher/skills/start/SKILL.md"),
    undefined,
  );
  assert.equal(keyOf("/home/me/claude-plugins/plugins/annetaan/scripts/flow.ts"), undefined);
  assert.equal(keyOf("/home/me/annetaan/a/b/shared/x.md"), undefined);
  assert.equal(keyOf("/home/me/claude-plugins/plugins/annetaan/skills/w/run.ts"), undefined);
});

const DESIGN = role({
  name: "design",
  entry: `${S}/w/roles/design.md`,
  always: [{ path: `${SH}/judgement.md`, sections: ["One"] }],
});
const WORK = role({ name: "work", entry: `${S}/w/roles/work.md` });
const STANDALONE = role({
  name: "w standalone",
  entry: `${S}/w/SKILL.md`,
  always: [{ path: `${S}/w/standalone.md` }, { path: `${S}/w/loop.md` }],
});
const FROM_PR = role({
  name: "w from-pr",
  entry: `${S}/w/SKILL.md`,
  always: [{ path: `${S}/w/from-pr.md` }],
});
const ROLES: readonly RoleSpec[] = [STANDALONE, FROM_PR, DESIGN, WORK];

const agent = (path: string, lines: readonly unknown[]): SessionLog => ({
  path,
  agentType: "annetaan:w-agent",
  description: `Do ${path}`,
  lines,
});

test("a sub-agent's role is the ROLES entry it read first, and none when no entry matches", () => {
  const sessions = sessionReads(
    { path: "main.jsonl", lines: [] },
    [
      agent("b.jsonl", [read("skills/w/roles/work.md"), read("skills/w/roles/design.md")]),
      agent("a.jsonl", [read("skills/w/roles/design.md")]),
      agent("c.jsonl", [read("skills/other/roles/split.md"), read("skills/w/roles/work.md")]),
      { path: "d.jsonl", lines: [] },
    ],
    ROLES,
  );
  assert.deepEqual(
    sessions.map(({ label, log, role: name }) => [label, log, name]),
    [
      ["annetaan:w-agent: Do a.jsonl", "a.jsonl", "design"],
      ["annetaan:w-agent: Do b.jsonl", "b.jsonl", "work"],
      ["annetaan:w-agent: Do c.jsonl", "c.jsonl", null],
      ["subagent", "d.jsonl", null],
    ],
  );
  assert.deepEqual(sessions[2]?.differences, []);
});

test("the main session splits at each annetaan skill start, by the Skill tool or a typed command, and drops reads before the first", () => {
  const sessions = sessionReads(
    {
      path: "main.jsonl",
      lines: [
        read("shared/before.md"),
        skill("annetaan:w"),
        read("skills/w/standalone.md"),
        skill("other:thing"),
        read("skills/w/loop.md"),
        typed("annetaan:cleanup"),
        read("shared/cleanup.md"),
        typed("remote-launcher:start"),
        {
          type: "user",
          message: {
            content: [{ type: "text", text: "<command-name>/annetaan:w</command-name>" }],
          },
        },
        {
          type: "user",
          message: {
            content: [
              { type: "tool_result", content: "<command-name>/annetaan:fake</command-name>" },
            ],
          },
        },
        {
          type: "api-request-blob",
          message: { role: "assistant", content: [tool("Skill", { skill: "annetaan:blob" })] },
        },
      ],
    },
    [],
    ROLES,
  );
  assert.deepEqual(
    sessions.map(({ label, role: name, reads }) => [label, name, reads.map(({ path }) => path)]),
    [
      ["main (annetaan:w)", "w standalone", [`${S}/w/standalone.md`, `${S}/w/loop.md`]],
      ["main (annetaan:cleanup)", null, [`${SH}/cleanup.md`]],
      ["main (annetaan:w)", null, []],
    ],
  );
});

test("a workflow segment is the candidate whose first always file it read first", () => {
  const roleOf = (...lines: readonly unknown[]): string | null | undefined =>
    sessionReads({ path: "main.jsonl", lines: [skill("annetaan:w"), ...lines] }, [], ROLES)[0]
      ?.role;
  assert.equal(roleOf(read("skills/w/from-pr.md"), read("skills/w/standalone.md")), "w from-pr");
  assert.equal(roleOf(read("skills/w/loop.md"), read("skills/w/standalone.md")), "w standalone");
  assert.equal(roleOf(read("skills/w/loop.md")), null);
  assert.equal(
    sessionReads(
      { path: "m", lines: [skill("annetaan:x"), read("skills/w/standalone.md")] },
      [],
      ROLES,
    )[0]?.role,
    null,
  );
});

test("the differences name unclassified, not-read, always-unread, always-partial and may-read", () => {
  const spec = role({
    name: "r",
    entry: `${S}/w/roles/r.md`,
    always: [
      { path: `${SH}/whole.md` },
      { path: `${SH}/part.md` },
      { path: `${SH}/sections.md`, sections: ["A"] },
      { path: `${SH}/gone.md` },
      { path: `${SH}/both.md`, sections: ["A"] },
    ],
    may: [
      { path: `${SH}/may.md` },
      { path: `${SH}/unused.md` },
      { path: `${SH}/both.md`, sections: ["B"] },
    ],
    notRead: [`${SH}/never.md`],
  });
  assert.deepEqual(
    differencesOf(spec, [
      { path: `${S}/w/roles/r.md` },
      { path: `${SH}/whole.md` },
      { path: `${SH}/part.md`, part: "lines 1-5" },
      { path: `${SH}/sections.md`, part: "lines 1-5" },
      { path: `${SH}/both.md`, part: "lines 1-5" },
      { path: `${SH}/may.md`, part: "lines 1-5" },
      { path: `${SH}/never.md` },
      { path: `${SH}/extra.md` },
    ]),
    [
      { kind: "unclassified", path: `${SH}/extra.md` },
      { kind: "not-read", path: `${SH}/never.md` },
      { kind: "always-unread", path: `${SH}/gone.md` },
      { kind: "always-partial", path: `${SH}/part.md` },
      { kind: "may-read", path: `${SH}/may.md` },
    ],
  );
  assert.equal(
    formatReads(
      sessionReads(
        { path: "main.jsonl", lines: [] },
        [agent("a.jsonl", [read("skills/w/roles/design.md")]), agent("b.jsonl", [])],
        ROLES,
      ),
    ),
    [
      "annetaan:w-agent: Do a.jsonl: design (a.jsonl)",
      "  reads:",
      `    ${S}/w/roles/design.md`,
      "  differences:",
      `    always-unread ${SH}/judgement.md`,
      "",
      "annetaan:w-agent: Do b.jsonl: no role in ROLES (b.jsonl)",
      "  reads: none",
      "",
    ].join("\n"),
  );
});

test("the script prints the reads and differences of a main session and its sub-agents", () => {
  const project = join(tmp, "project");
  const subagents = join(project, "session", "subagents");
  mkdirSync(subagents, { recursive: true });
  const jsonl = (lines: readonly unknown[]): string =>
    `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
  const main = join(project, "session.jsonl");
  writeFileSync(
    main,
    jsonl([
      skill("annetaan:workflow"),
      read("skills/workflow/standalone.md"),
      read("shared/stray.md"),
    ]),
  );
  writeFileSync(
    join(subagents, "agent-a1.jsonl"),
    jsonl([read("skills/workflow/roles/design.md"), bash(`cat ${CHECKOUT}/shared/judgement.md`)]),
  );
  writeFileSync(
    join(subagents, "agent-a1.meta.json"),
    JSON.stringify({ agentType: "annetaan:workflow-design", description: "Design it" }),
  );
  const result = spawnSync("bash", [SCRIPT, "--reads", main], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.match(
    result.stdout,
    new RegExp(
      `^main \\(annetaan:workflow\\): workflow standalone \\(${main}\\)\\n  reads:\\n    ${S}/workflow/standalone\\.md\\n    ${SH}/stray\\.md\\n  differences:\\n    unclassified ${SH}/stray\\.md\\n`,
    ),
  );
  assert.match(
    result.stdout,
    new RegExp(
      `\\n\\nannetaan:workflow-design: Design it: design \\(${join(subagents, "agent-a1.jsonl")}\\)\\n  reads:\\n    ${S}/workflow/roles/design\\.md\\n    ${SH}/judgement\\.md\\n`,
    ),
  );
  writeFileSync(join(tmp, "broken.jsonl"), "{}\nnot json\n");
  const broken = spawnSync("bash", [SCRIPT, "--reads", join(tmp, "broken.jsonl")], {
    encoding: "utf8",
  });
  assert.equal(broken.status, 1);
  assert.equal(broken.stderr, `error: ${join(tmp, "broken.jsonl")} has a line that is not JSON\n`);
  for (const args of [
    ["--reads"],
    ["--reads", "--json", "x.jsonl"],
    ["--check", "x.jsonl", "--reads"],
  ]) {
    const usage = spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8" });
    assert.equal(usage.status, 1);
    assert.equal(
      usage.stderr,
      "usage: bash tests/role-words.sh [--json|--check] [<root>] | --reads <session.jsonl>...\n",
    );
  }
});
