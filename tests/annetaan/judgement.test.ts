import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROLES, sectionText } from "../../tools/role-words-model.ts";
import { splitLines } from "../../tools/skill-roots.ts";

const ROOT = join(import.meta.dirname, "../..");
const JUDGEMENT = "plugins/annetaan/shared/judgement.md";
const PREAMBLE = "Reading this file";

const JUDGEMENT_LISTS: ReadonlyMap<string, string> = new Map([
  ["design", "For design"],
  ["implementation", "For implementation"],
  ["seat", "For review"],
  ["issue planner", "For design"],
]);

const repeated = (values: readonly string[]): readonly string[] => [
  ...new Set(values.filter((value, index) => values.indexOf(value) !== index)),
];

const sectionsOf = (judgement: string): readonly string[] =>
  splitLines(judgement).flatMap(({ line, fenced }) =>
    !fenced && line.startsWith("## ") ? [line.slice("## ".length)] : [],
  );

const listed = (judgement: string, list: string): readonly string[] =>
  [...(sectionText(judgement, list) ?? "").matchAll(/^- \*\*([^*\n]+)\*\*:/gm)].map(
    (m) => m[1] ?? "",
  );

const pointersIn = (judgement: string, section: string): ReadonlySet<string> =>
  new Set(
    [...(sectionText(judgement, section) ?? "").matchAll(/\*\*([^*\n]+)\*\*/g)]
      .map((m) => m[1] ?? "")
      .filter((target) => target !== section),
  );

const judgementFindings = (
  judgement: string,
  roleTexts: ReadonlyMap<string, readonly string[]>,
): readonly string[] => {
  const headings = sectionsOf(judgement);
  const lists = headings.filter((heading) => heading.startsWith("For "));
  const sections = headings.filter(
    (heading) => heading !== PREAMBLE && !heading.startsWith("For "),
  );
  const known = [...roleTexts.keys()];
  const entries = known.map((list) => ({ list, names: listed(judgement, list) }));
  const named = new Set(entries.flatMap(({ names }) => names));

  return [
    ...(lists.join("\n") === known.join("\n") ? [] : [`the lists are ${lists.join(", ")}`]),
    ...(headings.includes(PREAMBLE) ? [] : [`no section ${PREAMBLE}`]),
    ...repeated(sections).map((section) => `${section} stands twice`),
    ...sections
      .filter((section) => !named.has(section))
      .map((section) => `${section} is in no list`),
    ...entries.flatMap(({ list, names }) => [
      ...(names.length === 0 ? [`${list} names nothing`] : []),
      ...names.flatMap((entry) => {
        if (!sections.includes(entry)) {
          return [`${list} names ${entry}, which is no section`];
        }
        const cited =
          (roleTexts.get(list) ?? []).some((text) => text.includes(`**${entry}**`)) ||
          names.some((other) => other !== entry && pointersIn(judgement, other).has(entry));
        return [
          ...(cited ? [] : [`${list} names ${entry}, which nothing it covers cites`]),
          ...[...pointersIn(judgement, entry)]
            .filter((target) => sections.includes(target) && !names.includes(target))
            .map((target) => `${list} names ${entry}, which points at ${target}, not in the list`),
        ];
      }),
    ]),
  ];
};

const entryOf = (role: string): string => {
  const spec = ROLES.find(({ name }) => name === role);
  assert.ok(spec !== undefined, role);
  return spec.entry;
};

const textOf = (path: string): string => readFileSync(join(ROOT, path), "utf8");

const PLANTED = [
  "# Judgement",
  "",
  "## Reading this file",
  "",
  "Read **Cause** and your list.",
  "",
  "## For design",
  "",
  "- **Forks**: every fork",
  "- **Cause**: the fix",
  "",
  "## For review",
  "",
  "- **Cause**: every finding",
  "",
  "## Forks",
  "",
  "**Settle it** at the cause (**Cause**), as **Forks** says.",
  "",
  "## Cause",
  "",
  "**Cause** is where the fix sits.",
  "",
].join("\n");

const PLANTED_ROLES: ReadonlyMap<string, readonly string[]> = new Map([
  ["For design", ["Nothing cited here.", "Settle each fork (**Forks**)."]],
  ["For review", ["Look for the cause (**Cause**)."]],
]);

const plant = (from: string, to: string): readonly string[] => {
  assert.equal(PLANTED.split(from).length, 2, `${from} does not stand once in the planted text`);
  return judgementFindings(PLANTED.replace(from, to), PLANTED_ROLES);
};

test("the lists of judgement.md, its sections and the role files agree", () => {
  const roleTexts = new Map(
    [...new Set(JUDGEMENT_LISTS.values())].map((list) => [
      list,
      [...JUDGEMENT_LISTS].filter(([, of]) => of === list).map(([role]) => textOf(entryOf(role))),
    ]),
  );
  assert.deepEqual(judgementFindings(textOf(JUDGEMENT), roleTexts), []);
});

test("a judgement text whose lists, sections and role files agree gives no finding", () => {
  assert.deepEqual(judgementFindings(PLANTED, PLANTED_ROLES), []);
});

test("a heading of an unknown list is a finding", () => {
  assert.deepEqual(plant("## Forks\n", "## For nobody\n\n## Forks\n"), [
    "the lists are For design, For review, For nobody",
  ]);
});

test("a missing Reading this file is a finding", () => {
  assert.deepEqual(plant("## Reading this file\n", ""), ["no section Reading this file"]);
});

test("a section that stands twice is a finding", () => {
  assert.deepEqual(plant("## Cause\n", "## Cause\n\n## Cause\n"), ["Cause stands twice"]);
});

test("a section in no list is a finding", () => {
  assert.deepEqual(plant("## Cause\n", "## Stray\n\n## Cause\n"), ["Stray is in no list"]);
});

test("an entry that names no section is a finding", () => {
  assert.deepEqual(plant("- **Forks**: every fork\n", "- **Forks**: every fork\n- **Gone**: x\n"), [
    "For design names Gone, which is no section",
  ]);
});

test("a list with no entry is a finding", () => {
  assert.deepEqual(plant("- **Cause**: every finding\n", ""), ["For review names nothing"]);
});

test("an entry that no role file and no other section of its list cites is a finding", () => {
  assert.deepEqual(plant("at the cause (**Cause**)", "at the cause"), [
    "For design names Cause, which nothing it covers cites",
  ]);
});

test("an entry that points at a section its list leaves out is a finding", () => {
  assert.deepEqual(plant("where the fix sits", "where the fix sits (**Forks**)"), [
    "For review names Cause, which points at Forks, not in the list",
  ]);
});

test("each role with a list in judgement.md always reads only that list and the sections it names", () => {
  for (const [role, list] of JUDGEMENT_LISTS) {
    const spec = ROLES.find(({ name }) => name === role);
    assert.deepEqual(
      spec?.always.filter(({ path }) => path === JUDGEMENT).map(({ sections }) => sections),
      [[PREAMBLE, list, ...listed(textOf(JUDGEMENT), list)]],
      role,
    );
  }
});

test("each role with a list in judgement.md names that list in its role file", () => {
  for (const [role, list] of JUDGEMENT_LISTS) {
    const entry = entryOf(role);
    assert.match(
      textOf(entry).replace(/\s+/g, " "),
      new RegExp(
        `read \\*\\*Reading this file\\*\\* and \\*\\*${list}\\*\\* in \`[^\`]*shared/judgement\\.md\``,
      ),
      `${entry} names no ${list} list of judgement.md`,
    );
  }
});
