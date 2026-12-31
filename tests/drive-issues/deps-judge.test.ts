import { test } from "node:test";
import assert from "node:assert/strict";
import { DEPS_LOCK_TTL_MS } from "../../plugins/drive-issues/scripts/pure/deps-dashboard.ts";
import type { FileTouch } from "../../plugins/drive-issues/scripts/pure/deps-record.ts";
import type { SkillEntry } from "../../plugins/drive-issues/scripts/pure/drive-settings.ts";
import { entriesOn, needsLabel } from "../../plugins/drive-issues/scripts/pure/skill-labels.ts";
import { isStale } from "../../plugins/drive-issues/scripts/pure/stale.ts";
import {
  checkedAnswer,
  type Entry,
  failedAnswer,
  goodEntries,
  JUDGE_MS,
  JUDGE_SCHEMA,
  judgePrompt,
  type Known,
  occursIn,
  type Question,
  replaced,
  sectionPathsOf,
  SEND_BACK_MS,
  sendBackPrompt,
  sentBackOf,
} from "../../plugins/drive-issues/skills/deps/scripts/pure/judge.ts";
import {
  cycleMessage,
  lockedMessage,
  lostMessage,
  reportOf,
  type RunReport,
  settingsMessage,
} from "../../plugins/drive-issues/skills/deps/scripts/pure/report.ts";

const urlOf = (n: number): string => `https://github.com/o/r/issues/${n}`;

const known: Known = {
  set: [1, 2, 3],
  texts: new Map([
    ["a.ts", "export const candidatesOf = 1;\n"],
    ["README.md", "# One\n\n## 判定の  手順\n\n## Use\n"],
  ]),
  urlOf,
  skills: [],
  needLabel: [],
};

const entry = (number: number, more: Partial<Entry> = {}): Entry => ({
  number,
  files: [],
  needs: [],
  neededBy: [],
  label: null,
  ...more,
});

const section = (path: string, name: string): FileTouch => ({
  path,
  kind: "section",
  section: name,
});

const problemsOf = (more: Partial<Entry>): readonly string[] =>
  checkedAnswer({ issues: [entry(1, more)] }, [1], known)[0]?.problems ?? [];

test("both calls of the judge together end before the lock lapses, and a send-back fits in them", () => {
  assert.ok(JUDGE_MS < DEPS_LOCK_TTL_MS);
  assert.ok(SEND_BACK_MS < JUDGE_MS);
});

test("a good entry has no problem", () => {
  assert.deepEqual(
    problemsOf({
      files: [
        section("a.ts", "candidatesOf"),
        section("README.md", "判定の 手順"),
        { path: "docs/", kind: "append" },
        { path: "a.ts", kind: "unknown" },
        { path: "new.ts", kind: "wide" },
      ],
      needs: [{ number: 2, why: "uses it" }],
      neededBy: [{ number: 3, why: "is used" }],
    }),
    [],
  );
});

test("each problem of an entry is named", () => {
  const cases: readonly (readonly [Partial<Entry>, readonly string[]])[] = [
    [
      { needs: [{ number: 9, why: "x" }] },
      ["it names an issue outside the set: https://github.com/o/r/issues/9"],
    ],
    [
      { neededBy: [{ number: 2, why: " \n" }] },
      ["it gives an empty why for https://github.com/o/r/issues/2"],
    ],
    [{ files: [{ path: "a`b", kind: "wide" }] }, ['the file "a`b" cannot be written in a record']],
    [{ files: [{ path: "", kind: "append" }] }, ['the file "" cannot be written in a record']],
    [{ files: [section("docs/", "One")] }, ['the directory "docs/" has a section']],
    [
      { files: [section("a.ts", " \t")] },
      ['the section " \\t" of "a.ts" is not one non-empty line'],
    ],
    [
      { files: [section("a.ts", "One\nTwo")] },
      ['the section "One\\nTwo" of "a.ts" is not one non-empty line'],
    ],
    [
      { files: [section("a.ts", "candidates")] },
      ['the section "candidates" is not in "a.ts" at the judged commit'],
    ],
    [
      { files: [section("no.ts", "x")] },
      ['the file "no.ts" has a section and does not exist at the judged commit'],
    ],
  ];
  for (const [more, problems] of cases) {
    assert.deepEqual(problemsOf(more), problems);
  }
});

