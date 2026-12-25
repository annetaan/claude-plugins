import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { escapeRegExp } from "../../plugins/annetaan/scripts/pure/text.ts";

const root = join(import.meta.dirname, "../..");

const tmp = mkdtempSync(join(tmpdir(), "plugin-scripts-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

type Plugin = { readonly name: string; readonly texts: ReadonlyMap<string, string> };

const IMPORT = /\b(?:from|import)\s*\(?\s*"(\.[^"]+)"/gu;
const SKILL_FILE = /^skills\/([^/]+)\//u;
const SKILL_SCRIPT = /^skills\/([^/]+)\/scripts\//u;

const filesUnder = (dir: string, at: string): readonly string[] =>
  existsSync(join(dir, at))
    ? readdirSync(join(dir, at), { withFileTypes: true }).flatMap((found) => {
        const path = posix.join(at, found.name);
        if (found.isDirectory()) {
          return found.name === "node_modules" ? [] : filesUnder(dir, path);
        }
        return /\.(?:ts|sh|md)$/u.test(found.name) ? [path] : [];
      })
    : [];

const pluginsIn = (tree: string): readonly Plugin[] =>
  readdirSync(join(tree, "plugins"))
    .toSorted()
    .map((name) => {
      const dir = join(tree, "plugins", name);
      const paths = [...filesUnder(dir, "scripts"), ...filesUnder(dir, "skills")];
      return {
        name,
        texts: new Map(paths.map((path) => [path, readFileSync(join(dir, path), "utf8")])),
      };
    });

const sharedIn = ({ texts }: Plugin): readonly string[] =>
  [...texts.keys()].filter((path) => path.startsWith("scripts/")).toSorted();

const importsOf = ({ texts }: Plugin, path: string): readonly string[] =>
  path.endsWith(".ts")
    ? [...(texts.get(path) ?? "").matchAll(IMPORT)].map(([, target]) =>
        posix.join(posix.dirname(path), target ?? ""),
      )
    : [];

const copiedPaths = (plugins: readonly Plugin[]): ReadonlyMap<string, readonly Plugin[]> => {
  const paths = new Set(plugins.flatMap(sharedIn));
  return new Map(
    [...paths]
      .map((path) => [path, plugins.filter(({ texts }) => texts.has(path))] as const)
      .filter(([, holders]) => holders.length > 1),
  );
};

const unequalCopies = (plugins: readonly Plugin[]): readonly string[] =>
  [...copiedPaths(plugins)].flatMap(([path, holders]) => {
    const texts = holders.map(({ name, texts: held }) =>
      (held.get(path) ?? "").replaceAll(`${name}: needs`, "<plugin>: needs"),
    );
    return new Set(texts).size === 1
      ? []
      : [`${path} differs between ${holders.map(({ name }) => name).join(", ")}`];
  });

const namesEntry = (plugin: Plugin, path: string, entry: string): boolean => {
  const text = plugin.texts.get(path) ?? "";
  if (path.endsWith(".md")) {
    const link = posix.relative(posix.dirname(path), entry);
    return (
      posix.basename(path) !== "README.md" &&
      new RegExp(
        `(?:<plugin>/${escapeRegExp(entry)}|\\(${escapeRegExp(link)}\\))(?![\\w-])`,
        "u",
      ).test(text)
    );
  }
  return (
    SKILL_SCRIPT.test(path) &&
    new RegExp(`(?<![\\w./-])${escapeRegExp(entry)}(?![\\w-])`, "u").test(text)
  );
};

const usedBy = (plugin: Plugin, skill: string): ReadonlySet<string> => {
  const own = [...plugin.texts.keys()].filter((path) => path.startsWith(`skills/${skill}/`));
  const entries = sharedIn(plugin).filter(
    (path) => path.endsWith(".sh") && own.some((from) => namesEntry(plugin, from, path)),
  );
  const used = new Set([
    ...own.filter((path) => path.endsWith(".ts")),
    ...entries,
    ...entries.map((path) => path.replace(/\.sh$/u, ".ts")),
  ]);
  for (const path of used) {
    for (const target of importsOf(plugin, path)) {
      used.add(target);
    }
  }
  return used;
};

const underused = (plugins: readonly Plugin[]): readonly string[] => {
  const copied = copiedPaths(plugins);
  return plugins.flatMap((plugin) => {
    const skills = new Set(
      [...plugin.texts.keys()].flatMap((path) => SKILL_FILE.exec(path)?.[1] ?? []),
    );
    const uses = [...skills].map((skill) => [skill, usedBy(plugin, skill)] as const);
    return sharedIn(plugin)
      .filter((path) => !copied.has(path))
      .flatMap((path) => {
        const users = uses.filter(([, used]) => used.has(path)).map(([skill]) => skill);
        return users.length > 1
          ? []
          : [
              `plugins/${plugin.name}/${path} is used by ${users[0] === undefined ? "no skill" : `${users[0]} alone`}`,
            ];
      });
  });
};

const strayImports = (plugins: readonly Plugin[]): readonly string[] =>
  plugins.flatMap((plugin) =>
    [...plugin.texts.keys()].flatMap((path) => {
      const own = SKILL_FILE.exec(path)?.[1];
      return importsOf(plugin, path)
        .filter((target) => {
          const owner = SKILL_SCRIPT.exec(target)?.[1];
          return own === undefined ? target.startsWith("skills/") : (owner ?? own) !== own;
        })
        .map((target) => `plugins/${plugin.name}/${path} imports ${target}`);
    }),
  );

const findings = (tree: string): readonly string[] => {
  const plugins = pluginsIn(tree);
  return [...unequalCopies(plugins), ...underused(plugins), ...strayImports(plugins)];
};

const TREE: Readonly<Record<string, string>> = {
  "one/scripts/ts.sh": "echo 'one: needs Bun'\n",
  "two/scripts/ts.sh": "echo 'two: needs Bun'\n",
  "one/scripts/pure/text.ts": "export const a = 1;\n",
  "two/scripts/pure/text.ts": "export const a = 1;\n",
  "one/scripts/entry.sh": "exec ts.sh entry.ts\n",
  "one/scripts/entry.ts": 'import { b } from "./pure/both.ts";\n',
  "one/scripts/pure/both.ts": "export const b = 1;\n",
  "one/skills/first/SKILL.md": "Run `<plugin>/scripts/entry.sh show`.\n",
  "one/skills/second/SKILL.md": "Run [entry.sh](../../scripts/entry.sh).\n",
  "one/skills/second/scripts/own.ts": "export const c = 1;\n",
};

const planted = (name: string, files: Readonly<Record<string, string>>): readonly string[] => {
  const tree = join(tmp, name);
  for (const [path, text] of Object.entries({ ...TREE, ...files })) {
    const at = join(tree, "plugins", path);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, text);
  }
  return findings(tree);
};

