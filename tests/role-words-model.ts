import { posix } from "node:path";
import { declaredName, openingOf, rootsOf, splitLines } from "./skill-roots.ts";

export type ReadTarget = {
  readonly path: string;
  readonly sections?: readonly string[];
};

export type RoleSpec = {
  readonly name: string;
  readonly entry: string;
  readonly always: readonly ReadTarget[];
  readonly may: readonly ReadTarget[];
  readonly notRead: readonly string[];
};

export type Ceilings = Readonly<Record<string, number>>;

export type ReadWords = {
  readonly path: string;
  readonly section?: string;
  readonly words: number;
};

export type RoleReport = {
  readonly role: string;
  readonly entry: string;
  readonly alwaysWords: number;
  readonly mayWords: number;
  readonly always: readonly ReadWords[];
  readonly may: readonly ReadWords[];
};

export type Finding =
  | {
      readonly role: string;
      readonly kind: "missing-file" | "missing-section" | "unclassified" | "stale" | "duplicate";
      readonly path: string;
      readonly from?: string;
      readonly section?: string;
    }
  | {
      readonly role: string;
      readonly kind: "over-ceiling";
      readonly words: number;
      readonly ceiling: number;
    }
  | {
      readonly role: string;
      readonly kind: "missing-ceiling" | "unknown-ceiling";
    };

type PathFinding = Extract<Finding, { readonly path: string }>;

const PLUGIN = "plugins/annetaan";
const SKILLS = `${PLUGIN}/skills`;
const SH = `${PLUGIN}/shared`;
const WF = `${SKILLS}/workflow`;
const PA = `${SKILLS}/pj-auto`;
const PP = `${SKILLS}/pj-plan`;
const PR = `${SKILLS}/pj-roadmap`;
const EX = `${SKILLS}/ex-workflow`;
const EPA = `${SKILLS}/ex-pj-auto`;

const JUDGEMENT_FOR_WORKFLOW: ReadTarget = {
  path: `${SH}/judgement.md`,
  sections: ["A refused command", "After two failed fixes"],
};

const JUDGEMENT_DESIGN: ReadTarget = {
  path: `${SH}/judgement.md`,
  sections: [
    "Reading this file",
    "For design",
    "What a human is asked",
    "Model decisions",
    "Experiments",
    "Assumptions",
    "Why existing behaviour is there",
    "Remove before adding",
    "As if it was always required",
    "Reader load",
    "Language and runtime",
    "Effects at the edges",
    "Arguments stay as given",
    "Comments",
    "Documents",
    "Every call has a row",
    "Where to split",
    "Interfaces between tasks",
    "No transitional code",
    "Existing workarounds",
    "Root cause",
    "A refused command",
    "After two failed fixes",
    "A lesson becomes a check",
    "Done means shown",
  ],
};