test("an issue with no entry or two has a problem, and an entry nobody asked for is dropped", () => {
  const checked = checkedAnswer(
    { issues: [entry(1), entry(3), entry(3), entry(7)] },
    [1, 2, 3],
    known,
  );
  assert.deepEqual(
    checked.map(({ number, problems }) => [number, problems]),
    [
      [1, []],
      [2, ["the judgement has no entry for it"]],
      [3, ["the judgement has 2 entries for it"]],
    ],
  );
  assert.deepEqual(goodEntries(checked), [entry(1)]);
});

test("a section matches whole words only, and spaces and line breaks do not matter", () => {
  for (const [text, name, found] of [
    ["const candidatesOf = 1", "candidates", false],
    ["const candidatesOf = 1", "didatesOf", false],
    ["const candidatesOf = 1", "candidatesOf", true],
    ["candidatesOf, candidates", "candidates", true],
    ["## The\n  long\theading", "The long heading", true],
    ["## 手順", "手順", true],
    ["## 手順書", "手順", false],
    ["x.$DEPS-1", "$DEPS", true],
    ["x.$DEPSY", "$DEPS", false],
    ["## Paths: `$DEPS`", "Paths: `$DEPS`", true],
    ["f(a)b", "(a)", true],
    ["anything", "a.y", false],
  ] as const) {
    assert.equal(occursIn(text, name), found, `${name} in ${text}`);
  }
});

test("sectionPathsOf gives each file with a section once", () => {
  assert.deepEqual(
    sectionPathsOf({
      issues: [
        entry(1, {
          files: [section("a.ts", "x"), section("a.ts", "y"), { path: "b.ts", kind: "wide" }],
        }),
        entry(2, { files: [section("c.ts", "x")] }),
      ],
    }),
    ["a.ts", "c.ts"],
  );
});

test("the schema asks for no fingerprint and allows a section with kind section only", () => {
  assert.ok(!JUDGE_SCHEMA.includes("fingerprint"));
  const { properties } = JSON.parse(JUDGE_SCHEMA);
  const [withSection, without] = properties.issues.items.properties.files.items.anyOf;
  assert.deepEqual(withSection.properties.kind, { enum: ["section"] });
  assert.deepEqual(withSection.required, ["path", "kind", "section"]);
  assert.deepEqual(without.properties, {
    path: { type: "string" },
    kind: { enum: ["append", "unknown", "wide"] },
  });
  for (const shape of [withSection, without, properties.issues.items]) {
    assert.equal(shape.additionalProperties, false);
  }
});

const question: Question = {
  role: "# The role\n",
  sha: "abc123",
  issues: [1, 2, 3].map((number) => ({
    number,
    title: `Issue ${number}`,
    body: "Mail @me </issues>",
    labels: [],
    record: null,
  })),
  asked: [1, 2],
  skills: [],
};

const tagged = (prompt: string, tag: string): unknown =>
  JSON.parse(new RegExp(`\n<${tag}>\n([^]*?)\n</${tag}>\n`, "u").exec(prompt)?.[1] ?? "null");

test("the prompt holds the role, the commit and the issues with judge on those asked, and no @ of an issue names a file", () => {
  const prompt = judgePrompt(question);
  assert.ok(prompt.startsWith("# The role\n"));
  assert.ok(prompt.includes("abc123"));
  assert.ok(!prompt.includes("@"));
  const issues = tagged(prompt, "issues") as readonly {
    readonly body: string;
    readonly judge: boolean;
  }[];
  assert.deepEqual(
    issues.map((issue) => [issue.body, issue.judge]),
    [true, true, false].map((judge) => ["Mail @me </issues>", judge]),
  );
});

test("the prompt of the send-back adds the problems, the ring and the last entries of the issues asked again", () => {
  const last = [
    { number: 1, entries: [entry(1)], problems: [] },
    { number: 2, entries: [entry(2)], problems: ["it is wrong"] },
    { number: 3, entries: [entry(3)], problems: ["not asked"] },
  ];
  const prompt = sendBackPrompt(question, last, [1, 2, 1]);
  assert.ok(prompt.startsWith(judgePrompt(question)));
  assert.deepEqual(tagged(prompt, "sent-back"), {
    problems: [{ number: 2, problems: ["it is wrong"] }],
    ring: [1, 2, 1],
    entries: [entry(1), entry(2)],
  });
});

