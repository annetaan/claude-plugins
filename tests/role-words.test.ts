import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import {
  ROLES,
  checkRoles,
  formatFindings,
  formatTable,
  measureRoles,
  sectionText,
  wordCount,
  type Ceilings,
  type Finding,
  type RoleReport,
  type RoleSpec,
} from "./role-words-model.ts";

const ROOT = join(import.meta.dirname, "..");
const CEILINGS = JSON.parse(
  readFileSync(join(import.meta.dirname, "role-ceilings.json"), "utf8"),
) as Ceilings;
const SCRIPT = join(import.meta.dirname, "role-words.sh");
const PLUGIN = "plugins/annetaan";
const S = `${PLUGIN}/skills`;
const SH = `${PLUGIN}/shared`;

const tmp = mkdtempSync(join(tmpdir(), "role-words-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const GUIDE = [
  "# Guide",
  "",
  "Intro words.",
  "",
  "## `Part`  one",
  "",
  "Part words. See `shared/part.md`.",
  "",
  "### Deeper",
  "",
  "Deeper words.",
  "",
  "## Other",
  "",
  "Other words point at `shared/outside.md`.",
  "",
  "```",
  "## Fenced",
  "```",
].join("\n");

const TREE: ReadonlyMap<string, string> = new Map([
  [`${S}/one/SKILL.md`, "# One"],
  [
    `${S}/one/roles/worker.md`,
    "Read `shared/rules.md` and `<plugin>/skills/one/guide.md`, and `shared/notes.md` when asked. Never `shared/other.md`. The [prompt](../prompts/worker.md).",
  ],
  [`${S}/one/guide.md`, GUIDE],
  [`${S}/one/prompts/worker.md`, "prompt words"],
  [`${SH}/rules.md`, "Rules point at `deep.md`."],
  [`${SH}/deep.md`, "deep words here"],
  [`${SH}/notes.md`, "notes"],
  [`${SH}/other.md`, "other"],
  [`${SH}/part.md`, "part"],
  [`${SH}/outside.md`, "outside"],
]);

const WORKER: RoleSpec = {
  name: "worker",
  entry: `${S}/one/roles/worker.md`,
  always: [{ path: `${SH}/rules.md` }, { path: `${S}/one/guide.md`, sections: ["Part one"] }],
  may: [{ path: `${SH}/notes.md` }, { path: `${SH}/deep.md` }, { path: `${SH}/part.md` }],
  notRead: [`${SH}/other.md`],
};

const linesOf = (findings: readonly Finding[]): readonly string[] =>
  findings.map((finding) => {
    switch (finding.kind) {
      case "over-ceiling":
        return [finding.kind, finding.words, finding.ceiling].join(" | ");
      case "missing-ceiling":
      case "unknown-ceiling":
        return [finding.kind, finding.role].join(" | ");
      default:
        return [finding.kind, finding.path, finding.section ?? "", finding.from ?? ""].join(" | ");
    }
  });

const findingsOf = (
  tree: ReadonlyMap<string, string>,
  spec: RoleSpec,
  ceiling = 100,
): readonly string[] => linesOf(checkRoles(tree, { [spec.name]: ceiling }, [spec]));

const check = (spec: Partial<RoleSpec>, ceiling = 27): readonly string[] =>
  findingsOf(TREE, { ...WORKER, ...spec }, ceiling);

test("wordCount counts whitespace-separated tokens as wc -w does", () => {
  assert.equal(wordCount(""), 0);
  assert.equal(wordCount("  \n\t "), 0);
  assert.equal(wordCount("one"), 1);
  assert.equal(wordCount(" one  two\nthree\tfour `five` "), 5);
});

test("sectionText runs from the heading to the next heading of its level or higher", () => {
  assert.equal(
    sectionText(GUIDE, "Part one"),
    "## `Part`  one\n\nPart words. See `shared/part.md`.\n\n### Deeper\n\nDeeper words.\n",
  );
  assert.equal(sectionText(GUIDE, "Deeper"), "### Deeper\n\nDeeper words.\n");
  assert.equal(sectionText(GUIDE, "`Other`"), GUIDE.slice(GUIDE.indexOf("## Other")));
  assert.equal(sectionText(GUIDE, "Fenced"), null);
  assert.equal(sectionText(GUIDE, "Nothing"), null);
});

test("checkRoles passes a role whose every reference is classified", () => {
  assert.deepEqual(check({}), []);
});

test("checkRoles names an unclassified reference in the entry", () => {
  assert.deepEqual(check({ may: WORKER.may.filter(({ path }) => path !== `${SH}/notes.md`) }), [
    `unclassified | ${SH}/notes.md |  | ${S}/one/roles/worker.md`,
  ]);
});

test("checkRoles names an unclassified reference one level deeper, inside shared", () => {
  assert.deepEqual(check({ may: WORKER.may.filter(({ path }) => path !== `${SH}/deep.md`) }), [
    `unclassified | ${SH}/deep.md |  | ${SH}/rules.md`,
  ]);
});

test("checkRoles follows references only inside the sections a role reads", () => {
  assert.deepEqual(check({ may: WORKER.may.filter(({ path }) => path !== `${SH}/part.md`) }), [
    `unclassified | ${SH}/part.md |  | ${S}/one/guide.md`,
  ]);
  assert.deepEqual(check({ notRead: [...WORKER.notRead, `${SH}/outside.md`] }), [
    `stale | ${SH}/outside.md |  | `,
  ]);
});

test("checkRoles names a missing file and a missing section", () => {
  assert.deepEqual(check({ may: [...WORKER.may, { path: `${SH}/gone.md` }] }), [
    `missing-file | ${SH}/gone.md |  | `,
  ]);
  assert.deepEqual(check({ entry: `${S}/one/roles/gone.md` }), [
    `missing-file | ${S}/one/roles/gone.md |  | `,
    `stale | ${SH}/rules.md |  | `,
    `stale | ${S}/one/guide.md |  | `,
    `stale | ${SH}/notes.md |  | `,
    `stale | ${SH}/other.md |  | `,
  ]);
  assert.deepEqual(
    check({
      always: [
        { path: `${SH}/rules.md` },
        { path: `${S}/one/guide.md`, sections: ["Part one", "Fenced"] },
      ],
    }),
    [`missing-section | ${S}/one/guide.md | Fenced | `],
  );
  assert.deepEqual(
    check({ always: [{ path: `${SH}/rules.md` }, { path: `${S}/one/guide.md`, sections: [] }] }),
    [`missing-section | ${S}/one/guide.md |  | `, `stale | ${SH}/part.md |  | `],
  );
});

test("checkRoles names every kind of duplicate", () => {
  assert.deepEqual(check({ notRead: [...WORKER.notRead, WORKER.entry] }), [
    `duplicate | ${WORKER.entry} |  | `,
  ]);
  assert.deepEqual(check({ notRead: [...WORKER.notRead, `${SH}/notes.md`, `${SH}/other.md`] }), [
    `duplicate | ${SH}/notes.md |  | `,
    `duplicate | ${SH}/other.md |  | `,
  ]);
  assert.deepEqual(check({ may: [...WORKER.may, { path: `${SH}/rules.md` }] }), [
    `duplicate | ${SH}/rules.md |  | `,
  ]);
  assert.deepEqual(
    check({ may: [...WORKER.may, { path: `${S}/one/guide.md`, sections: ["Part one"] }] }),
    [`duplicate | ${S}/one/guide.md | Part one | `],
  );
  assert.deepEqual(
    check({
      may: [...WORKER.may, { path: `${S}/one/guide.md`, sections: ["Other"] }],
      notRead: [...WORKER.notRead, `${SH}/outside.md`],
    }),
    [],
  );
});

test("checkRoles names a role whose entry and always words exceed its ceiling", () => {
  assert.deepEqual(check({}, 26), ["over-ceiling | 27 | 26"]);
});

test("checkRoles passes a role whose always words are at or under its ceiling", () => {
  assert.deepEqual(check({}, 27), []);
  assert.deepEqual(check({}, 28), []);
});

test("checkRoles leaves may words out of the ceiling", () => {
  const tree = new Map([...TREE, [`${SH}/notes.md`, "notes ".repeat(100)]]);
  assert.deepEqual(findingsOf(tree, WORKER, 27), []);
});

test("checkRoles names no ceiling when the entry or an always target is missing", () => {
  assert.deepEqual(check({ entry: `${S}/one/roles/gone.md` }, 0), [
    `missing-file | ${S}/one/roles/gone.md |  | `,
    `stale | ${SH}/rules.md |  | `,
    `stale | ${S}/one/guide.md |  | `,
    `stale | ${SH}/notes.md |  | `,
    `stale | ${SH}/other.md |  | `,
  ]);
  assert.deepEqual(check({ always: [...WORKER.always, { path: `${SH}/gone.md` }] }, 0), [
    `missing-file | ${SH}/gone.md |  | `,
  ]);
  assert.deepEqual(
    check(
      {
        always: [
          { path: `${SH}/rules.md` },
          { path: `${S}/one/guide.md`, sections: ["Part one", "Fenced"] },
        ],
      },
      0,
    ),
    [`missing-section | ${S}/one/guide.md | Fenced | `],
  );
});

test("checkRoles names a role with no ceiling and a ceiling for a role it does not have", () => {
  assert.deepEqual(linesOf(checkRoles(TREE, { gone: 5 }, [WORKER])), [
    "missing-ceiling | worker",
    "unknown-ceiling | gone",
  ]);
  assert.deepEqual(linesOf(checkRoles(TREE, { worker: 27 }, [WORKER])), []);
});

test("checkRoles resolves a file named as another skill's", () => {
  const tree = new Map([
    [`${S}/two/SKILL.md`, "# Two"],
    [`${S}/two/steps/issue.md`, "issue step"],
    [`${SH}/entry.md`, "The issue step runs them (`two`'s `steps/issue.md`)."],
  ]);
  const spec: RoleSpec = {
    name: "r",
    entry: `${SH}/entry.md`,
    always: [],
    may: [],
    notRead: [],
  };
  assert.deepEqual(findingsOf(tree, spec), [
    `unclassified | ${S}/two/steps/issue.md |  | ${SH}/entry.md`,
  ]);
  assert.deepEqual(findingsOf(tree, { ...spec, notRead: [`${S}/two/steps/issue.md`] }), []);
});

test("checkRoles names a section pointer into a file read by sections whose section no list holds", () => {
  const tree = new Map([
    [
      `${SH}/entry.md`,
      [
        "Read **`Part`** in `book.md`, and `book.md`, **Other\nhalf**.",
        "**Not a heading** in `book.md` points nowhere.",
        "```",
        "**Fenced** in `book.md`",
        "```",
      ].join("\n"),
    ],
    [`${SH}/book.md`, "## Part\n\npart\n\n## Other half\n\nother\n\n## Fenced\n\nfenced"],
  ]);
  const spec: RoleSpec = {
    name: "r",
    entry: `${SH}/entry.md`,
    always: [{ path: `${SH}/book.md`, sections: ["Part"] }],
    may: [],
    notRead: [],
  };
  assert.deepEqual(findingsOf(tree, spec), [
    `unclassified | ${SH}/book.md | Other half | ${SH}/entry.md`,
  ]);
  assert.deepEqual(
    findingsOf(tree, { ...spec, may: [{ path: `${SH}/book.md`, sections: ["Other  half"] }] }),
    [],
  );
  assert.deepEqual(findingsOf(tree, { ...spec, always: [{ path: `${SH}/book.md` }] }), []);
});

test("checkRoles takes a pointer to a subsection of a listed section as read, and counts its words once", () => {
  const tree = new Map([
    [`${SH}/entry.md`, "Read **Deeper** in `book.md`."],
    [`${SH}/book.md`, "## Part\n\npart\n\n### Deeper\n\ndeeper\n\n## Other\n\nother"],
  ]);
  const spec: RoleSpec = {
    name: "r",
    entry: `${SH}/entry.md`,
    always: [{ path: `${SH}/book.md`, sections: ["Part"] }],
    may: [],
    notRead: [],
  };
  assert.deepEqual(findingsOf(tree, spec), []);
  assert.deepEqual(
    findingsOf(tree, { ...spec, always: [{ path: `${SH}/book.md`, sections: ["Other"] }] }),
    [`unclassified | ${SH}/book.md | Deeper | ${SH}/entry.md`],
  );
  const [report] = measureRoles(tree, [spec]);
  assert.deepEqual(report?.always, [
    { path: `${SH}/book.md`, section: "Part", words: 6 },
    { path: `${SH}/entry.md`, words: 4 },
  ]);
});

test("measureRoles counts the entry and always apart from may, per section", () => {
  const [report] = measureRoles(TREE, [WORKER]);
  assert.deepEqual(report, {
    role: "worker",
    entry: `${S}/one/roles/worker.md`,
    alwaysWords: 12 + 11 + 4,
    mayWords: 3 + 1 + 1,
    always: [
      { path: `${S}/one/roles/worker.md`, words: 12 },
      { path: `${S}/one/guide.md`, section: "Part one", words: 11 },
      { path: `${SH}/rules.md`, words: 4 },
    ],
    may: [
      { path: `${SH}/deep.md`, words: 3 },
      { path: `${SH}/notes.md`, words: 1 },
      { path: `${SH}/part.md`, words: 1 },
    ],
  });
  assert.equal(report?.alwaysWords, wordCount(TREE.get(WORKER.entry) ?? "") + 4 + 11);
});

test("measureRoles sorts sections of one file by name when their words tie", () => {
  const [report] = measureRoles(
    new Map([
      [`${SH}/entry.md`, "entry"],
      [`${SH}/two.md`, "## B\n\nx\n\n## A\n\ny"],
    ]),
    [
      {
        name: "r",
        entry: `${SH}/entry.md`,
        always: [],
        may: [{ path: `${SH}/two.md`, sections: ["B", "A"] }],
        notRead: [],
      },
    ],
  );
  assert.deepEqual(
    report?.may.map(({ section }) => section),
    ["A", "B"],
  );
});

test("measureRoles throws on a missing file or section", () => {
  assert.throws(
    () => measureRoles(TREE, [{ ...WORKER, entry: `${S}/one/roles/gone.md` }]),
    /^Error: plugins\/annetaan\/skills\/one\/roles\/gone\.md does not exist$/,
  );
  assert.throws(
    () =>
      measureRoles(TREE, [{ ...WORKER, may: [{ path: `${S}/one/guide.md`, sections: ["Gone"] }] }]),
    /^Error: plugins\/annetaan\/skills\/one\/guide\.md has no section Gone$/,
  );
});

test("formatTable lists always and may per role and the targets by words with their readers", () => {
  const table = formatTable(measureRoles(TREE, [WORKER, { ...WORKER, name: "other", may: [] }]));
  assert.match(
    table,
    /^worker: always 27 words \(3\), may 5 words \(3\) \(plugins\/annetaan\/skills\/one\/roles\/worker\.md\)\n {2}always:\n {4}12 {2}plugins\/annetaan\/skills\/one\/roles\/worker\.md\n/m,
  );
  assert.match(table, /^ {4}11 {2}plugins\/annetaan\/skills\/one\/guide\.md # Part one$/m);
  assert.match(
    table,
    /^other: always 27 words \(3\), may 0 words \(0\) \(.*\)\n {2}always:\n(?: {4}.*\n){3}\n/m,
  );
  assert.match(table, /^Targets by words, with the roles that read each:$/m);
  assert.match(
    table,
    /^ {4}11 {2}plugins\/annetaan\/skills\/one\/guide\.md # Part one \(worker, other\)$/m,
  );
  assert.match(table, /^ {5}3 {2}plugins\/annetaan\/shared\/deep\.md \(worker\)$/m);
  const summary = table.slice(table.indexOf("Targets by words"));
  const counts = [...summary.matchAll(/^\s+(\d+) {2}/gm)].map((m) => Number(m[1]));
  assert.deepEqual(
    counts,
    counts.toSorted((a, b) => b - a),
  );
});

test("formatFindings prints one FAIL line per finding", () => {
  assert.equal(
    formatFindings([
      { role: "r", kind: "unclassified", path: "a.md", from: "b.md" },
      { role: "r", kind: "missing-section", path: "c.md", section: "Gone" },
      { role: "q", kind: "stale", path: "d.md" },
      { role: "q", kind: "over-ceiling", words: 12, ceiling: 10 },
      { role: "q", kind: "missing-ceiling" },
      { role: "p", kind: "unknown-ceiling" },
    ]),
    [
      "FAIL: r: unclassified a.md (from b.md)",
      "FAIL: r: missing-section c.md # Gone",
      "FAIL: q: stale d.md",
      "FAIL: q: over-ceiling 12 words (ceiling 10); run bash tests/role-words.sh --ceilings",
      "FAIL: q: missing-ceiling in tests/role-ceilings.json; run bash tests/role-words.sh --ceilings",
      "FAIL: p: unknown-ceiling in tests/role-ceilings.json; run bash tests/role-words.sh --ceilings",
      "",
    ].join("\n"),
  );
});

const run = (...args: readonly string[]): SpawnSyncReturns<string> =>
  spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8" });

const copy = (name: string, change: (plugin: string) => void): string => {
  const root = join(tmp, name);
  cpSync(join(ROOT, PLUGIN), join(root, PLUGIN), { recursive: true });
  change(join(root, PLUGIN));
  return root;
};

const replaceIn = (path: string, from: string, to: string): void => {
  const text = readFileSync(path, "utf8");
  assert.ok(text.includes(from), `${path} has no ${from}`);
  writeFileSync(path, text.replaceAll(from, to));
};

const overCeiling = (role: string, added: string): string => {
  const ceiling = CEILINGS[role] ?? 0;
  return `FAIL: ${role}: over-ceiling ${ceiling + wordCount(added)} words (ceiling ${ceiling}); run bash tests/role-words.sh --ceilings\n`;
};

const FORMAT_COLUMNS: ReadonlyMap<string, string> = new Map([
  ["pj planner", "pj planner"],
  ["split planner", "Split planner"],
  ["issue writer", "Issue writer"],
  ["project reviewer", "Project reviewer"],
]);

const TABLE = "Where each section applies";

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

const formatTableFindings = (text: string, roles: readonly RoleSpec[]): readonly string[] => {
  const headings = text
    .split("\n")
    .filter((line) => line.startsWith("## "))
    .map((line) => squash(line.slice(3)))
    .filter((heading) => heading !== TABLE);
  const [header = [], , ...body] = (sectionText(text, TABLE) ?? "")
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  const named = body.map((row) => row[0] ?? "");
  const unmatched = [
    ...headings
      .filter((heading) => !named.includes(heading))
      .map((h) => `${h}: a section with no row`),
    ...named.filter((row) => !headings.includes(row)).map((row) => `${row}: a row with no section`),
  ];
  const rowFindings =
    unmatched.length > 0 || named.join("\n") === headings.join("\n")
      ? unmatched
      : ["the rows are not in the order of the sections"];
  const columnFindings = [...FORMAT_COLUMNS].flatMap(([role, column]) => {
    const index = header.indexOf(column);
    if (index < 1) {
      return [`${column}: no such column`];
    }
    const marked = body.flatMap((row) => (row[index] === "-" ? [] : [row[0] ?? ""]));
    const pointers = marked.flatMap((section) =>
      [
        ...(sectionText(text, section) ?? "").matchAll(
          /(`[^`\n]+\.md`,\s+)?\*\*([^*]+)\*\*(\s+in\s+`[^`\n]+`)?/g,
        ),
      ]
        .filter((m) => m[1] === undefined && m[3] === undefined)
        .map((m) => squash(m[2] ?? ""))
        .filter((target) => headings.includes(target) && !marked.includes(target))
        .map((target) => `${column}: ${section} points at ${target}, which the column leaves out`),
    );
    const wanted = [TABLE, ...marked];
    const read = roles
      .find(({ name }) => name === role)
      ?.always.filter(({ path }) => path === `${SH}/format.md`)
      .map(({ sections }) => sections);
    const model =
      JSON.stringify(read) === JSON.stringify([wanted])
        ? []
        : [
            `${column}: ${role} in role-words-model.ts reads ${JSON.stringify(read)}, the column marks ${JSON.stringify(wanted)}`,
          ];
    return [...pointers, ...model];
  });
  return [...rowFindings, ...columnFindings];
};

const formatOf = (root: string): string => readFileSync(join(root, SH, "format.md"), "utf8");

test("format.md's table has a row per section, each column closed under its pointers and matching the model", () => {
  assert.deepEqual(formatTableFindings(formatOf(ROOT), ROLES), []);
});

test("each role with a column in format.md names that column in its role file", () => {
  for (const [role, column] of FORMAT_COLUMNS) {
    const entry = ROLES.find(({ name }) => name === role)?.entry ?? "";
    const text = squash(readFileSync(join(ROOT, entry), "utf8"));
    assert.ok(
      text.includes(
        `**Where each section applies** in \`shared/format.md\` at the path the prompt gives, then only the sections its \`${column}\` column marks`,
      ),
      `${entry} names no \`${column}\` column of format.md`,
    );
  }
});

test("format.md's check names a section with no row", () => {
  const root = copy("format-row", (plugin) => {
    replaceIn(join(plugin, "shared/format.md"), "| The roadmap file | - | - | - | - |\n", "");
  });
  assert.deepEqual(formatTableFindings(formatOf(root), ROLES), [
    "The roadmap file: a section with no row",
  ]);
});

test("format.md's check names a pointer from a marked section to one the column leaves out", () => {
  const root = copy("format-pointer", (plugin) => {
    replaceIn(
      join(plugin, "shared/format.md"),
      "through the `## Edges`\nof the split, and",
      "through the `## Edges`\nof the split (**The\nsplit**), and",
    );
  });
  assert.deepEqual(formatTableFindings(formatOf(root), ROLES), [
    "pj planner: Projects points at The split, which the column leaves out",
  ]);
});

test("format.md's check names a role whose format.md sections in the model differ from its column", () => {
  const planner = ROLES.find(({ name }) => name === "pj planner");
  const sections = planner?.always.find(({ path }) => path === `${SH}/format.md`)?.sections ?? [];
  const roles = ROLES.map((spec) =>
    spec === planner
      ? {
          ...spec,
          always: spec.always.map((target) =>
            target.path === `${SH}/format.md`
              ? { ...target, sections: [...sections, "The title"] }
              : target,
          ),
        }
      : spec,
  );
  assert.deepEqual(formatTableFindings(formatOf(ROOT), roles), [
    `pj planner: pj planner in role-words-model.ts reads ${JSON.stringify([[...sections, "The title"]])}, the column marks ${JSON.stringify(sections)}`,
  ]);
});

test("the script measures the sixteen roles of the repository", () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    ROLES.map(({ name }) => name),
    [
      "workflow standalone",
      "ex-workflow main",
      "workflow from-pr",
      "workflow from-resume",
      "pj-auto main",
      "ex-pj-auto main",
      "pj-plan main",
      "pj-roadmap main",
      "design",
      "design review",
      "implementation",
      "seat",
      "pj planner",
      "split planner",
      "issue writer",
      "project reviewer",
    ],
  );
  for (const { name, entry } of ROLES) {
    assert.match(
      result.stdout,
      new RegExp(
        `^${name}: always \\d+ words \\(\\d+\\), may \\d+ words \\(\\d+\\) \\(${entry}\\)$`,
        "m",
      ),
    );
  }
  for (const pointer of [
    "skills/workflow/roles/work.md # Work outside the task (design)",
    "shared/between-skills.md # Blockers (project reviewer)",
    "shared/judgement.md # A refused command (workflow standalone,",
  ]) {
    assert.ok(result.stdout.includes(`  ${PLUGIN}/${pointer}`), pointer);
  }
});

