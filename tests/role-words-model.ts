import { posix } from "node:path";
import { declaredName, openingOf, rootsOf, splitLines } from "./skill-roots.ts";

export type RoleKind = "main" | "role";

export type RoleSpec = {
  readonly name: string;
  readonly entry: string;
  readonly kind: RoleKind;
};

export type FileWords = {
  readonly path: string;
  readonly words: number;
};

export type RoleReport = {
  readonly role: string;
  readonly entry: string;
  readonly totalWords: number;
  readonly files: readonly FileWords[];
};

const PLUGIN = "plugins/annetaan";
const SKILLS = `${PLUGIN}/skills`;
const SHARED = `${PLUGIN}/shared/`;

export const ROLES: readonly RoleSpec[] = [
  { name: "workflow main", entry: `${SKILLS}/workflow/SKILL.md`, kind: "main" },
  { name: "design", entry: `${SKILLS}/workflow/roles/design.md`, kind: "role" },
  { name: "implementation", entry: `${SKILLS}/workflow/roles/work.md`, kind: "role" },
  { name: "seat", entry: `${SKILLS}/workflow/roles/review.md`, kind: "role" },
  { name: "pj planner", entry: `${SKILLS}/pj-plan/roles/plan.md`, kind: "role" },
  { name: "issue writer", entry: `${SKILLS}/pj-auto/roles/issue.md`, kind: "role" },
  { name: "project reviewer", entry: `${SKILLS}/pj-auto/roles/review.md`, kind: "role" },
];