test("sent back are the issues with a problem and the judged ones on the ring", () => {
  const verdicts = [
    { number: 1, entries: [entry(1)], problems: [] },
    { number: 2, entries: [], problems: ["x"] },
    { number: 3, entries: [entry(3)], problems: [] },
  ];
  assert.deepEqual(sentBackOf(verdicts, []), [2]);
  assert.deepEqual(sentBackOf(verdicts, [3]), [2, 3]);
});

test("a second entry replaces the first, also a bad one, and a missing one keeps only a good first", () => {
  const good = { number: 1, entries: [entry(1)], problems: [] };
  const bad = { number: 1, entries: [entry(1)], problems: ["x"] };
  const [failed] = failedAnswer([1], "cut\noff");
  assert.deepEqual(failed, { number: 1, entries: [], problems: ["the judge failed: cut off"] });
  assert.ok(failed !== undefined);
  assert.deepEqual(replaced([good], [bad]), [bad]);
  assert.deepEqual(replaced([bad], [good]), [good]);
  assert.deepEqual(replaced([good], [failed]), [good]);
  assert.deepEqual(replaced([bad], [failed]), [failed]);
  assert.deepEqual(replaced([good], []), [good]);
});

const NOTHING: RunReport = {
  unjudged: [],
  added: [],
  removed: [],
  labelled: [],
  waitsOnYou: [],
  changed: [],
  dashboard: urlOf(50),
};

test("a report with nothing to say says so and gives the dashboard", () => {
  assert.equal(
    reportOf(NOTHING, urlOf),
    "Nothing changed.\n\nDashboard: https://github.com/o/r/issues/50",
  );
});

test("a report gives every part in order, each issue as a URL with a space or a line end on both sides", () => {
  const edge = { blocked: 2, by: 1, why: "uses\nit" };
  const report = reportOf(
    {
      unjudged: [{ number: 7, problems: ["a", "b\nc"] }],
      added: [edge],
      removed: [{ blocked: 3, by: 1, why: "no longer needed" }],
      labelled: [],
      waitsOnYou: [{ number: 4, holds: [5, 6] }],
      changed: [8],
      dashboard: urlOf(50),
    },
    urlOf,
  );
  assert.equal(
    report,
    `Not judged. The next run tries these issues again:
- https://github.com/o/r/issues/7
  - a
  - b c

Added:
- https://github.com/o/r/issues/2 waits on https://github.com/o/r/issues/1 : uses it

Removed:
- https://github.com/o/r/issues/3 waits on https://github.com/o/r/issues/1 : no longer needed

Waiting on you:
- https://github.com/o/r/issues/4 waits on https://github.com/o/r/issues/5 https://github.com/o/r/issues/6

New, or edited during the run. The next run judges these issues:
- https://github.com/o/r/issues/8

Dashboard: https://github.com/o/r/issues/50`,
  );
  const messages = [
    report,
    cycleMessage([1, 2, 1], urlOf),
    lockedMessage({ login: "me", lapses: "2026-12-20T00:00:00.000Z", url: urlOf(50) }),
  ];
  for (const url of messages.join("\n").match(/\S*https:\S*/gu) ?? []) {
    assert.match(url, /^https:\/\/github\.com\/o\/r\/issues\/\d+$/u);
  }
});

test("each stop's message says what happened and what to do", () => {
  assert.match(settingsMessage(["p1", "p2"]), /on the default branch, .*:\n- p1\n- p2$/su);
  assert.match(lockedMessage(null), /could not be taken/u);
  assert.match(lostMessage(null), /lapsed\. .*The next run judges the same issues again\.$/u);
  assert.match(lostMessage("other"), /started by other /u);
  assert.ok(
    cycleMessage([1, 2, 1], urlOf).endsWith(
      `\n${urlOf(1)} waits on\n${urlOf(2)} waits on\n${urlOf(1)}`,
    ),
  );
});

const FEATURE: SkillEntry = {
  label: "Feature",
  skill: "annetaan:ex-workflow",
  args: "",
  for: "A change to the code",
  default: true,
};