const ROLE_LIST: readonly RoleSpec[] = [
  {
    name: "workflow standalone",
    entry: `${WF}/SKILL.md`,
    always: [
      { path: `${WF}/standalone.md` },
      { path: `${WF}/worktree.md` },
      { path: `${WF}/loop.md` },
      { path: `${WF}/finish.md` },
      { path: `${SH}/level.md` },
    ],
    may: [
      { path: `${WF}/express.md` },
      { path: `${WF}/ask.md` },
      { path: `${WF}/merge-task.md` },
      { path: `${WF}/recover.md` },
      { path: `${WF}/review-files.md`, sections: ["A draft", "A review round"] },
      JUDGEMENT_FOR_WORKFLOW,
      {
        path: `${SH}/between-skills.md`,
        sections: ["Commands", "Issues in a report", "Labels", "A question to try"],
      },
    ],
    notRead: [
      `${WF}/from-pr.md`,
      `${WF}/from-resume.md`,
      `${WF}/roles/work.md`,
      `${PA}/SKILL.md`,
      `${PA}/steps/run-issue.md`,
      `${PA}/steps/run-sync.md`,
      `${SH}/state.md`,
    ],
  },
  {
    name: "ex-workflow main",
    entry: `${EX}/SKILL.md`,
    always: [
      { path: `${WF}/SKILL.md` },
      { path: `${WF}/standalone.md` },
      { path: `${WF}/express.md` },
      { path: `${WF}/worktree.md` },
      { path: `${WF}/loop.md` },
      { path: `${WF}/finish.md` },
      { path: `${SH}/level.md` },
    ],
    may: [
      { path: `${WF}/from-pr.md` },
      { path: `${WF}/merge-task.md` },
      { path: `${WF}/recover.md` },
      { path: `${WF}/review-files.md`, sections: ["A draft", "A review round"] },
      JUDGEMENT_FOR_WORKFLOW,
      {
        path: `${SH}/between-skills.md`,
        sections: ["Commands", "Issues in a report", "Labels", "A question to try"],
      },
      { path: `${SKILLS}/cleanup/SKILL.md`, sections: ["Report to the user"] },
    ],
    notRead: [
      `${WF}/ask.md`,
      `${WF}/from-resume.md`,
      `${WF}/roles/work.md`,
      `${PA}/steps/run-issue.md`,
      `${PA}/steps/run-sync.md`,
      `${SH}/state.md`,
    ],
  },
  {
    name: "workflow from-pr",
    entry: `${WF}/SKILL.md`,
    always: [
      { path: `${WF}/from-pr.md` },
      { path: `${WF}/worktree.md` },
      { path: `${SH}/level.md` },
    ],
    may: [
      { path: `${WF}/merge-task.md` },
      { path: `${WF}/loop.md` },
      { path: `${WF}/recover.md` },
      { path: `${WF}/review-files.md`, sections: ["A draft", "A review round"] },
      JUDGEMENT_FOR_WORKFLOW,
      { path: `${SH}/between-skills.md`, sections: ["Commands", "Issues in a report"] },
    ],
    notRead: [
      `${WF}/standalone.md`,
      `${WF}/express.md`,
      `${WF}/ask.md`,
      `${WF}/from-resume.md`,
      `${WF}/finish.md`,
      `${WF}/roles/work.md`,
      `${PA}/steps/run-issue.md`,
      `${PA}/steps/run-sync.md`,
    ],
  },
  {
    name: "workflow from-resume",
    entry: `${WF}/SKILL.md`,
    always: [
      { path: `${WF}/from-resume.md` },
      { path: `${WF}/recover.md` },
      { path: `${WF}/worktree.md` },
    ],
    may: [
      { path: `${WF}/standalone.md` },
      { path: `${WF}/express.md` },
      { path: `${WF}/ask.md` },
      { path: `${WF}/from-pr.md` },
      { path: `${WF}/loop.md` },
      { path: `${WF}/merge-task.md` },
      { path: `${WF}/finish.md` },
      { path: `${WF}/review-files.md`, sections: ["A draft", "A review round"] },
      { path: `${SH}/level.md` },
      JUDGEMENT_FOR_WORKFLOW,
      {
        path: `${SH}/between-skills.md`,
        sections: ["Commands", "Issues in a report", "Labels", "A question to try"],
      },
    ],
    notRead: [
      `${WF}/roles/work.md`,
      `${PA}/SKILL.md`,
      `${PA}/steps/run-issue.md`,
      `${PA}/steps/run-sync.md`,
      `${SH}/state.md`,
    ],
  },
  {
    name: "pj-auto main",
    entry: `${PA}/SKILL.md`,
    always: [
      { path: `${SH}/level.md` },
      {
        path: `${SH}/between-skills.md`,
        sections: ["Commands", "Picking the project", "Comments", "Issues in a report"],
      },
    ],
    may: [
      {
        path: `${SH}/between-skills.md`,
        sections: [
          "The base branch",
          "Labels",
          "Titles",
          "The handover comment",
          "Pull requests",
          "Writing to GitHub",
        ],
      },
      {
        path: `${SH}/state.md`,
        sections: [
          "Reading a project",
          "When a project is merged",
          "When an issue is ready",
          "When an issue is workable",
          "What comes next",
          "Is the body still current?",
        ],
      },
      {
        path: `${SH}/format.md`,
        sections: [
          "Projects",
          "Relationships",
          "The parent issue body",
          "The run order",
          "The sub-issue body",
          "The file list",
          "Declared breakage",
          "The title",
          "Decisions",
          "Stubs",
          "The roadmap task",
          "What the lint checks",
          "The split",
          "Fixed tokens",
          "Writing bodies",
        ],
      },
      { path: `${PA}/express.md` },
      { path: `${PA}/steps/split.md` },
      { path: `${PA}/steps/doctor.md` },
      { path: `${PA}/steps/issue.md` },
      { path: `${PA}/steps/project-pr.md` },
      { path: `${PA}/steps/run-issue.md` },
      { path: `${PA}/steps/run-sync.md` },
      { path: `${WF}/ask.md` },
      {
        path: `${WF}/SKILL.md`,
        sections: [
          "Paths: $FLOW",
          "The level",
          "Agents",
          "The prompts",
          "Sending to the design session",
          "Begin",
          "The run's files",
          "A question to the user",
          "Rules for the whole flow",
        ],
      },
      { path: `${WF}/recover.md` },
      { path: `${WF}/loop.md` },
      { path: `${WF}/finish.md` },
      { path: `${WF}/merge-task.md` },
      { path: `${WF}/review-files.md`, sections: ["A draft", "A review round"] },
      {
        path: `${WF}/worktree.md`,
        sections: [
          "The start check",
          "The worktree",
          "Files .worktreeinclude does not name",
          "Sharing .worktreeinclude",
          "Ending with nothing changed",
        ],
      },
      {
        path: `${SH}/judgement.md`,
        sections: [
          "A refused command",
          "After two failed fixes",
          "Assumptions",
          "What a human is asked",
          "Where to split",
          "Why existing behaviour is there",
          "No transitional code",
        ],
      },
    ],
    notRead: [
      `${PA}/roles/split.md`,
      `${PA}/roles/review.md`,
      `${PA}/roles/issue.md`,
      `${WF}/roles/design.md`,
      `${WF}/roles/work.md`,
      `${WF}/standalone.md`,
      `${WF}/express.md`,
      `${WF}/from-pr.md`,
      `${WF}/from-resume.md`,
    ],
  },
  {
    name: "pj-plan main",
    entry: `${PP}/SKILL.md`,
    always: [
      {
        path: `${SH}/format.md`,
        sections: ["Projects", "Relationships", "The parent issue body", "Writing bodies"],
      },
      { path: `${SH}/between-skills.md`, sections: ["Commands", "Issues in a report"] },
      { path: `${SH}/level.md` },
    ],
    may: [
      { path: `${SH}/format.md`, sections: ["The roadmap file"] },
      {
        path: `${SH}/between-skills.md`,
        sections: ["The base branch", "Labels", "Writing to GitHub", "A question to try"],
      },
      {
        path: `${SH}/judgement.md`,
        sections: [
          "What a human is asked",
          "Assumptions",
          "Why existing behaviour is there",
          "Where to split",
          "No transitional code",
        ],
      },
    ],
    notRead: [`${PP}/roles/plan.md`, `${SH}/state.md`, `${PA}/steps/issue.md`],
  },
  {
    name: "pj-roadmap main",
    entry: `${PR}/SKILL.md`,
    always: [
      {
        path: `${WF}/worktree.md`,
        sections: ["The start check", "The worktree"],
      },
      { path: `${SH}/format.md`, sections: ["The roadmap file", "Writing bodies"] },
      { path: `${SH}/between-skills.md`, sections: ["Issues in a report"] },
    ],
    may: [
      {
        path: `${WF}/worktree.md`,
        sections: [
          "Files .worktreeinclude does not name",
          "Sharing .worktreeinclude",
          "Ending with nothing changed",
        ],
      },
    ],
    notRead: [`${WF}/SKILL.md`, `${WF}/standalone.md`, `${WF}/recover.md`, `${SH}/state.md`],
  },
  {
    name: "design",
    entry: `${WF}/roles/design.md`,
    always: [JUDGEMENT_DESIGN],
    may: [
      { path: `${SH}/format.md` },
      { path: `${SH}/typescript.md` },
      { path: `${WF}/roles/work.md`, sections: ["Work outside the task"] },
    ],
    notRead: [`${SH}/between-skills.md`, `${SH}/state.md`, `${PA}/steps/project-pr.md`],
  },
  {
    name: "design review",
    entry: `${WF}/roles/design-review.md`,
    always: [{ path: `${SH}/judgement.md`, sections: ["A refused command"] }],
    may: [],
    notRead: [],
  },
  {
    name: "implementation",
    entry: `${WF}/roles/work.md`,
    always: [
      {
        path: `${SH}/judgement.md`,
        sections: [
          "Reading this file",
          "For implementation",
          "Model decisions",
          "Assumptions",
          "Why existing behaviour is there",
          "Remove before adding",
          "As if it was always required",
          "Reader load",
          "Language and runtime",
          "Effects at the edges",
          "Arguments stay as given",
          "Comments",
          "No transitional code",
          "Existing workarounds",
          "Root cause",
          "A refused command",
          "After two failed fixes",
          "A lesson becomes a check",
          "Done means shown",
          "Proven by a run",
        ],
      },
      {
        path: `${WF}/review-files.md`,
        sections: ["Names", "An evidence file", "A reply", "The lint"],
      },
    ],
    may: [{ path: `${SH}/typescript.md` }],
    notRead: [],
  },
  {
    name: "seat",
    entry: `${WF}/roles/review.md`,
    always: [
      {
        path: `${SH}/judgement.md`,
        sections: [
          "Reading this file",
          "For review",
          "Assumptions",
          "Why existing behaviour is there",
          "As if it was always required",
          "Effects at the edges",
          "Arguments stay as given",
          "Comments",
          "No transitional code",
          "Existing workarounds",
          "Root cause",
          "A refused command",
          "A lesson becomes a check",
          "Done means shown",
          "Proven by a run",
        ],
      },
      {
        path: `${WF}/review-files.md`,
        sections: ["Names", "A probe", "A seat file", "The decisions file", "The lint"],
      },
    ],
    may: [
      { path: `${WF}/review-files.md`, sections: ["A review round"] },
      { path: `${SH}/typescript.md` },
    ],
    notRead: [],
  },
  {
    name: "pj planner",
    entry: `${PP}/roles/plan.md`,
    always: [
      {
        path: `${SH}/format.md`,
        sections: [
          "Where each section applies",
          "Projects",
          "The parent issue body",
          "Behaviour kept under a changed assumption",
          "Shared state and model decisions",
          "Decisions",
          "Fixed tokens",
          "Writing bodies",
        ],
      },
      JUDGEMENT_DESIGN,
    ],
    may: [{ path: `${SH}/typescript.md` }],
    notRead: [`${SH}/between-skills.md`, `${SH}/state.md`],
  },
  {
    name: "split planner",
    entry: `${PA}/roles/split.md`,
    always: [
      {
        path: `${SH}/format.md`,
        sections: [
          "Where each section applies",
          "Projects",
          "The parent issue body",
          "Behaviour kept under a changed assumption",
          "Shared state and model decisions",
          "Declared breakage",
          "Decisions",
          "The roadmap task",
          "The split",
          "Fixed tokens",
          "Writing bodies",
        ],
      },
      JUDGEMENT_DESIGN,
    ],
    may: [
      {
        path: `${SH}/between-skills.md`,
        sections: ["Comments", "The base branch", "Pull requests"],
      },
      { path: `${SH}/typescript.md` },
    ],
    notRead: [`${SH}/state.md`, `${PA}/SKILL.md`, `${PA}/steps/project-pr.md`, `${PA}/express.md`],
  },
  {
    name: "issue writer",
    entry: `${PA}/roles/issue.md`,
    always: [
      {
        path: `${SH}/format.md`,
        sections: [
          "Where each section applies",
          "Projects",
          "The parent issue body",
          "Behaviour kept under a changed assumption",
          "The sub-issue body",
          "The file list",
          "Shared state and model decisions",
          "Declared breakage",
          "The title",
          "Decisions",
          "Stubs",
          "The roadmap task",
          "What the lint checks",
          "The split",
          "Fixed tokens",
          "Writing bodies",
        ],
      },
      JUDGEMENT_DESIGN,
    ],
    may: [{ path: `${SH}/typescript.md` }],
    notRead: [`${SH}/between-skills.md`, `${SH}/state.md`, `${PA}/steps/project-pr.md`],
  },
  {
    name: "project reviewer",
    entry: `${PA}/roles/review.md`,
    always: [
      {
        path: `${SH}/format.md`,
        sections: [
          "Where each section applies",
          "Projects",
          "Relationships",
          "The parent issue body",
          "Behaviour kept under a changed assumption",
          "The run order",
          "The sub-issue body",
          "The file list",
          "Shared state and model decisions",
          "Declared breakage",
          "The title",
          "Decisions",
          "Stubs",
          "The roadmap task",
          "What the lint checks",
          "The split",
          "Fixed tokens",
          "Writing bodies",
        ],
      },
      { path: `${SH}/state.md` },
      {
        path: `${SH}/judgement.md`,
        sections: [
          "Reading this file",
          "For project review",
          "What a human is asked",
          "Model decisions",
          "Assumptions",
          "Why existing behaviour is there",
          "As if it was always required",
          "Comments",
          "Where to split",
          "No transitional code",
          "Root cause",
          "A lesson becomes a check",
        ],
      },
    ],
    may: [
      {
        path: `${SH}/between-skills.md`,
        sections: [
          "Blockers",
          "Writing to GitHub",
          "The base branch",
          "Titles",
          "Labels",
          "Comments",
          "Pull requests",
          "Commands",
        ],
      },
    ],
    notRead: [
      `${SH}/typescript.md`,
      `${PA}/SKILL.md`,
      `${PA}/steps/doctor.md`,
      `${PA}/steps/issue.md`,
      `${PA}/steps/project-pr.md`,
      `${PA}/express.md`,
    ],
  },
];

