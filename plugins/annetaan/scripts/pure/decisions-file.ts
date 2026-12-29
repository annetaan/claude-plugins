import { DIGIT, splitLines } from "./text.ts";
import { FENCE, ordered, type LintCode, type LintReason } from "./review-file.ts";
import { fencedLines } from "./fences.ts";
import { createdIssue } from "./github-issue.ts";
import { isObject, parseJson } from "./json.ts";
import { HEAD_LINE } from "./run-record.ts";
import {
  figuresIn,
  holdsMermaid,
  holdsOtherImage,
  MAX_FIGURE_BYTES,
  MAX_FIGURES,
  withFigures,
  type Figure,
  type FigureLine,
  type MissingFigure,
} from "./figures.ts";

export const DECISIONS = "decisions.md";
export const DECISIONS_RECORD = "decisions.json";
const QUESTION = "question";
const AREAS: readonly string[] = ["technology", "infrastructure", "database", "delivery", QUESTION];
const ANSWERED = "Answered: ";
const BY_MODEL = " (by model)";
const TEXT_PARTS = [
  "Background",
  "Place and size",
  "What was decided",
  "Options compared",
  "If it stays or is overturned",
] as const;
const PARTS = [...TEXT_PARTS, "Where it landed", "To overturn it"] as const;
const SCOPED_TITLE = /^[^\s:：].*?(?::\s+|：\s*)\S/u;
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/u;
const LANDED = /^- `[^`]+`/u;
const OVERTURN = /^\/annetaan:workflow \S/u;
export const DECISIONS_SECTIONS_FIX =
  "start with `# Decisions`, then `None.` alone, or one or more `## <title>` entries with unique titles and nothing before the first";

export type DecisionEntry = {
  readonly title: string;
  readonly area: string | null;
  readonly parts: Readonly<Record<string, readonly string[]>>;
};

export type FiledIssue = {
  readonly title: string;
  readonly number: number;
  readonly url: string;
  readonly missing: readonly MissingFigure[];
};

type Part = { readonly name: string; readonly body: readonly string[] };

export const splitHeadings = (
  lines: readonly string[],
  prefix: string,
): { readonly head: readonly string[]; readonly parts: readonly Part[] } => {
  const head: string[] = [];
  const parts: { readonly name: string; readonly body: string[] }[] = [];
  let fenced = false;
  for (const text of lines) {
    const fence = FENCE.test(text);
    if (!(fenced || fence) && text.startsWith(prefix)) {
      parts.push({ name: text.slice(prefix.length).trim(), body: [] });
    } else {
      (parts.at(-1)?.body ?? head).push(text);
    }
    if (fence) {
      fenced = !fenced;
    }
  }
  return { head, parts };
};

const trimmed = (lines: readonly string[]): readonly string[] => {
  let start = 0;
  let end = lines.length;
  while (start < end && (lines[start] ?? "").trim() === "") {
    start += 1;
  }
  while (end > start && (lines[end - 1] ?? "").trim() === "") {
    end -= 1;
  }
  return lines.slice(start, end);
};

const overturnOk = (lines: readonly string[]): boolean => {
  const fences = lines.flatMap((text, n) => (FENCE.test(text) ? [n] : []));
  return (
    fences.length === 2 &&
    fences[0] === 0 &&
    fences[1] === lines.length - 1 &&
    lines.length > 2 &&
    OVERTURN.test(lines[1] ?? "")
  );
};

export const holdsTable = (lines: readonly string[]): boolean => {
  const fenced = fencedLines(lines);
  return lines.some((text, n) => !fenced.has(n + 1) && TABLE_DELIMITER.test(text));
};