const NAME = "[A-Za-z_][A-Za-z0-9_]*";
const PATH = "[A-Za-z0-9._/-]";
const SPAN = /(`+)(.+?)\1/g;
const LINK = /\]\(([^)\s#]+)/g;
const PLACEHOLDER_PATH = new RegExp(`<(?:plugin|skills)>/${PATH}+\\.md`, "g");
const SHORT = new RegExp(`^\\$(${NAME})/(.*)$`);
const SKILL_FILE = new RegExp(`^${SKILLS}/([^/]+)/SKILL\\.md$`);
const OWN = new RegExp(`^${SKILLS}/([^/]+)/`);

export const wordCount = (text: string): number =>
  text.trim() === "" ? 0 : text.trim().split(/\s+/).length;

const referencesOf = (
  path: string,
  text: string,
  files: ReadonlyMap<string, string>,
  skills: ReadonlySet<string>,
  declares: ReadonlyMap<string, string>,
): readonly string[] => {
  const own = OWN.exec(path)?.[1] ?? null;
  const skill = own !== null && skills.has(own) ? own : null;
  const lines = splitLines(text);
  const roots = rootsOf(skill, openingOf(lines), declares);

  const resolve = (target: string): string | null => {
    const short = SHORT.exec(target);
    const root = short === null ? undefined : roots.get(short[1] ?? "");
    if (short !== null) {
      return root === undefined ? null : posix.join(SKILLS, root, short[2] ?? "");
    }
    if (target.startsWith("<plugin>/")) {
      return posix.join(PLUGIN, target.slice("<plugin>/".length));
    }
    if (target.startsWith("<skills>/")) {
      return posix.join(SKILLS, target.slice("<skills>/".length));
    }
    if (target.startsWith("shared/")) {
      return posix.join(PLUGIN, target);
    }
    if (target.includes("/") && skills.has(target.split("/")[0] ?? "")) {
      return posix.join(SKILLS, target);
    }
    if (skill === null || target.startsWith("<") || target.startsWith("/")) {
      return null;
    }
    const nearby = posix.join(posix.dirname(path), target);
    const inSkill = posix.join(SKILLS, skill, target);
    return [nearby, inSkill].find((candidate) => files.has(candidate)) ?? null;
  };

  const shortPaths = [...roots.keys()].map((name) => new RegExp(`\\$${name}/${PATH}+\\.md`, "g"));
  const targets = lines
    .filter(({ fenced }) => !fenced)
    .flatMap(({ line }) => [
      ...[...line.matchAll(SPAN)].map((m) => (m[2] ?? "").trim()),
      ...[...line.matchAll(LINK)].map((m) => m[1] ?? ""),
      ...[...line.matchAll(PLACEHOLDER_PATH)].map((m) => m[0]),
      ...shortPaths.flatMap((pattern) => [...line.matchAll(pattern)].map((m) => m[0])),
    ])
    .filter((target) => target.endsWith(".md"));

  return [
    ...new Set(
      targets.flatMap((target) => {
        const resolved = resolve(target);
        return resolved !== null && files.has(resolved) ? [resolved] : [];
      }),
    ),
  ];
};

export const measureRoles = (
  files: ReadonlyMap<string, string>,
  roles: readonly RoleSpec[] = ROLES,
): readonly RoleReport[] => {
  const skills = new Set(
    [...files.keys()].flatMap((path) => {
      const name = SKILL_FILE.exec(path)?.[1];
      return name === undefined ? [] : [name];
    }),
  );
  const declares = new Map(
    [...skills].flatMap((skill): (readonly [string, string])[] => {
      const name = declaredName(files.get(`${SKILLS}/${skill}/SKILL.md`) ?? "");
      return name === undefined ? [] : [[skill, name]];
    }),
  );
  const textOf = (path: string): string => {
    const text = files.get(path);
    if (text === undefined) {
      throw new Error(`${path} does not exist`);
    }
    return text;
  };
  const refs = (path: string): readonly string[] =>
    referencesOf(path, textOf(path), files, skills, declares).filter(
      (ref) => !ref.includes("/prompts/"),
    );

  return roles.map(({ name, entry, kind }) => {
    const skillDir = `${SKILLS}/${OWN.exec(entry)?.[1] ?? ""}/`;
    const found = new Set([entry]);
    if (kind === "main") {
      const queue = [entry];
      for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
        for (const ref of refs(current)) {
          if (found.has(ref) || ref.startsWith(`${skillDir}roles/`)) {
            continue;
          }
          if (ref.startsWith(skillDir)) {
            found.add(ref);
            queue.push(ref);
          } else if (ref.startsWith(SHARED)) {
            found.add(ref);
          }
        }
      }
    } else {
      for (const ref of refs(entry)) {
        if (ref.startsWith(SHARED) || ref.startsWith(skillDir)) {
          found.add(ref);
        }
      }
    }
    const counted = [...found]
      .map((path) => ({ path, words: wordCount(textOf(path)) }))
      .toSorted((a, b) => b.words - a.words || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return {
      role: name,
      entry,
      totalWords: counted.reduce((sum, { words }) => sum + words, 0),
      files: counted,
    };
  });
};

export const formatTable = (reports: readonly RoleReport[]): string => {
  const width = Math.max(1, ...reports.map(({ totalWords }) => String(totalWords).length));
  const row = (words: number, path: string, suffix = ""): string =>
    `  ${String(words).padStart(width)}  ${path}${suffix}\n`;
  const roles = reports.map(
    ({ role, entry, totalWords, files }) =>
      `${role}: ${totalWords} words in ${files.length} files (${entry})\n${files
        .map(({ path, words }) => row(words, path))
        .join("")}`,
  );
  const readers = new Map<string, { readonly words: number; readonly roles: readonly string[] }>();
  for (const { role, files } of reports) {
    for (const { path, words } of files) {
      readers.set(path, { words, roles: [...(readers.get(path)?.roles ?? []), role] });
    }
  }
  const heaviest = [...readers]
    .toSorted(([a, x], [b, y]) => y.words - x.words || (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, { words, roles: by }]) => row(words, path, ` (${by.join(", ")})`));
  return `${roles.join("\n")}\nFiles by words, with the roles that read each:\n${heaviest.join("")}`;
};
