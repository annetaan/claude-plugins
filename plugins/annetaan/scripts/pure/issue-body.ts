import { DIGIT } from "./text.ts";
import { ROADMAP_PATHS } from "./roadmap-file.ts";

const SECTIONS: readonly string[] = ["Goal", "Design", "Decisions", "Out of scope"];

const OPTION_RE = /^\s*[-*]\s+\[([ xX])\]\s/u;
const DECISION_RE = new RegExp(`^###\\s+D${DIGIT}+\\.`, "u");
const FROM_RE = /^From: `[^`\s]+`\s*$/u;
const ROADMAP_RE = /^Roadmap:\s*`([^`]+)`\s+(\S.*?)\s*$/su;
const ONLY_YOU_KNOW_RE = /^Only you know:\s*\S/u;
const HEADING_RE = /^##\s+(.+?)\s*$/su;
const RECOMMENDED = "(recommended)";

const linesOf = (text: string | null): readonly string[] =>
  (text ?? "").replaceAll("\r\n", "\n").split("\n");

const backtickRun = (text: string): number => /^`*/u.exec(text)?.[0].length ?? 0;

export const fencedLines = (lines: readonly string[]): readonly boolean[] => {
  const out: boolean[] = [];
  let open = 0;
  for (const line of lines) {
    if (open === 0) {
      const run = backtickRun(line.trimStart());
      open = run >= 3 ? run : 0;
      out.push(open > 0);
      continue;
    }
    const bare = line.trim();
    const run = backtickRun(bare);
    if (run === bare.length && run >= open) {
      open = 0;
    }
    out.push(true);
  }
  return out;
};

const unfenced = (text: string | null): readonly string[] => {
  const lines = linesOf(text);
  const fenced = fencedLines(lines);
  return lines.filter((_, k) => fenced[k] === false);
};

const headOf = (body: string | null): readonly string[] => {
  const lines = unfenced(body);
  const end = lines.findIndex((line) => line.startsWith("## "));
  return end === -1 ? lines : lines.slice(0, end);
};

export type RoadmapLine = { readonly path: string; readonly entry: string };

const roadmapPath = (line: string): RoadmapLine | null => {
  const found = ROADMAP_RE.exec(line);
  if (found === null) {
    return null;
  }
  const written = (found[1] ?? "").trim();
  const path = written.startsWith("./") ? written.slice(2) : written;
  return ROADMAP_PATHS.includes(path) ? { path, entry: found[2] ?? "" } : null;
};

export const roadmapOf = (body: string | null): RoadmapLine | null => {
  const line = headOf(body).find((l) => ROADMAP_RE.test(l));
  return line === undefined ? null : roadmapPath(line);
};

type Heading = { readonly index: number; readonly title: string };

const headings = (lines: readonly string[]): readonly Heading[] => {
  const out: Heading[] = [];
  const fenced = fencedLines(lines);
  for (const [index, line] of lines.entries()) {
    if (fenced[index] === false) {
      const found = HEADING_RE.exec(line);
      if (found !== null) {
        out.push({ index, title: found[1] ?? "" });
      }
    }
  }
  return out;
};

const rawSections = (
  body: string | null,
): { readonly order: readonly string[]; readonly sections: ReadonlyMap<string, string> } => {
  const lines = linesOf(body);
  const heads = headings(lines);
  const sections = new Map<string, string>();
  for (const [k, head] of heads.entries()) {
    const end = heads[k + 1]?.index ?? lines.length;
    sections.set(head.title, lines.slice(head.index + 1, end).join("\n"));
  }
  return { order: heads.map((head) => head.title), sections };
};

export type Decision = {
  readonly options: number;
  readonly checked: number;
  readonly recommended: number;
  readonly onlyYouKnow: boolean;
};

export const decisions = (text: string): readonly Decision[] => {
  const lines = unfenced(text);
  const starts = lines.flatMap((line, k) => (DECISION_RE.test(line) ? [k] : []));
  return starts.map((start, k): Decision => {
    const block = lines.slice(start + 1, starts[k + 1] ?? lines.length);
    const options = block.filter((line) => OPTION_RE.test(line));
    return {
      options: options.length,
      checked: options.filter((line) => OPTION_RE.exec(line)?.[1] !== " ").length,
      recommended: options.filter((line) => line.includes(RECOMMENDED)).length,
      onlyYouKnow: block.some((line) => ONLY_YOU_KNOW_RE.test(line)),
    };
  });
};

export type LintCode =
  | "from"
  | "roadmap"
  | "sections"
  | "decision-shape"
  | "only-you-know"
  | "decisions-open"
  | "decisions-contradictory";

export type LintReason = { readonly code: LintCode; readonly fix: string };

export type LintResult = { readonly ok: boolean; readonly reasons: readonly LintReason[] };

const listed = (items: readonly string[]): string => {
  const quoted = items.map((item) => `\`${item}\``);
  return `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1) ?? ""}`;
};

export const FIXES: Readonly<Record<LintCode, string>> = {
  from: "put ``From: `<branch>` `` on a line of its own above the first `## ` heading",
  roadmap: `write the line as \`\`Roadmap: \`<path>\` <heading>\`\` with \`<path>\` one of ${listed(ROADMAP_PATHS)} and \`<heading>\` its \`## \` entry`,
  sections: `use the sections ${SECTIONS.map((s) => `\`## ${s}\``).join(", ")}, in this order and no other \`## \` section`,
  "decision-shape":
    "write `None.` alone under `## Decisions`, or give each `### D<n>. <question>` 2 to 4 `- [ ]` options with exactly one marked `(recommended)`",
  "only-you-know":
    "add an `Only you know: <what only the human knows>` line to each decision, before its options",
  "decisions-open":
    "a human ticks one `- [x]` option of each open decision on GitHub; a model leaves the boxes as they are",
  "decisions-contradictory": "leave exactly one `- [x]` option ticked in each decision",
};

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, k) => item === b[k]);

export const lint = (body: string | null): LintResult => {
  const head = headOf(body);
  const { order, sections } = rawSections(body);
  const text = sections.get("Decisions") ?? "";
  const decs = decisions(text);
  const broken: readonly (readonly [LintCode, boolean])[] = [
    ["from", !head.some((line) => FROM_RE.test(line))],
    ["roadmap", head.some((line) => line.startsWith("Roadmap:") && roadmapPath(line) === null)],
    ["sections", !sameList(order, SECTIONS)],
    [
      "decision-shape",
      (decs.length === 0 && unfenced(text).join("\n").trim() !== "None.") ||
        decs.some((d) => d.options < 2 || d.options > 4 || d.recommended !== 1),
    ],
    ["only-you-know", decs.some((d) => !d.onlyYouKnow)],
    ["decisions-open", decs.some((d) => d.checked === 0)],
    ["decisions-contradictory", decs.some((d) => d.checked > 1)],
  ];
  const reasons = broken.flatMap(([code, holds]) => (holds ? [{ code, fix: FIXES[code] }] : []));
  return { ok: reasons.length === 0, reasons };
};