export const decisionEntry = (
  title: string,
  lines: readonly string[],
): { readonly reasons: ReadonlySet<LintCode>; readonly entry: DecisionEntry } => {
  const found = new Set<LintCode>();
  if (!SCOPED_TITLE.test(title)) {
    found.add("title");
  }
  const split = splitHeadings(lines, "### ");
  const head = trimmed(split.head);
  const first = head[0];
  const area =
    first !== undefined && first.startsWith("Area: ") ? first.slice("Area: ".length) : null;
  if (area === null || !AREAS.includes(area)) {
    found.add("area");
  }
  const texts: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
    split.parts.map(({ name, body }) => [name, trimmed(body)]),
  );
  const names = split.parts.map(({ name }) => name);
  const shaped =
    names.length === PARTS.length &&
    names.every((name, i) => name === PARTS[i]) &&
    head.length <= 1 &&
    TEXT_PARTS.every((name) => {
      const text = texts[name];
      return text === undefined || text.length > 0;
    });
  if (!shaped) {
    found.add("parts");
  }
  const options = texts["Options compared"];
  if (options !== undefined && options.length > 0 && !holdsTable(options)) {
    found.add("table");
  }
  const landed = texts["Where it landed"];
  if (
    landed !== undefined &&
    !(landed.length > 0 && landed.every((text) => text.trim() === "" || LANDED.test(text)))
  ) {
    found.add("landed");
  }
  const overturn = texts["To overturn it"];
  if (overturn !== undefined && !overturnOk(overturn)) {
    found.add("overturn");
  }
  return { reasons: found, entry: { title, area, parts: texts } };
};

export const byModelAnswers = (design: string): number =>
  splitLines(design).filter((line) => line.startsWith(ANSWERED) && line.endsWith(BY_MODEL)).length;

export const figuresOf = (entry: DecisionEntry): readonly FigureLine[] =>
  TEXT_PARTS.flatMap((name) => figuresIn(entry.parts[name] ?? []));

export const drawnEntry = (
  entry: DecisionEntry,
  figures: readonly Figure[],
  number: number | null,
): DecisionEntry => ({
  ...entry,
  parts: {
    ...entry.parts,
    ...Object.fromEntries(
      TEXT_PARTS.map((name) => [name, withFigures(entry.parts[name] ?? [], figures, number)]),
    ),
  },
});

const figuresFit = (entry: DecisionEntry, lines: readonly string[]): boolean => {
  const all = figuresIn(lines).length;
  return (
    all <= MAX_FIGURES &&
    all === figuresOf(entry).length &&
    !holdsOtherImage(lines) &&
    !holdsMermaid(lines)
  );
};

const filesFit = (names: readonly string[], sizes: ReadonlyMap<string, number>): boolean =>
  new Set(names).size === names.length &&
  names.every((name) => {
    const size = sizes.get(name) ?? 0;
    return size > 0 && size <= MAX_FIGURE_BYTES;
  });

export const decisionEntries = (
  text: string,
  byModel: number,
  figures: ReadonlyMap<string, number>,
): { readonly reasons: readonly LintReason[]; readonly entries: readonly DecisionEntry[] } => {
  const lines = splitLines(text);
  const split = splitHeadings(lines.slice(1), "## ");
  const titles = split.parts.map(({ name }) => name);
  const head = trimmed(split.head);
  const bodyOk =
    split.parts.length === 0 ? head.length === 1 && head[0] === "None." : head.length === 0;
  const found = new Set<LintCode>();
  if (
    lines[0] !== "# Decisions" ||
    !bodyOk ||
    titles.includes("") ||
    new Set(titles).size !== titles.length
  ) {
    found.add("sections");
  }
  const entries = split.parts.map(({ name, body }) => {
    const { reasons, entry } = decisionEntry(name, body);
    for (const reason of reasons) {
      found.add(reason);
    }
    if (!figuresFit(entry, body)) {
      found.add("figure");
    }
    return entry;
  });
  const names = entries.flatMap(figuresOf).map(({ name }) => name);
  if (!filesFit(names, figures)) {
    found.add("figure");
  }
  if (entries.filter((one) => one.area === QUESTION).length !== byModel) {
    found.add("questions");
  }
  return { reasons: ordered(found, DECISIONS_SECTIONS_FIX), entries };
};

const partLines = (
  entry: DecisionEntry,
  level: "##" | "####",
  pr: number | null,
): readonly string[] => {
  const opening = (name: (typeof PARTS)[number]): readonly string[] => {
    if (name === "Place and size") {
      return [`Area: ${entry.area ?? ""}`, ""];
    }
    return name === "Where it landed" && pr !== null ? [`Pull request: #${pr}`, ""] : [];
  };
  return PARTS.flatMap((name) => [
    `${level} ${name}`,
    "",
    ...opening(name),
    ...(entry.parts[name] ?? []),
    "",
  ]);
};

