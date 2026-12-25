import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { sectionText } from "../../tools/role-words-model.ts";
import { splitLines } from "../../tools/skill-roots.ts";

const ROOT = join(import.meta.dirname, "../..");
const MARKETPLACE = ".claude-plugin/marketplace.json";

type Catalogue = {
  readonly directories: readonly string[];
  readonly marketplace: string;
  readonly readme: string;
  readonly files: ReadonlyMap<string, string>;
};

type Plugin = { readonly name: string; readonly source: string; readonly description: string };

const namesIn = (text: string): readonly string[] =>
  text.split(/, | and |,/u).filter((name) => name !== "");

const frontOf = (text: string, key: string): string => {
  const [first, ...rest] = text.split("\n");
  const front = first === "---" ? rest.slice(0, rest.indexOf("---")) : [];
  return front.find((line) => line.startsWith(`${key}: `))?.slice(key.length + 2) ?? "";
};

const headingsUnderSkills = (readme: string): readonly string[] =>
  splitLines(sectionText(readme, "Skills") ?? "").flatMap(({ line, fenced }) =>
    !fenced && line.startsWith("### ") ? namesIn(line.slice("### ".length)) : [],
  );

const pluginFindings = (
  { name, source, description }: Plugin,
  { directories, readme, files }: Catalogue,
): readonly string[] => {
  const directory = source.replace(/^\.\//u, "");
  if (!directories.includes(directory)) {
    return [`the source ${source} of ${name} does not exist`];
  }
  const skills = [...files.keys()]
    .filter(
      (path) => path.endsWith("/SKILL.md") && dirname(dirname(path)) === `${directory}/skills`,
    )
    .toSorted();
  if (skills.length === 0) {
    return [`no skill under ${directory}/skills`];
  }
  const sentence = /(?:^|[.] )Skills: ([^.]+)[.]$/u.exec(description)?.[1];
  const listed = sentence === undefined ? null : namesIn(sentence);
  const linked = [...readme.matchAll(/\[([^\]\n]*)\]\([^)\n]*\)/gu)].flatMap((m) =>
    namesIn(m[1] ?? ""),
  );
  const headings = headingsUnderSkills(files.get(`${directory}/README.md`) ?? "");
  const count = `[${skills.length} ${skills.length === 1 ? "skill" : "skills"}](${directory}/README.md#skills)`;
  return [
    ...(listed === null
      ? [`the description of ${name} does not end with the sentence Skills: <name>, <name>.`]
      : []),
    ...(readme.includes(count) ? [] : [`README.md does not give the count of ${name} as ${count}`]),
    ...skills.flatMap((path) => {
      const skill = basename(dirname(path));
      const text = files.get(path) ?? "";
      return [
        ...(frontOf(text, "name") === skill
          ? []
          : [`${path} has name '${frontOf(text, "name")}', not ${skill}`]),
        ...(frontOf(text, "description").includes("Use it only when")
          ? []
          : [`${path} has a description without 'Use it only when'`]),
        ...(linked.includes(skill) ? [] : [`README.md links no text naming ${skill}`]),
        ...(listed === null || listed.includes(skill)
          ? []
          : [`the Skills: sentence of the ${name} description does not name ${skill}`]),
        ...(headings.includes(skill)
          ? []
          : [`${directory}/README.md has no ### heading under ## Skills naming ${skill}`]),
      ];
    }),
  ];
};

const catalogueFindings = (catalogue: Catalogue): readonly string[] => {
  const { plugins } = JSON.parse(catalogue.marketplace) as { readonly plugins: readonly Plugin[] };
  return [
    ...catalogue.directories
      .filter((directory) => !plugins.some(({ source }) => source === `./${directory}`))
      .map((directory) => `${MARKETPLACE} has no entry whose source is ./${directory}`),
    ...plugins.flatMap((plugin) => pluginFindings(plugin, catalogue)),
  ];
};

const textOf = (path: string): string => readFileSync(join(ROOT, path), "utf8");

const repositoryCatalogue = (): Catalogue => {
  const directories = readdirSync(join(ROOT, "plugins"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => `plugins/${name}`);
  const listed = spawnSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "--", "plugins"],
    { cwd: ROOT, encoding: "utf8" },
  );
  assert.equal(listed.status, 0, listed.stderr);
  const paths = listed.stdout
    .split("\n")
    .filter((path) => /^plugins\/[^/]+\/(?:README|skills\/[^/]+\/SKILL)\.md$/u.test(path))
    .filter((path) => existsSync(join(ROOT, path)));
  return {
    directories,
    marketplace: textOf(MARKETPLACE),
    readme: textOf("README.md"),
    files: new Map(paths.map((path) => [path, textOf(path)])),
  };
};