const JUDGEMENT_LISTS: ReadonlyMap<string, string> = new Map([
  ["design", "For design"],
  ["implementation", "For implementation"],
  ["seat", "For review"],
  ["pj planner", "For design"],
  ["issue writer", "For design"],
  ["project reviewer", "For project review"],
]);

const listed = (list: string): readonly string[] => {
  const text = sectionText(readFileSync(join(ROOT, SH, "judgement.md"), "utf8"), list);
  assert.ok(text !== null, list);
  return [...text.matchAll(/^- \*\*([^*]+)\*\*:/gm)].map((m) => squash(m[1] ?? ""));
};

test("each role with a list in judgement.md always reads only that list and the sections it names", () => {
  for (const [role, list] of JUDGEMENT_LISTS) {
    const spec = ROLES.find(({ name }) => name === role);
    assert.deepEqual(
      spec?.always
        .filter(({ path }) => path === `${SH}/judgement.md`)
        .map(({ sections }) => sections),
      [["Reading this file", list, ...listed(list)]],
      role,
    );
  }
});

test("each role with a list in judgement.md names that list in its role file", () => {
  for (const [role, list] of JUDGEMENT_LISTS) {
    const entry = ROLES.find(({ name }) => name === role)?.entry ?? "";
    const text = squash(readFileSync(join(ROOT, entry), "utf8"));
    assert.match(
      text,
      new RegExp(
        `read \\*\\*Reading this file\\*\\* and \\*\\*${list}\\*\\* in \`[^\`]*shared/judgement\\.md\``,
      ),
      `${entry} names no ${list} list of judgement.md`,
    );
  }
});