const exPjAuto = (pjAuto: RoleSpec): RoleSpec => ({
  name: "ex-pj-auto main",
  entry: `${EPA}/SKILL.md`,
  always: [{ path: `${PA}/SKILL.md` }, { path: `${PA}/express.md` }, ...pjAuto.always],
  may: [
    ...pjAuto.may.filter(({ path }) => path !== `${PA}/express.md`),
    { path: `${SKILLS}/cleanup/SKILL.md`, sections: ["The cleanup", "Report to the user"] },
  ],
  notRead: pjAuto.notRead,
});

export const ROLES: readonly RoleSpec[] = ROLE_LIST.flatMap((role) =>
  role.name === "pj-auto main" ? [role, exPjAuto(role)] : [role],
);

const NAME = "[A-Za-z_][A-Za-z0-9_]*";
const PATH = "[A-Za-z0-9._/-]";
const SPAN = /(`+)(.+?)\1/g;
const LINK = /\]\(([^)\s#]+)/g;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const PLACEHOLDER_PATH = new RegExp(`<(?:plugin|skills)>/${PATH}+\\.md`, "g");
const SHORT = new RegExp(`^\\$(${NAME})/(.*)$`);
const SKILL_FILE = new RegExp(`^${SKILLS}/([^/]+)/SKILL\\.md$`);
const OWN = new RegExp(`^${SKILLS}/([^/]+)/`);
const OWNED = /`([a-z][a-z0-9-]*)`'s `([^`\n]+\.md)`/g;
const POINTER_IN = /\*\*([^*]+)\*\*\s+in\s+`([^`\n]+\.md)`/g;
const POINTER_AFTER = /`([^`\n]+\.md)`,\s+\*\*([^*]+)\*\*/g;

export const wordCount = (text: string): number =>
  text.trim() === "" ? 0 : text.trim().split(/\s+/).length;

const norm = (s: string): string => s.replaceAll("`", "").replace(/\s+/g, " ").trim();

export const sectionText = (text: string, heading: string): string | null => {
  const lines = splitLines(text);
  const levelOf = (index: number): number | null => {
    const line = lines[index];
    const match = line === undefined || line.fenced ? null : HEADING.exec(line.line);
    return match === null ? null : (match[1] ?? "").length;
  };
  const start = lines.findIndex(({ line, fenced }) => {
    const match = fenced ? null : HEADING.exec(line);
    return match !== null && norm(match[2] ?? "") === norm(heading);
  });
  if (start === -1) {
    return null;
  }
  const level = levelOf(start) ?? 0;
  const next = lines.findIndex((_, index) => index > start && (levelOf(index) ?? 7) <= level);
  return lines
    .slice(start, next === -1 ? lines.length : next)
    .map(({ line }) => line)
    .join("\n");
};

const headingsOf = (text: string): readonly string[] =>
  splitLines(text).flatMap(({ line, fenced }) => {
    const match = fenced ? null : HEADING.exec(line);
    return match === null ? [] : [norm(match[2] ?? "")];
  });

type Skills = {
  readonly skills: ReadonlySet<string>;
  readonly declares: ReadonlyMap<string, string>;
};

const skillsOf = (files: ReadonlyMap<string, string>): Skills => {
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
  return { skills, declares };
};

type SectionRef = { readonly path: string; readonly section: string };

type References = { readonly files: readonly string[]; readonly sections: readonly SectionRef[] };

const referencesOf = (
  path: string,
  text: string,
  files: ReadonlyMap<string, string>,
  { skills, declares }: Skills,
): References => {
  const own = OWN.exec(path)?.[1] ?? null;
  const skill = own !== null && skills.has(own) ? own : null;
  const roots = rootsOf(skill, openingOf(splitLines(files.get(path) ?? text)), declares);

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
    if (target.startsWith("<") || target.startsWith("/")) {
      return null;
    }
    const nearby = posix.join(posix.dirname(path), target);
    const inSkill = skill === null ? [] : [posix.join(SKILLS, skill, target)];
    return [nearby, ...inSkill].find((candidate) => files.has(candidate)) ?? null;
  };

  const shortPaths = [...roots.keys()].map((name) => new RegExp(`\\$${name}/${PATH}+\\.md`, "g"));
  const prose = splitLines(text)
    .filter(({ fenced }) => !fenced)
    .map(({ line }) => line);
  const targets = prose
    .flatMap((line) => [
      ...[...line.matchAll(SPAN)].map((m) => (m[2] ?? "").trim()),
      ...[...line.matchAll(LINK)].map((m) => m[1] ?? ""),
      ...[...line.matchAll(PLACEHOLDER_PATH)].map((m) => m[0]),
      ...[...line.matchAll(OWNED)].map((m) => `${m[1] ?? ""}/${m[2] ?? ""}`),
      ...shortPaths.flatMap((pattern) => [...line.matchAll(pattern)].map((m) => m[0])),
    ])
    .filter((target) => target.endsWith(".md"));

  const joined = prose.join("\n");
  const pointers = [
    ...[...joined.matchAll(POINTER_IN)].map((m) => ({ section: m[1] ?? "", target: m[2] ?? "" })),
    ...[...joined.matchAll(POINTER_AFTER)].map((m) => ({
      section: m[2] ?? "",
      target: m[1] ?? "",
    })),
  ].flatMap(({ section, target }): SectionRef[] => {
    const resolved = resolve(target);
    const found = resolved === null ? undefined : files.get(resolved);
    return resolved === null || found === undefined || sectionText(found, section) === null
      ? []
      : [{ path: resolved, section: norm(section) }];
  });

  return {
    files: [
      ...new Set(
        targets.flatMap((target) => {
          const resolved = resolve(target);
          return resolved !== null &&
            resolved !== path &&
            !resolved.includes("/prompts/") &&
            files.has(resolved)
            ? [resolved]
            : [];
        }),
      ),
    ],
    sections: pointers,
  };
};

type ReadText = { readonly path: string; readonly text: string };

const readTexts = (
  files: ReadonlyMap<string, string>,
  targets: readonly ReadTarget[],
): readonly ReadText[] =>
  targets.flatMap(({ path, sections }) => {
    const text = files.get(path);
    if (text === undefined) {
      return [];
    }
    if (sections === undefined) {
      return [{ path, text }];
    }
    return sections.flatMap((section) => {
      const found = sectionText(text, section);
      return found === null ? [] : [{ path, text: found }];
    });
  });

const repeated = (values: readonly string[]): readonly string[] => [
  ...new Set(values.filter((value, index) => values.indexOf(value) !== index)),
];

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const measure = (
  files: ReadonlyMap<string, string>,
  targets: readonly ReadTarget[],
): readonly ReadWords[] =>
  targets
    .flatMap(({ path, sections }): ReadWords[] => {
      const text = files.get(path);
      if (text === undefined) {
        throw new Error(`${path} does not exist`);
      }
      if (sections === undefined) {
        return [{ path, words: wordCount(text) }];
      }
      return sections.map((section) => {
        const found = sectionText(text, section);
        if (found === null) {
          throw new Error(`${path} has no section ${section}`);
        }
        return { path, section, words: wordCount(found) };
      });
    })
    .toSorted(
      (a, b) =>
        b.words - a.words ||
        compareText(a.path, b.path) ||
        compareText(a.section ?? "", b.section ?? ""),
    );

const sum = (reads: readonly ReadWords[]): number =>
  reads.reduce((total, { words }) => total + words, 0);

const checkRole = (
  files: ReadonlyMap<string, string>,
  context: Skills,
  { name: role, entry, always, may, notRead }: RoleSpec,
  ceiling: number | undefined,
): readonly Finding[] => {
  const targets = [...always, ...may];
  const classified = new Set([...targets.map(({ path }) => path), ...notRead]);

  const missingFiles = [entry, ...classified]
    .filter((path) => !files.has(path))
    .map((path): PathFinding => ({ role, kind: "missing-file", path }));

  const missingSectionsOf = (reads: readonly ReadTarget[]): readonly PathFinding[] =>
    reads.flatMap(({ path, sections }): PathFinding[] => {
      const text = files.get(path);
      if (sections === undefined || text === undefined) {
        return [];
      }
      if (sections.length === 0) {
        return [{ role, kind: "missing-section", path }];
      }
      return sections
        .filter((section) => sectionText(text, section) === null)
        .map((section) => ({ role, kind: "missing-section", path, section }));
    });
  const missingAlwaysSections = missingSectionsOf(always);
  const missingSections = [...missingAlwaysSections, ...missingSectionsOf(may)];

  const targetPaths = targets.map(({ path }) => path);
  const wholePaths = targets
    .filter(({ sections }) => sections === undefined)
    .map(({ path }) => path);
  const duplicatePaths = new Set([
    ...(targetPaths.includes(entry) || notRead.includes(entry) ? [entry] : []),
    ...notRead.filter((path) => targetPaths.includes(path)),
    ...repeated(notRead),
    ...wholePaths.filter((path) => targetPaths.filter((other) => other === path).length > 1),
  ]);
  const duplicateSections = [...new Set(targetPaths)].flatMap((path) =>
    repeated(
      targets.filter((target) => target.path === path).flatMap(({ sections }) => sections ?? []),
    ).map((section): PathFinding => ({ role, kind: "duplicate", path, section })),
  );
  const duplicates = [
    ...[...duplicatePaths].map((path): PathFinding => ({
      role,
      kind: "duplicate",
      path,
    })),
    ...duplicateSections,
  ];

  const read = [...readTexts(files, [{ path: entry }]), ...readTexts(files, targets)];
  const found = read.map(({ path, text }) => ({
    from: path,
    ...referencesOf(path, text, files, context),
  }));
  const references = found.flatMap(({ from, files: refs }) =>
    refs.filter((ref) => ref !== entry).map((ref) => ({ ref, from })),
  );
  const bySections = new Map(
    [...new Set(targetPaths)]
      .filter((path) => path !== entry && !wholePaths.includes(path))
      .map((path) => [
        path,
        new Set(
          readTexts(
            files,
            targets.filter((target) => target.path === path),
          ).flatMap(({ text }) => headingsOf(text)),
        ),
      ]),
  );
  const unclassified = [
    ...new Map(
      [
        ...references
          .filter(({ ref }) => !classified.has(ref))
          .map(({ ref, from }): PathFinding => ({
            role,
            kind: "unclassified",
            path: ref,
            from,
          })),
        ...found.flatMap(({ from, sections }) =>
          sections
            .filter(({ path, section }) => bySections.get(path)?.has(section) === false)
            .map(({ path, section }): PathFinding => ({
              role,
              kind: "unclassified",
              path,
              section,
              from,
            })),
        ),
      ].map((finding): readonly [string, PathFinding] => [
        `${finding.path}\n${finding.section ?? ""}\n${finding.from ?? ""}`,
        finding,
      ]),
    ).values(),
  ];
  const seen = new Set(references.map(({ ref }) => ref));
  const stale = [...classified]
    .filter((path) => path !== entry && files.has(path) && !seen.has(path))
    .map((path): PathFinding => ({ role, kind: "stale", path }));

  const classifications = [
    ...missingFiles,
    ...missingSections,
    ...duplicates,
    ...unclassified,
    ...stale,
  ];
  if (ceiling === undefined) {
    return [...classifications, { role, kind: "missing-ceiling" }];
  }
  const alwaysMissing =
    [entry, ...always.map(({ path }) => path)].some((path) => !files.has(path)) ||
    missingAlwaysSections.length > 0;
  if (alwaysMissing) {
    return classifications;
  }
  const words = sum(measure(files, [{ path: entry }, ...always]));
  return words > ceiling
    ? [...classifications, { role, kind: "over-ceiling", words, ceiling }]
    : classifications;
};

export const checkRoles = (
  files: ReadonlyMap<string, string>,
  ceilings: Ceilings,
  roles: readonly RoleSpec[] = ROLES,
): readonly Finding[] => {
  const context = skillsOf(files);
  const names = new Set(roles.map(({ name }) => name));
  return [
    ...roles.flatMap((role) =>
      checkRole(
        files,
        context,
        role,
        Object.hasOwn(ceilings, role.name) ? ceilings[role.name] : undefined,
      ),
    ),
    ...Object.keys(ceilings)
      .filter((name) => !names.has(name))
      .map((role): Finding => ({ role, kind: "unknown-ceiling" })),
  ];
};

export const measureRoles = (
  files: ReadonlyMap<string, string>,
  roles: readonly RoleSpec[] = ROLES,
): readonly RoleReport[] =>
  roles.map(({ name, entry, always, may }) => {
    const alwaysRead = measure(files, [{ path: entry }, ...always]);
    const mayRead = measure(files, may);
    return {
      role: name,
      entry,
      alwaysWords: sum(alwaysRead),
      mayWords: sum(mayRead),
      always: alwaysRead,
      may: mayRead,
    };
  });

const labelOf = ({ path, section }: { readonly path: string; readonly section?: string }): string =>
  section === undefined ? path : `${path} # ${section}`;

export const formatTable = (reports: readonly RoleReport[]): string => {
  const width = Math.max(
    1,
    ...reports.flatMap(({ alwaysWords, mayWords }) => [
      String(alwaysWords).length,
      String(mayWords).length,
    ]),
  );
  const row = (words: number, label: string, suffix = ""): string =>
    `    ${String(words).padStart(width)}  ${label}${suffix}\n`;
  const block = (title: string, reads: readonly ReadWords[]): string =>
    `  ${title}:\n${reads.map((read) => row(read.words, labelOf(read))).join("")}`;
  const roles = reports.map(
    ({ role, entry, alwaysWords, mayWords, always, may }) =>
      `${role}: always ${alwaysWords} words (${always.length}), may ${mayWords} words (${may.length}) (${entry})\n${block("always", always)}${may.length === 0 ? "" : block("may", may)}`,
  );
  const readers = new Map<string, { readonly words: number; readonly roles: readonly string[] }>();
  for (const { role, always, may } of reports) {
    for (const read of [...always, ...may]) {
      const label = labelOf(read);
      readers.set(label, {
        words: read.words,
        roles: [...(readers.get(label)?.roles ?? []), role],
      });
    }
  }
  const heaviest = [...readers]
    .toSorted(([a, x], [b, y]) => y.words - x.words || compareText(a, b))
    .map(([label, { words, roles: by }]) => row(words, label, ` (${by.join(", ")})`));
  return `${roles.join("\n")}\nTargets by words, with the roles that read each:\n${heaviest.join("")}`;
};

const CEILINGS_RUN = "run bash tests/role-words.sh --ceilings";

const findingLine = (finding: Finding): string => {
  switch (finding.kind) {
    case "over-ceiling":
      return `over-ceiling ${finding.words} words (ceiling ${finding.ceiling}); ${CEILINGS_RUN}`;
    case "missing-ceiling":
      return `missing-ceiling in tests/role-ceilings.json; ${CEILINGS_RUN}`;
    case "unknown-ceiling":
      return `unknown-ceiling in tests/role-ceilings.json; ${CEILINGS_RUN}`;
    default:
      return `${finding.kind} ${labelOf(finding)}${finding.from === undefined ? "" : ` (from ${finding.from})`}`;
  }
};

export const formatFindings = (findings: readonly Finding[]): string =>
  findings.map((finding) => `FAIL: ${finding.role}: ${findingLine(finding)}\n`).join("");

export const formatCeilings = (reports: readonly RoleReport[]): string =>
  `${JSON.stringify(Object.fromEntries(reports.map(({ role, alwaysWords }) => [role, alwaysWords])), null, 2)}\n`;