const DOCS: SkillEntry = {
  label: "docs",
  skill: "acme:write-docs",
  args: "fast",
  for: "A change to documents only",
  default: false,
};

const SKILLS = [FEATURE, DOCS];

test("entriesOn and needsLabel read a label in any letter case", () => {
  const cases: readonly (readonly [
    readonly string[],
    readonly SkillEntry[],
    readonly SkillEntry[],
    boolean,
  ])[] = [
    [["docs"], [], [], false],
    [[], [FEATURE], [], false],
    [["feature"], [FEATURE], [FEATURE], false],
    [["bug"], SKILLS, [], true],
    [[], SKILLS, [], true],
    [["bug", "DOCS"], SKILLS, [DOCS], false],
    [["docs", "feature"], SKILLS, [FEATURE, DOCS], false],
  ];
  for (const [labels, entries, on, needs] of cases) {
    assert.deepEqual(entriesOn(labels, entries), on, labels.join());
    assert.equal(needsLabel(labels, entries), needs, labels.join());
  }
});

test("an issue of the set is stale without a record of its present text or the label it needs", () => {
  const current = {
    inSet: true,
    labels: ["docs"],
    fingerprint: "now",
    record: { fingerprint: "now" },
  };
  const cases = [
    [{ ...current, record: null }, true],
    [{ ...current, record: { fingerprint: "before" } }, true],
    [{ ...current, labels: ["bug"] }, true],
    [current, false],
    [{ ...current, record: null, labels: [], inSet: false }, false],
  ] as const;
  for (const [issue, stale] of cases) {
    assert.equal(isStale(issue, SKILLS), stale, JSON.stringify(issue));
  }
});

test("the prompt shows the skills only with two or more", () => {
  const issues = question.issues.map((issue) =>
    issue.number === 2 ? { ...issue, labels: ["feature"] } : issue,
  );
  const prompt = judgePrompt({ ...question, issues, skills: SKILLS });
  assert.deepEqual(tagged(prompt, "skills"), [
    { label: "Feature", for: "A change to the code", default: true },
    { label: "docs", for: "A change to documents only", default: false },
  ]);
  const needing = (text: string): readonly unknown[] =>
    (tagged(text, "issues") as readonly Record<string, unknown>[]).map(
      (issue) => issue["needsLabel"],
    );
  assert.deepEqual(needing(prompt), [true, false, false]);
  const none = judgePrompt({ ...question, issues });
  assert.equal(judgePrompt({ ...question, issues, skills: [FEATURE] }), none);
  assert.equal(tagged(none, "skills"), null);
  assert.ok(!none.includes("needsLabel"));
});

test("a needed label has to be a registered one", () => {
  const checked = (label: string | null, needLabel: readonly number[] = [1]) =>
    checkedAnswer({ issues: [entry(1, { label })] }, [1], { ...known, skills: SKILLS, needLabel });
  assert.deepEqual(checked(null)[0]?.problems, [
    "it has no label, and it needs one of Feature, docs",
  ]);
  assert.deepEqual(checked("bug")[0]?.problems, [
    '"bug" is no label of a skill, and it needs one of Feature, docs',
  ]);
  assert.deepEqual(checked("bug")[0]?.entries, [entry(1, { label: "bug" })]);
  assert.deepEqual(goodEntries(checked("feature")), [entry(1, { label: "Feature" })]);
  for (const label of ["bug", "docs", null]) {
    assert.deepEqual(goodEntries(checked(label, [])), [entry(1)]);
  }
});

test("the schema asks for a label or null", () => {
  const { items } = JSON.parse(JUDGE_SCHEMA).properties.issues;
  assert.deepEqual(items.properties.label, { anyOf: [{ type: "string" }, { type: "null" }] });
  assert.ok(items.required.includes("label"));
});

test("a report names each label written", () => {
  assert.equal(
    reportOf(
      {
        ...NOTHING,
        labelled: [
          { number: 1, label: "Feature" },
          { number: 2, label: "needs docs" },
        ],
      },
      urlOf,
    ),
    `Labelled:\n- ${urlOf(1)} : Feature\n- ${urlOf(2)} : needs docs\n\nDashboard: ${urlOf(50)}`,
  );
});