const PJ_AUTO_MAIN = ROLES.find(({ name }) => name === "pj-auto main");

test("pj-auto main always reads the between-skills.md sections SKILL.md's Read first names", () => {
  const readFirst = sectionText(
    readFileSync(join(ROOT, S, "pj-auto/SKILL.md"), "utf8"),
    "Read first",
  );
  assert.ok(readFirst !== null);
  const named = [
    ...readFirst.matchAll(/\*\*([^*]+)\*\*\s+in\s+`<plugin>\/shared\/between-skills\.md`/g),
  ].map((m) => m[1]);
  assert.deepEqual(
    PJ_AUTO_MAIN?.always
      .filter(({ path }) => path === `${SH}/between-skills.md`)
      .map(({ sections }) => sections),
    [named],
  );
});

test("pj-auto main reads between-skills.md, state.md and format.md only by section", () => {
  const shared = new Set([`${SH}/between-skills.md`, `${SH}/state.md`, `${SH}/format.md`]);
  assert.ok(PJ_AUTO_MAIN !== undefined);
  assert.deepEqual(
    [...PJ_AUTO_MAIN.always, ...PJ_AUTO_MAIN.may].filter(
      ({ path, sections }) => shared.has(path) && sections === undefined,
    ),
    [],
  );
});

test("pj-auto main may read express.md, and ex-pj-auto main always reads it with pj-auto's SKILL.md", () => {
  const express = `${S}/pj-auto/express.md`;
  assert.ok(PJ_AUTO_MAIN?.may.some(({ path }) => path === express));
  const ex = ROLES.find(({ name }) => name === "ex-pj-auto main");
  assert.deepEqual(
    ex?.always.slice(0, 2).map(({ path }) => path),
    [`${S}/pj-auto/SKILL.md`, express],
  );
});