export const decisionBody = (entry: DecisionEntry, pr: number): string =>
  partLines(entry, "##", pr).join("\n");

const SECTION = "## Decision issues";

const ISSUE_LINE = new RegExp(`^- #${DIGIT}+ `, "u");

const blank = (line: string | undefined): boolean => (line ?? "").trim() === "";

const sectionEnd = (lines: readonly string[], from: number): number => {
  let end = from + 1;
  while (end < lines.length && blank(lines[end])) {
    end += 1;
  }
  while (end < lines.length && ISSUE_LINE.test(lines[end] ?? "")) {
    end += 1;
  }
  return end < lines.length && blank(lines[end]) ? end + 1 : end;
};

const afterHead = (lines: readonly string[], block: readonly string[]): string => {
  let first = 0;
  while (
    first < lines.length &&
    ((lines[first] ?? "").trim() === "" || HEAD_LINE.test(lines[first] ?? ""))
  ) {
    first += 1;
  }
  const head = trimmed(lines.slice(0, first));
  return [...head, ...(head.length === 0 ? [] : [""]), ...block, ...lines.slice(first)].join("\n");
};

export const withDecisionSection = (body: string, filed: readonly FiledIssue[]): string => {
  const lines = body.split("\n");
  const block = [SECTION, "", ...filed.map((issue) => `- #${issue.number} ${issue.title}`), ""];
  const fenced = fencedLines(lines);
  const at = lines.findIndex((line, n) => !fenced.has(n + 1) && line.trimEnd() === SECTION);
  if (at !== -1) {
    const rest = lines.slice(sectionEnd(lines, at));
    return [...lines.slice(0, at), ...(filed.length === 0 ? [] : block), ...rest].join("\n");
  }
  return filed.length === 0 ? body : afterHead(lines, block);
};

export const RUN_DECISIONS = "## Run decisions";

const SECTION_STOP = /^(?:#{1,2} |Phase: |Level: )/u;

const runSection = (
  lines: readonly string[],
  fenced: ReadonlySet<number>,
): { readonly at: number; readonly end: number } | null => {
  let at = -1;
  for (const [n, text] of lines.entries()) {
    if (fenced.has(n + 1)) {
      continue;
    }
    if (at === -1 && text.trimEnd() === RUN_DECISIONS) {
      at = n;
    } else if (at !== -1 && SECTION_STOP.test(text)) {
      return { at, end: n };
    }
  }
  return at === -1 ? null : { at, end: lines.length };
};

const runDecisionBlock = (entry: DecisionEntry): readonly string[] => [
  `### ${entry.title}`,
  "",
  "<details>",
  "<summary>Read the decision</summary>",
  "",
  ...partLines(entry, "####", null),
  "</details>",
  "",
];

export const withRunDecisions = (body: string, entries: readonly DecisionEntry[]): string => {
  const lines = body.split("\n");
  const block = [RUN_DECISIONS, "", ...entries.flatMap(runDecisionBlock)];
  const found = runSection(lines, fencedLines(lines));
  return found === null
    ? afterHead(lines, block)
    : [...lines.slice(0, found.at), ...block, ...lines.slice(found.end)].join("\n");
};

export const filedIssue = (
  entry: DecisionEntry,
  out: string,
  missing: readonly MissingFigure[],
): FiledIssue => ({
  title: entry.title,
  ...createdIssue(out),
  missing,
});

export const filedNames = (filed: readonly FiledIssue[]): string =>
  filed.map((issue) => `#${issue.number} ${issue.title}`).join(", ") || "none";

export type DecisionsRecord = {
  readonly delivered: string | null;
  readonly filed: readonly FiledIssue[];
};

export const decisionsRecordOf = (text: string): DecisionsRecord | null => {
  const found = parseJson(text);
  if (!isObject(found)) {
    return null;
  }
  const { delivered, filed } = found;
  return (delivered === null || typeof delivered === "string") && Array.isArray(filed)
    ? { delivered, filed: filed as readonly FiledIssue[] }
    : null;
};