const skillText = (name: string): string =>
  `---\nname: ${name}\ndescription: Does ${name}. Use it only when asked.\n---\n# ${name}\n`;

const PLANTED: Catalogue = {
  directories: ["plugins/pair", "plugins/single"],
  marketplace: JSON.stringify({
    plugins: [
      {
        name: "pair",
        source: "./plugins/pair",
        description: "Holds two. Skills: first, second.",
      },
      { name: "single", source: "./plugins/single", description: "Skills: only." },
    ],
  }),
  readme: [
    "[2 skills](plugins/pair/README.md#skills) and [1 skill](plugins/single/README.md#skills)",
    "[first and second](plugins/pair) with [only](plugins/single)",
  ].join("\n"),
  files: new Map([
    ["plugins/pair/README.md", "# pair\n\n## Skills\n\n### first, second\n\n## Files\n"],
    ["plugins/pair/skills/first/SKILL.md", skillText("first")],
    ["plugins/pair/skills/second/SKILL.md", skillText("second")],
    ["plugins/single/README.md", "# single\n\n## Skills\n\n### only\n"],
    ["plugins/single/skills/only/SKILL.md", skillText("only")],
  ]),
};

const swapped = (text: string, from: string, to: string): string => {
  assert.equal(text.split(from).length, 2, `${from} does not stand once in the planted text`);
  return text.replace(from, to);
};

const withFile = (path: string, from: string, to: string): Catalogue => ({
  ...PLANTED,
  files: new Map([...PLANTED.files, [path, swapped(PLANTED.files.get(path) ?? "", from, to)]]),
});

const FIRST = "plugins/pair/skills/first/SKILL.md";

test("the marketplace, the READMEs and the skills of the repository agree", () => {
  const catalogue = repositoryCatalogue();
  assert.ok(catalogue.files.has("plugins/annetaan/skills/workflow/SKILL.md"));
  assert.deepEqual(catalogueFindings(catalogue), []);
});

test("a catalogue whose texts agree gives no finding", () => {
  assert.deepEqual(catalogueFindings(PLANTED), []);
});

test("each way a catalogue can disagree gives its own finding alone", () => {
  const cases: readonly (readonly [string, Catalogue])[] = [
    [
      ".claude-plugin/marketplace.json has no entry whose source is ./plugins/new",
      { ...PLANTED, directories: [...PLANTED.directories, "plugins/new"] },
    ],
    [
      "the source ./plugins/single of single does not exist",
      { ...PLANTED, directories: ["plugins/pair"] },
    ],
    [
      "no skill under plugins/single/skills",
      {
        ...PLANTED,
        files: new Map(
          [...PLANTED.files].filter(([path]) => path !== "plugins/single/skills/only/SKILL.md"),
        ),
      },
    ],
    [
      "the description of single does not end with the sentence Skills: <name>, <name>.",
      { ...PLANTED, marketplace: swapped(PLANTED.marketplace, "Skills: only.", "Skills: only") },
    ],
    [
      "README.md does not give the count of pair as [2 skills](plugins/pair/README.md#skills)",
      { ...PLANTED, readme: swapped(PLANTED.readme, "2 skills", "3 skills") },
    ],
    [`${FIRST} has name 'fist', not first`, withFile(FIRST, "name: first", "name: fist")],
    [
      `${FIRST} has a description without 'Use it only when'`,
      withFile(FIRST, "Use it only when", "Use it when"),
    ],
    [
      "README.md links no text naming second",
      { ...PLANTED, readme: swapped(PLANTED.readme, "first and second", "first") },
    ],
    [
      "the Skills: sentence of the pair description does not name second",
      { ...PLANTED, marketplace: swapped(PLANTED.marketplace, "first, second", "first") },
    ],
    [
      "plugins/pair/README.md has no ### heading under ## Skills naming second",
      withFile("plugins/pair/README.md", "### first, second", "### first"),
    ],
  ];
  for (const [finding, catalogue] of cases) {
    assert.deepEqual(catalogueFindings(catalogue), [finding]);
  }
});