test("pj-plan main always reads the format.md and between-skills.md sections SKILL.md's Read first names", () => {
  const readFirst = sectionText(
    readFileSync(join(ROOT, S, "pj-plan/SKILL.md"), "utf8"),
    "Read first",
  );
  assert.ok(readFirst !== null);
  const spec = ROLES.find(({ name }) => name === "pj-plan main");
  for (const file of ["format.md", "between-skills.md"]) {
    const named: readonly (string | undefined)[] = [
      ...readFirst.matchAll(
        new RegExp(
          `\\*\\*([^*]+)\\*\\*\\s+in\\s+\`<plugin>/shared/${file.replace(".", "\\.")}\``,
          "g",
        ),
      ),
    ].map((m) => m[1]);
    assert.deepEqual(
      spec?.always.filter(({ path }) => path === `${SH}/${file}`).map(({ sections }) => sections),
      [named],
      file,
    );
  }
});

test("pj-plan main reads format.md and between-skills.md only by section", () => {
  const shared = new Set([`${SH}/between-skills.md`, `${SH}/format.md`]);
  const spec = ROLES.find(({ name }) => name === "pj-plan main");
  assert.ok(spec !== undefined);
  assert.deepEqual(
    [...spec.always, ...spec.may].filter(
      ({ path, sections }) => shared.has(path) && sections === undefined,
    ),
    [],
  );
});