test("the copies are equal, and each script stands where its users say", () => {
  assert.deepEqual(findings(root), []);
});

test("a tree that keeps the rule has no finding", () => {
  assert.deepEqual(planted("kept", {}), []);
});

test("a copy that differs in one byte is a finding", () => {
  assert.deepEqual(planted("copy", { "two/scripts/pure/text.ts": "export const a = 2;\n" }), [
    "scripts/pure/text.ts differs between one, two",
  ]);
});

test("a file under scripts/ that one skill uses is a finding, and a README.md is no user", () => {
  assert.deepEqual(
    planted("module", {
      "one/scripts/alone.ts": "export const d = 1;\n",
      "one/skills/first/scripts/uses.ts": 'import { d } from "../../../scripts/alone.ts";\n',
    }),
    ["plugins/one/scripts/alone.ts is used by first alone"],
  );
  assert.deepEqual(
    planted("entry", {
      "one/skills/second/SKILL.md": "Nothing.\n",
      "one/skills/second/README.md": "[entry.sh](../../scripts/entry.sh)\n",
    }),
    ["entry.sh", "entry.ts", "pure/both.ts"].map(
      (path) => `plugins/one/scripts/${path} is used by first alone`,
    ),
  );
  assert.deepEqual(planted("unused", { "one/scripts/unused.ts": "export const e = 1;\n" }), [
    "plugins/one/scripts/unused.ts is used by no skill",
  ]);
});

test("a script of a skill that names an entry uses it", () => {
  assert.deepEqual(
    planted("named", {
      "one/skills/second/SKILL.md": "Nothing.\n",
      "one/skills/second/scripts/own.ts": 'export const c = join(plugin, "scripts/entry.sh");\n',
    }),
    [],
  );
});

test("an import from another skill's scripts/, or from skills/ under scripts/, is a finding", () => {
  assert.deepEqual(
    planted("across", {
      "one/skills/first/scripts/uses.ts": 'import { c } from "../../second/scripts/own.ts";\n',
    }),
    ["plugins/one/skills/first/scripts/uses.ts imports skills/second/scripts/own.ts"],
  );
  assert.deepEqual(
    planted("down", {
      "one/scripts/entry.ts":
        'import { b } from "./pure/both.ts";\nimport { c } from "../skills/second/scripts/own.ts";\n',
    }),
    ["plugins/one/scripts/entry.ts imports skills/second/scripts/own.ts"],
  );
});
