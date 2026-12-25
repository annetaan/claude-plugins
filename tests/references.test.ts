import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { spawnSync } from "node:child_process";
import { declaredName, openingOf, rootsOf, splitLines, type Line } from "./skill-roots.ts";

const root = join(import.meta.dirname, "..");

const tmp = mkdtempSync(join(tmpdir(), "references-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const listedFiles = (tree: string, ...paths: readonly string[]): readonly string[] =>
  git(tree, "ls-files", "--cached", "--others", "--exclude-standard", "--", ...paths)
    .split("\n")
    .filter(
      (p) => p !== "" && statSync(join(tree, p), { throwIfNoEntry: false })?.isFile() === true,
    );

const NAME = "[A-Za-z_][A-Za-z0-9_]*";
const PATH = "[A-Za-z0-9._/-]";
const W = "\\p{L}\\p{N}_";
const SPAN = /(`+)(.+?)\1/g;
const RUN_FILE_BODY = `(?<![/.<$${W}-])(?:design|plan|checks|restarts|merge|stopped)\\.md(?![${W}-])`;
const RUN_FILE = new RegExp(RUN_FILE_BODY, "gu");
const RUN_FILE_WHOLE = new RegExp(`^(?:${RUN_FILE_BODY})$`, "u");
const SHORT_TARGET = new RegExp(`^\\$(${NAME})/(.*)$`);
const SKILLS_PATH = new RegExp(`<skills>/(${PATH}+)`, "g");
const PLUGIN_PATH = new RegExp(`<plugin>/(${PATH}+)`, "g");
const PATH_ONLY = new RegExp(`^${PATH}+$`);
const SLUG_DROP = new RegExp(`[^${W}\\- ]`, "gu");
const UNCHECKED_POINTER =
  /`([^`\n]+\.md)`(?:[ \n]+(?:says|are))?[ \n]+under[ \n]+(\*\*[^*]+\*\*|"[^"]+")|`([^`\n]+\.md)`[ \n]+(\*\*[^*]+\*\*)/g;

type Ref = { readonly at: number; readonly section: string; readonly file: string };

const group = (match: RegExpMatchArray, k: number): string => {
  const found = match[k];
  assert.ok(found !== undefined, `no group ${k} in ${match[0]}`);
  return found;
};

const normpath = (p: string): string => {
  const normal = posix.normalize(p);
  return normal.length > 1 && normal.endsWith("/") ? normal.slice(0, -1) : normal;
};

const norm = (s: string): string => s.replaceAll("`", "").replace(/\s+/g, " ").trim();

const slug = (heading: string): string =>
  heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replaceAll("`", "")
    .toLowerCase()
    .replace(SLUG_DROP, "")
    .replaceAll(" ", "-");

const check = (tree: string, plugin: string): readonly string[] => {
  const SKILLS = `${plugin}/skills`;
  const SHARED = `${plugin}/shared`;
  const SKILL_FILE = new RegExp(`^${SKILLS}/[^/]+/SKILL\\.md$`);
  const OWN = new RegExp(`^${SKILLS}/([^/]+)/`);
  const tracked = listedFiles(tree, "plugins");
  const listed = tracked.filter((p) => p.startsWith(`${plugin}/`));
  const files = new Set(tracked);
  const present = new Set(tracked);
  for (const p of tracked) {
    for (let d = posix.dirname(p); d !== "."; d = posix.dirname(d)) {
      present.add(d);
    }
  }

  const exists = (rel: string): boolean => present.has(normpath(rel));
  const read = (rel: string): string => readFileSync(join(tree, rel), "utf8");

  const skills = new Set(
    listed.filter((p) => SKILL_FILE.test(p)).map((p) => p.split("/")[3] ?? ""),
  );
  const declares = new Map<string, string>();
  for (const s of skills) {
    const name = declaredName(read(`${SKILLS}/${s}/SKILL.md`));
    if (name !== undefined) {
      declares.set(s, name);
    }
  }

  const skillOf = (p: string): string | null => {
    const match = OWN.exec(p);
    return match !== null && skills.has(group(match, 1)) ? group(match, 1) : null;
  };

  const headingsOf = new Map<string, readonly string[]>();
  const headings = (rel: string): readonly string[] => {
    const known = headingsOf.get(rel);
    if (known !== undefined) {
      return known;
    }
    const found = splitLines(read(rel)).flatMap(({ line, fenced }) => {
      const match = fenced ? null : /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
      return match === null ? [] : [group(match, 1)];
    });
    headingsOf.set(rel, found);
    return found;
  };

  const slugs = (rel: string): ReadonlySet<string> => {
    const seen = new Map<string, number>();
    const out = new Set<string>();
    for (const h of headings(rel)) {
      const s = slug(h);
      const n = (seen.get(s) ?? -1) + 1;
      seen.set(s, n);
      out.add(n === 0 ? s : `${s}-${n}`);
    }
    return out;
  };

  const resolve = (
    p: string,
    target: string,
    roots: ReadonlyMap<string, string>,
  ): string | null => {
    const own = skillOf(p);
    const short = SHORT_TARGET.exec(target);
    if (short !== null) {
      const root = roots.get(group(short, 1));
      return root === undefined ? null : normpath(posix.join(SKILLS, root, group(short, 2)));
    }
    if (target.startsWith("<plugin>/")) {
      return normpath(posix.join(plugin, target.slice("<plugin>/".length)));
    }
    if (target.startsWith("shared/")) {
      return normpath(posix.join(plugin, target));
    }
    if (target.startsWith("<skills>/")) {
      return normpath(posix.join(SKILLS, target.slice("<skills>/".length)));
    }
    if (target.includes("/") && skills.has(target.split("/")[0] ?? "")) {
      return normpath(posix.join(SKILLS, target));
    }
    const nearby = normpath(posix.join(posix.dirname(p), target));
    const inSkill = own === null ? [] : [normpath(posix.join(SKILLS, own, target))];
    return [nearby, ...inSkill].find((c) => exists(c)) ?? nearby;
  };

  const othersHolding = (name: string, own: string): readonly string[] =>
    [
      ...new Set(
        listed.flatMap((q) => {
          const s = q.endsWith(`/${name}`) ? skillOf(q) : null;
          return s === null || s === own ? [] : [s];
        }),
      ),
    ].toSorted();

  const findings: string[] = [];

  for (const p of listed.filter((q) => q.endsWith(".md")).toSorted()) {
    const own = skillOf(p);
    const name = own === null ? undefined : declares.get(own);
    const lines = splitLines(read(p));
    const opening = openingOf(lines);
    const namesIt =
      name !== undefined && (p === `${SKILLS}/${own}/SKILL.md` || opening.includes(`\`$${name}\``));
    const roots = rootsOf(own, opening, declares);

    const find = (i: number, msg: string): void => {
      findings.push(`${p}:${i}: ${msg}`);
    };

    for (const { i, line, fenced } of lines) {
      for (const [n, root] of roots) {
        for (const m of line.matchAll(new RegExp(`\\$${n}/(${PATH}*)`, "g"))) {
          const target = group(m, 1).replace(/\.+$/, "");
          if (!exists(posix.join(SKILLS, root, target))) {
            find(i, `$${n}/${target} does not exist`);
          }
          if (n === name && !namesIt) {
            find(i, `uses $${n}/ but its opening lines do not name \`$${n}\``);
          }
        }
      }
      for (const m of line.matchAll(SKILLS_PATH)) {
        const target = group(m, 1).replace(/\.+$/, "");
        if (!exists(posix.join(SKILLS, target))) {
          find(i, `<skills>/${target} does not exist`);
        }
      }
      for (const m of line.matchAll(PLUGIN_PATH)) {
        const target = group(m, 1).replace(/\.+$/, "");
        if (!exists(posix.join(plugin, target))) {
          find(i, `<plugin>/${target} does not exist`);
        }
      }
      if (fenced) {
        continue;
      }
      if (own === "workflow") {
        for (const m of line.matchAll(RUN_FILE)) {
          find(i, `${m[0]} is a file of the run: write it <WORKDIR>/${m[0]}`);
        }
      }

      for (const m of line.replace(/\[[^\]]*\]\(/g, "](").matchAll(SPAN)) {
        const s = group(m, 2).trim();
        if (!PATH_ONLY.test(s)) {
          continue;
        }
        if (s.startsWith("shared/") || s.startsWith("skills/")) {
          if (!exists(posix.join(plugin, s))) {
            find(i, `${s} does not exist`);
          }
        } else if (s.includes("/") && skills.has(s.split("/")[0] ?? "")) {
          if (!exists(posix.join(SKILLS, s))) {
            find(i, `${s} does not exist`);
          }
        } else if (own === "workflow" && RUN_FILE_WHOLE.test(s)) {
          continue;
        } else if (own !== null && s.endsWith(".md")) {
          const rel = resolve(p, s, roots);
          assert.ok(rel !== null, `${p}:${i}: ${s} resolves to nothing`);
          if (exists(rel)) {
            continue;
          }
          const others = othersHolding(s, own);
          if (!s.includes("/") && files.has(posix.join(SHARED, s))) {
            find(i, `${s} is a file of shared/: write it shared/${s}`);
          } else if (others.length > 0) {
            find(i, `${s} is a file of ${others.join(", ")}: write it with the skill's name`);
          }
        }
      }

      const blanked = line.replace(SPAN, (span) => " ".repeat(span.length));
      for (const m of blanked.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = group(m, 1);
        if (/^[a-z]+:/.test(target)) {
          continue;
        }
        const hash = target.indexOf("#");
        const path = hash < 0 ? target : target.slice(0, hash);
        const anchor = hash < 0 ? "" : target.slice(hash + 1);
        const rel = path === "" ? p : normpath(posix.join(posix.dirname(p), path));
        if (!exists(rel)) {
          find(i, `link to ${target}: no such file`);
        } else if (anchor !== "" && (!rel.endsWith(".md") || !slugs(rel).has(anchor))) {
          find(i, `link to ${target}: no such anchor`);
        }
      }
    }

    const paragraphs: (readonly Line[])[] = [];
    let run: Line[] = [];
    for (const entry of [...lines, { i: 0, line: "", fenced: true }]) {
      if (entry.fenced || entry.line.trim() === "") {
        if (run.length > 0) {
          paragraphs.push(run);
        }
        run = [];
      } else {
        run.push(entry);
      }
    }
    for (const paragraph of paragraphs) {
      const text = paragraph.map(({ line }) => line).join("\n");
      let offset = 0;
      const starts = paragraph.map(({ line }) => {
        const start = offset;
        offset += line.length + 1;
        return start;
      });
      const refs: Ref[] = [];
      const taken = new Set<number>();
      for (const m of text.matchAll(/\*\*([^*]+)\*\*\s+in\s+`([^`\n]+\.md)`/g)) {
        refs.push({ at: m.index, section: group(m, 1), file: group(m, 2) });
        taken.add(m.index);
      }
      for (const m of text.matchAll(/`([^`\n]+\.md)`,\s+\*\*([^*]+)\*\*/g)) {
        const section = group(m, 2);
        const at = m.index + m[0].length - "**".length - section.length - "**".length;
        if (!taken.has(at)) {
          refs.push({ at, section, file: group(m, 1) });
        }
      }
      for (const m of text.matchAll(UNCHECKED_POINTER)) {
        const file = m[1] ?? group(m, 3);
        const section = (m[2] ?? group(m, 4)).replace(/^(\*\*|")|(\*\*|")$/g, "");
        const k = starts.findLastIndex((start) => start <= m.index);
        const entry = paragraph[k];
        assert.ok(entry !== undefined, `${p}: no line holds offset ${m.index}`);
        find(
          entry.i,
          `section pointer in a form the checks do not read: write **${norm(section)}** in \`${file}\``,
        );
      }
      for (const { at, section, file } of refs) {
        const rel = resolve(p, file, roots);
        if (rel === null) {
          continue;
        }
        const k = starts.findLastIndex((start) => start <= at);
        const entry = paragraph[k];
        assert.ok(entry !== undefined, `${p}: no line holds offset ${at}`);
        if (!files.has(rel)) {
          find(entry.i, `${file}: no such file, for **${norm(section)}**`);
        } else if (!headings(rel).some((h) => norm(h) === norm(section))) {
          find(entry.i, `${file} has no section **${norm(section)}**`);
        }
      }
    }
  }

  return findings;
};

test("the plugin's references", () => {
  const findings = readdirSync(join(root, "plugins"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted()
    .flatMap((name) => check(root, `plugins/${name}`));
  assert.deepEqual(findings, [], findings.join("\n"));
});

type MigrationSection = {
  readonly file: string;
  readonly heading: string;
  readonly names: ReadonlySet<string>;
};

const MIGRATION_SECTIONS: readonly MigrationSection[] = [
  {
    file: "plugins/drive-issues/README.md",
    heading: "Coming from `/annetaan:ex-drive`",
    names: new Set(["annetaan:ex-drive", "annetaan:ex-deps"]),
  },
  {
    file: "plugins/annetaan/README.md",
    heading: "The drive moved to drive-issues",
    names: new Set(["annetaan:ex-drive", "annetaan:ex-deps"]),
  },
];

const sectionLines = (lines: readonly Line[], heading: string): ReadonlySet<number> => {
  const headings = lines.flatMap(({ i, line, fenced }) => {
    const match = fenced ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    return match === null ? [] : [{ i, level: group(match, 1).length, text: group(match, 2) }];
  });
  const start = headings.find(({ text }) => text === heading);
  if (start === undefined) {
    return new Set();
  }
  const end = headings.find(({ i, level }) => i > start.i && level <= start.level);
  return new Set(
    lines.map(({ i }) => i).filter((i) => i >= start.i && (end === undefined || i < end.i)),
  );
};

const nameFindings = (tree: string): readonly string[] => {
  const files = listedFiles(tree, "plugins", "README.md", ".claude-plugin/marketplace.json");
  const namesIn = (path: RegExp): ReadonlySet<string> =>
    new Set(
      files.flatMap((p) => {
        const match = path.exec(p);
        return match === null ? [] : [`${group(match, 1)}:${group(match, 2)}`];
      }),
    );
  const skills = namesIn(/^plugins\/([^/]+)\/skills\/([^/]+)\/SKILL\.md$/);
  const agents = namesIn(/^plugins\/([^/]+)\/agents\/([^/]+)\.md$/);
  const plugins = new Set(
    files.flatMap((p) => {
      const match = /^plugins\/([^/]+)\//.exec(p);
      return match === null ? [] : [group(match, 1)];
    }),
  );
  const reference = new RegExp(
    `(/?)(?<![${W}-])(${[...plugins].join("|")}):([A-Za-z0-9][A-Za-z0-9_-]*)`,
    "gu",
  );

  return files
    .filter((p) => /\.(?:md|json)$/.test(p))
    .toSorted()
    .flatMap((p) => {
      const lines = splitLines(readFileSync(join(tree, p), "utf8"));
      const migrations = MIGRATION_SECTIONS.filter(({ file }) => file === p).map(
        ({ heading, names }) => ({ names, within: sectionLines(lines, heading) }),
      );
      return lines.flatMap(({ i, line, fenced }) =>
        fenced
          ? []
          : [...line.matchAll(reference)].flatMap((m) => {
              const slash = group(m, 1);
              const plugin = group(m, 2);
              const name = `${plugin}:${group(m, 3)}`;
              if (
                skills.has(name) ||
                (slash === "" && agents.has(name)) ||
                migrations.some(({ names, within }) => within.has(i) && names.has(name))
              ) {
                return [];
              }
              const kinds = slash === "" ? "skill or agent" : "skill";
              return [`${p}:${i}: ${slash}${name} is no ${kinds} of ${plugin}`];
            }),
      );
    });
};

test("the names of skills and agents", () => {
  const findings = nameFindings(root);
  assert.deepEqual(findings, [], findings.join("\n"));
});

const anchorsOf = (text: string): ReadonlySet<string> => {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  for (const { line, fenced } of splitLines(text)) {
    const match = fenced ? null : /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (match !== null) {
      const s = slug(group(match, 1));
      const n = (seen.get(s) ?? -1) + 1;
      seen.set(s, n);
      out.add(n === 0 ? s : `${s}-${n}`);
    }
  }
  return out;
};

const linkFindings = (tree: string, rel: string): readonly string[] =>
  splitLines(readFileSync(join(tree, rel), "utf8")).flatMap(({ i, line, fenced }) =>
    fenced
      ? []
      : [...line.replace(SPAN, (span) => " ".repeat(span.length)).matchAll(/\]\(([^)\s]+)\)/g)]
          .map((m) => group(m, 1))
          .filter((target) => !/^[a-z]+:/.test(target))
          .flatMap((target) => {
            const [path = "", anchor = ""] = target.split("#");
            const to = path === "" ? rel : normpath(posix.join(posix.dirname(rel), path));
            const found = statSync(join(tree, to), { throwIfNoEntry: false });
            if (found === undefined) {
              return [`${rel}:${i}: link to ${target}: no such file`];
            }
            return anchor !== "" &&
              (!to.endsWith(".md") || !anchorsOf(readFileSync(join(tree, to), "utf8")).has(anchor))
              ? [`${rel}:${i}: link to ${target}: no such anchor`]
              : [];
          }),
  );

test("the links of the top-level documents", () => {
  const files = [
    "README.md",
    "CONTRIBUTING.md",
    ...readdirSync(join(root, "docs"))
      .filter((name) => name.endsWith(".md"))
      .map((name) => `docs/${name}`),
  ];
  const findings = files.flatMap((rel) => linkFindings(root, rel));
  assert.deepEqual(findings, [], findings.join("\n"));
});

test("a broken link in a top-level document is a finding", () => {
  const copy = join(tmp, "top");
  mkdirSync(join(copy, "docs"), { recursive: true });
  writeFileSync(join(copy, "README.md"), "# Top\n\n## Our part\n");
  writeFileSync(
    join(copy, "docs/a.md"),
    "[x](../README.md#our-part) [y](../README.md#gone) [z](none.md) `[w](none.md)`\n",
  );
  assert.deepEqual(linkFindings(copy, "docs/a.md"), [
    "docs/a.md:1: link to ../README.md#gone: no such anchor",
    "docs/a.md:1: link to none.md: no such file",
  ]);
});

const MODEL_README = "plugins/drive-issues/skills/drive/model/README.md";

const withDirectories = (files: readonly string[]): readonly string[] => [
  ...new Set(
    files.flatMap((file) => {
      const parts = file.split("/");
      return parts.map((_, k) => parts.slice(0, k + 1).join("/"));
    }),
  ),
];

const rootPathFindings = (text: string, present: readonly string[]): readonly string[] =>
  splitLines(text).flatMap(({ i, line, fenced }) =>
    fenced
      ? []
      : [...line.matchAll(SPAN)]
          .map((m) => group(m, 2))
          .filter((span) => /^[^~\s]\S*$/u.test(span) && span.includes("/"))
          .flatMap((span) => {
            if (span.startsWith("plugins/annetaan/")) {
              return [`${i}: ${span} is a file of annetaan`];
            }
            return present.some((path) => posix.matchesGlob(path, normpath(span)))
              ? []
              : [`${i}: ${span} is no path from the repository root`];
          }),
  );

const trackedPaths = (): readonly string[] =>
  withDirectories(
    git(root, "ls-files")
      .split("\n")
      .filter((path) => path !== ""),
  );

test("the README of the drive's model names paths from the repository root, and none of annetaan", () => {
  const text = readFileSync(join(root, MODEL_README), "utf8");
  const findings = rootPathFindings(text, trackedPaths());
  assert.deepEqual(findings, [], findings.join("\n"));
});

test("a path on another base, one that names nothing and one of annetaan are findings", () => {
  const text = readFileSync(join(root, MODEL_README), "utf8");
  const n = text.split("\n").length;
  const planted = [
    "`scripts/drive.ts` and `drive.ts`, `~/.quint` and `bash tests/none.sh`",
    "`plugins/drive-issues/none.ts` and `tests/none-*`",
    "`plugins/annetaan/README.md`",
  ];
  assert.deepEqual(rootPathFindings(`${text}${planted.join("\n")}\n`, trackedPaths()), [
    `${n}: scripts/drive.ts is no path from the repository root`,
    `${n + 1}: plugins/drive-issues/none.ts is no path from the repository root`,
    `${n + 1}: tests/none-* is no path from the repository root`,
    `${n + 2}: plugins/annetaan/README.md is a file of annetaan`,
  ]);
});

const good = join(tmp, "good");
const S = join(good, "plugins/annetaan/skills");
const write = (file: string, lines: readonly string[]): void => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `${lines.join("\n")}\n`);
};

write(join(S, "one/SKILL.md"), [
  "---",
  "name: one",
  "---",
  "# One",
  "",
  "## Paths: `$ONE`",
  "",
  "**`$ONE` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.",
  "",
  "Read `$ONE/notes.md` and `two/guide.md`, then `<skills>/two/guide.md`. Write `$TMP/out.md`.",
  "Keep the user's `story.md`. Follow **A** in phase 1, in `notes.md`, **Steps** in `two/guide.md`.",
  "See [the `run` step](notes.md#the-run-step) and [`guide.md`](../two/guide.md). Then **The `run`",
  "step** in `notes.md`, and `two/guide.md`,",
  "**Steps**.",
  "[手順](notes.md#café-の手順)",
  "Roles are under $ONE/roles/.",
  "Read `<plugin>/shared/common.md`, then **Rules** in `shared/common.md`.",
  "Read `skills/two/guide.md`.",
]);
write(join(good, "plugins/annetaan/shared/common.md"), ["# Common", "", "## Rules"]);
write(join(S, "one/notes.md"), ["# Notes", "", "## A", "", "## The `run` step", "## Café の手順"]);
write(join(S, "one/roles/guide.md"), ["# Guide"]);
write(join(S, "two/SKILL.md"), [
  "---",
  "name: two",
  "---",
  "# Two",
  "",
  "## Paths: `$TWO`",
  "",
  "**`$TWO` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.",
  "",
  "The other skill writes `$ONE/missing.md`, a shell path here.",
]);
write(join(S, "two/guide.md"), ["# Guide", "", "## Steps"]);
write(join(S, "two/borrowed.md"), [
  "# Borrowed",
  "",
  "> `$ONE` in this file is `<skills>/one`.",
  "",
  "## Steps",
  "",
  "Read `$ONE/notes.md`, then **A** in `$ONE/notes.md`.",
]);
write(join(S, "workflow/SKILL.md"), [
  "---",
  "name: workflow",
  "---",
  "# Workflow",
  "",
  "Write `<WORKDIR>/design.md`, then <WORKDIR>/restarts.md, `task-1-evidence.md` and `log.md`.",
  "",
  "Read `roles/design.md`.",
  "",
  "```",
  "checks.md",
  "```",
  "Keep the user's 旧design.md.",
]);
write(join(S, "workflow/prompts/design.md"), ["Design: <WORKDIR>/design.md"]);
write(join(S, "workflow/roles/design.md"), ["# The design session"]);
write(join(good, ".gitignore"), ["build/"]);
write(join(S, "one/build/notes.md"), ["See `missing.md`, **Nope** in `gone.md`."]);
write(join(good, "plugins/annetaan/agents/helper.md"), ["# Helper"]);
write(join(good, "plugins/annetaan/README.md"), [
  "# annetaan",
  "",
  "Run `/annetaan:one`, then annetaan:two, which spawns `annetaan:helper`.",
  "",
  "## The drive moved to drive-issues",
  "",
  "`/annetaan:ex-drive` and `/annetaan:ex-deps` are now `/drive-issues:drive`.",
  "",
  "## Agents",
]);
write(join(good, "plugins/annetaan/.claude-plugin/plugin.json"), [
  "{",
  '  "description": "Runs /annetaan:one."',
  "}",
]);
write(join(good, "plugins/drive-issues/skills/drive/SKILL.md"), ["# Drive"]);
write(join(good, "plugins/drive-issues/README.md"), [
  "# drive-issues",
  "",
  "## Coming from `/annetaan:ex-drive`",
  "",
  "Stop `/annetaan:ex-drive`.",
  "",
  "### The old deps",
  "",
  "`annetaan:ex-deps` is gone.",
  "",
  "## Credits",
]);
write(join(good, "README.md"), ["# Plugins", "", "Start with `/annetaan:one`."]);
git(good, "init", "-q");

test("good", () => {
  const findings = check(good, "plugins/annetaan");
  assert.deepEqual(findings, [], findings.join("\n"));
});

test("the names of skills and agents in good", () => {
  const findings = nameFindings(good);
  assert.deepEqual(findings, [], findings.join("\n"));
});

test("a name of no skill or agent is a finding", () => {
  const copy = join(tmp, "names");
  cpSync(good, copy, { recursive: true });
  write(join(copy, "plugins/annetaan/skills/one/names.md"), [
    "Run `/annetaan:none`.",
    "Spawn annetaan:nobody.",
    "Run `/annetaan:helper`.",
    "Any agent is `annetaan:<name>`.",
    "```",
    "/annetaan:fenced",
    "```",
  ]);
  write(join(copy, "plugins/annetaan/.claude-plugin/plugin.json"), [
    "{",
    '  "description": "Runs /annetaan:gone."',
    "}",
  ]);
  write(join(copy, "README.md"), ["# Plugins", "", "Start with `/drive-issues:none`."]);
  assert.deepEqual(nameFindings(copy), [
    "README.md:3: /drive-issues:none is no skill of drive-issues",
    "plugins/annetaan/.claude-plugin/plugin.json:2: /annetaan:gone is no skill of annetaan",
    "plugins/annetaan/skills/one/names.md:1: /annetaan:none is no skill of annetaan",
    "plugins/annetaan/skills/one/names.md:2: annetaan:nobody is no skill or agent of annetaan",
    "plugins/annetaan/skills/one/names.md:3: /annetaan:helper is no skill of annetaan",
  ]);
});

test("an old name outside its migration section is a finding", () => {
  const copy = join(tmp, "migration");
  cpSync(good, copy, { recursive: true });
  write(join(copy, "plugins/drive-issues/README.md"), [
    "# drive-issues",
    "",
    "## Coming from `/annetaan:ex-drive`",
    "",
    "Stop `/annetaan:ex-drive`, then run `/drive-issues:none`.",
    "",
    "## Credits",
    "",
    "Run `/annetaan:ex-drive`.",
  ]);
  assert.deepEqual(nameFindings(copy), [
    "plugins/drive-issues/README.md:5: /drive-issues:none is no skill of drive-issues",
    "plugins/drive-issues/README.md:9: /annetaan:ex-drive is no skill of annetaan",
  ]);
});

const broken = (name: string, file: string, line: string, expect: string): void => {
  test(name, () => {
    const copy = join(tmp, name);
    cpSync(good, copy, { recursive: true });
    const path = join(copy, "plugins/annetaan/skills", file);
    const n = readFileSync(path, "utf8").split("\n").length;
    appendFileSync(path, `${line}\n`);
    const findings = check(copy, "plugins/annetaan");
    const want = `plugins/annetaan/skills/${file}:${n}: ${expect}`;
    assert.ok(
      findings.some((f) => f.includes(want)),
      `no line ${want} in:\n${findings.join("\n")}`,
    );
  });
};

broken(
  "bare",
  "one/SKILL.md",
  "Read `guide.md`.",
  "guide.md is a file of two: write it with the skill's name",
);
broken(
  "run-file",
  "workflow/SKILL.md",
  "Keep `plan.md`.",
  "plan.md is a file of the run: write it <WORKDIR>/plan.md",
);
broken(
  "run-restarts",
  "workflow/SKILL.md",
  "Read restarts.md.",
  "restarts.md is a file of the run: write it <WORKDIR>/restarts.md",
);
broken(
  "run-prompt",
  "workflow/prompts/design.md",
  "Design: design.md",
  "design.md is a file of the run: write it <WORKDIR>/design.md",
);
broken(
  "run-role",
  "workflow/roles/design.md",
  "Read `checks.md`.",
  "checks.md is a file of the run: write it <WORKDIR>/checks.md",
);
broken("qualified", "one/SKILL.md", "Read `two/none.md`.", "two/none.md does not exist");
broken("borrowed", "two/borrowed.md", "Read `$ONE/none.md`.", "$ONE/none.md does not exist");
broken(
  "borrowed-section",
  "two/borrowed.md",
  "Follow **Nope** in `$ONE/notes.md`.",
  "$ONE/notes.md has no section **Nope**",
);
broken("short", "one/SKILL.md", "Read `$ONE/none.md`.", "$ONE/none.md does not exist");
broken(
  "opening",
  "one/notes.md",
  "Read `$ONE/notes.md`.",
  "uses $ONE/ but its opening lines do not name `$ONE`",
);
broken(
  "skills",
  "one/SKILL.md",
  "Read `<skills>/two/none.md`.",
  "<skills>/two/none.md does not exist",
);
broken(
  "section",
  "one/SKILL.md",
  "Follow **Nope** in `two/guide.md`.",
  "two/guide.md has no section **Nope**",
);
broken(
  "wrapped",
  "one/SKILL.md",
  "Follow **No such** in\n`two/guide.md`.",
  "two/guide.md has no section **No such**",
);
broken("link", "one/SKILL.md", "See [it](none.md).", "link to none.md: no such file");
broken(
  "anchor",
  "one/SKILL.md",
  "See [it](notes.md#nope).",
  "link to notes.md#nope: no such anchor",
);
broken(
  "plugin",
  "one/SKILL.md",
  "Read `<plugin>/shared/none.md`.",
  "<plugin>/shared/none.md does not exist",
);
broken("skills-path", "one/SKILL.md", "Read `skills/none`.", "skills/none does not exist");
broken("shared", "one/SKILL.md", "Read `shared/none.md`.", "shared/none.md does not exist");
broken(
  "shared-section",
  "one/SKILL.md",
  "Follow **Nope** in `shared/common.md`.",
  "shared/common.md has no section **Nope**",
);
broken(
  "shared-bare",
  "one/SKILL.md",
  "Read `common.md`.",
  "common.md is a file of shared/: write it shared/common.md",
);

test("a section pointer in a form the checks do not read is a finding", () => {
  const copy = join(tmp, "unchecked-pointer");
  cpSync(good, copy, { recursive: true });
  const path = join(copy, "plugins/annetaan/skills/one/SKILL.md");
  const n = readFileSync(path, "utf8").split("\n").length;
  appendFileSync(
    path,
    [
      "Read `two/guide.md` says under **Steps**.",
      "",
      'Read `notes.md` under "A".',
      "",
      "Read the rule in `shared/common.md`",
      "  **Rules**.",
      "",
      'Read `notes.md` under "The `run`',
      '  step".',
      "",
      "Read **Steps** in `two/guide.md` and `notes.md`, **A**.",
      "",
    ].join("\n"),
  );
  const findings = check(copy, "plugins/annetaan").filter((f) =>
    f.includes("form the checks do not read"),
  );
  const at = "plugins/annetaan/skills/one/SKILL.md";
  const message = "section pointer in a form the checks do not read: write";
  assert.deepEqual(findings, [
    `${at}:${n}: ${message} **Steps** in \`two/guide.md\``,
    `${at}:${n + 2}: ${message} **A** in \`notes.md\``,
    `${at}:${n + 4}: ${message} **Rules** in \`shared/common.md\``,
    `${at}:${n + 7}: ${message} **The run step** in \`notes.md\``,
  ]);
});

test("deleted", () => {
  const copy = join(tmp, "deleted");
  cpSync(good, copy, { recursive: true });
  git(copy, "add", "-A");
  rmSync(join(copy, "plugins/annetaan/skills/two/guide.md"));
  const findings = check(copy, "plugins/annetaan");
  const want = "plugins/annetaan/skills/one/SKILL.md:10: two/guide.md does not exist";
  assert.ok(
    findings.some((f) => f.includes(want)),
    `no line ${want} in:\n${findings.join("\n")}`,
  );
});