test("--json prints every role with its always and may reads", () => {
  const result = run("--json");
  assert.equal(result.status, 0, result.stderr);
  const { roles } = JSON.parse(result.stdout) as { readonly roles: readonly RoleReport[] };
  assert.deepEqual(
    roles.map(({ role }) => role),
    ROLES.map(({ name }) => name),
  );
  for (const report of roles) {
    assert.deepEqual(Object.keys(report), [
      "role",
      "entry",
      "alwaysWords",
      "mayWords",
      "always",
      "may",
    ]);
    assert.equal(
      report.alwaysWords,
      report.always.reduce((a, { words }) => a + words, 0),
    );
    assert.equal(
      report.mayWords,
      report.may.reduce((a, { words }) => a + words, 0),
    );
  }
});

test("--check passes on the repository", () => {
  const result = run("--check");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "ok: 16 roles checked\n");
  assert.equal(result.stderr, "");
});

test("--check fails when a role's always words grow over its ceiling", () => {
  const added = "three more words";
  const root = copy("over", (plugin) => {
    appendFileSync(join(plugin, "skills/workflow/roles/work.md"), `\n${added}\n`);
  });
  const result = run("--check", root);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, overCeiling("implementation", added));
});

test("--check passes when only a role's may words grow", () => {
  const root = copy("may", (plugin) => {
    appendFileSync(join(plugin, "shared/typescript.md"), `\n${"more ".repeat(100)}\n`);
  });
  const result = run("--check", root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "ok: 16 roles checked\n");
});

test("--check fails on an unclassified reference in a role file, and measuring reads the root given", () => {
  const root = copy("direct", (plugin) => {
    writeFileSync(join(plugin, "shared/extra.md"), "extra");
    appendFileSync(join(plugin, "skills/workflow/roles/design.md"), "\nRead `shared/extra.md`.\n");
  });
  const result = run("--check", root);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(
    result.stderr,
    `FAIL: design: unclassified ${SH}/extra.md (from ${S}/workflow/roles/design.md)\n${overCeiling("design", "Read `shared/extra.md`.")}`,
  );
  const parse = (stdout: string): RoleReport | undefined =>
    (JSON.parse(stdout) as { readonly roles: readonly RoleReport[] }).roles.find(
      ({ role }) => role === "design",
    );
  const here = parse(run("--json").stdout);
  const there = parse(run(root, "--json").stdout);
  assert.equal(there?.alwaysWords, (here?.alwaysWords ?? 0) + 2);
});

test("--check fails on an unclassified reference one level deeper in a shared file", () => {
  const root = copy("deeper", (plugin) => {
    writeFileSync(join(plugin, "shared/deeper.md"), "deeper");
    appendFileSync(join(plugin, "shared/typescript.md"), "\nSee `deeper.md`.\n");
  });
  const result = run("--check", root);
  assert.equal(result.status, 1);
  assert.equal(
    result.stderr,
    ["design", "implementation", "seat", "pj planner", "split planner", "issue writer"]
      .map((role) => `FAIL: ${role}: unclassified ${SH}/deeper.md (from ${SH}/typescript.md)\n`)
      .join(""),
  );
});

test("--check fails on a stale classification entry", () => {
  const root = copy("stale", (plugin) => {
    replaceIn(
      join(plugin, "skills/workflow/roles/review.md"),
      "review-files.md",
      "review-files.txt",
    );
  });
  const result = run("--check", root);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, `FAIL: seat: stale ${S}/workflow/review-files.md\n`);
});

test("--check fails on a section pointer to a section the role's lists leave out", () => {
  const pointer = "See **Issues in a report** in `shared/between-skills.md`.";
  const root = copy("pointer", (plugin) => {
    appendFileSync(join(plugin, "skills/pj-auto/roles/review.md"), `\n${pointer}\n`);
  });
  const result = run("--check", root);
  assert.equal(result.status, 1);
  assert.equal(
    result.stderr,
    `FAIL: project reviewer: unclassified ${SH}/between-skills.md # Issues in a report (from ${S}/pj-auto/roles/review.md)\n${overCeiling("project reviewer", pointer)}`,
  );
});

test("--check fails on a missing section heading", () => {
  const root = copy("section", (plugin) => {
    replaceIn(join(plugin, "shared/between-skills.md"), "\n## Blockers\n", "\n## Blocked\n");
  });
  const result = run("--check", root);
  assert.equal(result.status, 1);
  assert.equal(
    result.stderr,
    `FAIL: project reviewer: missing-section ${SH}/between-skills.md # Blockers\n`,
  );
  const measured = run(root);
  assert.equal(measured.status, 1);
  assert.equal(measured.stderr, `error: ${SH}/between-skills.md has no section Blockers\n`);
});

test("a root without the roles fails on the first missing entry, and --check names every missing file", () => {
  const fixture = join(tmp, "tree");
  for (const [path, text] of TREE) {
    mkdirSync(join(fixture, path, ".."), { recursive: true });
    writeFileSync(join(fixture, path), text);
  }
  const result = run(fixture);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, `error: ${S}/workflow/SKILL.md does not exist\n`);
  const checked = run("--check", fixture);
  assert.equal(checked.status, 1);
  assert.match(
    checked.stderr,
    /^FAIL: workflow standalone: missing-file plugins\/annetaan\/skills\/workflow\/SKILL\.md$/m,
  );
  assert.match(
    checked.stderr,
    /^FAIL: project reviewer: missing-file plugins\/annetaan\/shared\/state\.md$/m,
  );
});

test("a root without plugins/annetaan fails", () => {
  for (const args of [[join(tmp, "nothing")], ["--check", join(tmp, "nothing")]]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^error: /);
  }
});

test("an unknown or repeated argument prints the usage", () => {
  for (const args of [
    ["--unknown"],
    ["--json", "--json"],
    ["--check", "--check"],
    ["--json", "--check"],
    ["--ceilings", "a"],
    ["--ceilings", "--check"],
    ["a", "b"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(
      result.stderr,
      "usage: bash tests/role-words.sh [--json|--check] [<root>] | --ceilings | --reads <session.jsonl>...\n",
    );
  }
});

test("review-files.md is read by section, each reader the sections it writes or judges by", () => {
  const path = `${S}/workflow/review-files.md`;
  const reads = (name: string) => {
    const role = ROLES.find((spec) => spec.name === name);
    assert.ok(role !== undefined, name);
    return {
      always: role.always.filter((t) => t.path === path).map(({ sections }) => sections),
      may: role.may.filter((t) => t.path === path).map(({ sections }) => sections),
    };
  };
  const main = { always: [], may: [["A draft", "A review round"]] };
  for (const name of [
    "workflow standalone",
    "workflow from-pr",
    "workflow from-resume",
    "pj-auto main",
    "ex-pj-auto main",
  ]) {
    assert.deepEqual(reads(name), main, name);
  }
  assert.deepEqual(reads("implementation"), {
    always: [["Names", "An evidence file", "A reply", "The lint"]],
    may: [],
  });
  assert.deepEqual(reads("seat"), {
    always: [["Names", "A probe", "A seat file", "The decisions file", "The lint"]],
    may: [["A review round"]],
  });
});
