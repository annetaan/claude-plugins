import { DIGIT, WORD, squeeze, wordBoundary } from "./text.ts";
import { ROADMAP_PATHS } from "./roadmap-file.ts";

export const SECTIONS: readonly string[] = [
  "Goal",
  "Design",
  "Acceptance criteria",
  "Decisions",
  "Out of scope",
];
const PARENT_SECTIONS: readonly string[] = ["Goal", "Design", "Decisions", "Out of scope"];

const ENTRY_RE = /^\s*[-*]\s+`([^`]+)`\s+\((added|changed|deleted)(?:;\s*has:(.*?))?\):\s*(.+)$/su;
const IDENT_RE = new RegExp(`^[A-Za-z_$][${WORD}$]*(?:\\.[A-Za-z_$][${WORD}$]*)*$`, "u");
const OPTION_RE = /^\s*[-*]\s+\[([ xX])\]\s/u;
const DECISION_RE = new RegExp(`^###\\s+D(${DIGIT}+)\\.`, "u");
const FROM_RE = /^From: `([^`\s]+)`\s*$/u;
const ROADMAP_RE = /^Roadmap:\s*`([^`]+)`\s+(\S.*?)\s*$/su;
const ORDER_RE = new RegExp(`^\\s*${DIGIT}+\\.\\s+#(${DIGIT}+)${wordBoundary("after")}`, "u");
const IMPLEMENTS_RE = new RegExp(`^Implements #(${DIGIT}+)\\s*$`, "u");
const COUNT_RE = new RegExp(`(?:\\s*\\(${DIGIT}+/${DIGIT}+\\))+\\s*$`, "u");
const ORDER_LINE_RE = new RegExp(`^${DIGIT}+\\. #${DIGIT}+$`, "u");
const ONLY_YOU_KNOW_RE = /^Only you know:\s*\S/u;
const URL_RE = new RegExp(`${wordBoundary("before")}[a-z][a-z0-9+.-]*://\\S+`, "gu");
const LINE_ANCHOR_RE = /#L\d+\b/;
const PATH_LINE_RE = /(?<![\w.:/-])(?=[\w./-]*[A-Za-z])[\w.-]*[./][\w./-]*:\d+\b/;
const HEADING_RE = /^##\s+(.+?)\s*$/su;
const BULLET_RE = /^\s*[-*]\s/u;
const SPAN_RE = /`([^`\n]+)`/gu;
const LEFT_BROKEN_RE = /^###\s+Left broken\s*$/u;
const DOCUMENT_SUFFIXES: readonly string[] = [".md", ".mdx", ".markdown", ".rst", ".adoc"];
const RECOMMENDED = "(recommended)";
const BY_MODEL = "(by model)";

const isSpace = (char: string): boolean => char !== "" && squeeze(char) === "";

const startsWithSpace = (line: string): boolean => isSpace(line.slice(0, 1));

const stripNewlines = (text: string): string => text.replace(/^\n+/u, "").replace(/\n+$/u, "");

const toNumber = (digits: string): number => Number(digits.normalize("NFKC"));

const linesOf = (text: string | null): readonly string[] =>
  (text ?? "").replaceAll("\r\n", "\n").split("\n");

const bareLines = (text: string | null): readonly string[] =>
  (text ?? "").replaceAll("\r", "").split("\n");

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

export const unfenced = (text: string | null): readonly string[] => {
  const lines = linesOf(text);
  const fenced = fencedLines(lines);
  return lines.filter((_, k) => fenced[k] === false);
};

export const headOf = (body: string | null): readonly string[] => {
  const lines = unfenced(body);
  const end = lines.findIndex((line) => line.startsWith("## "));
  return end === -1 ? lines : lines.slice(0, end);
};

export type RoadmapLine = { readonly path: string; readonly entry: string };

export const roadmapPath = (line: string): RoadmapLine | null => {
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

export const fromOf = (body: string | null): string | null => {
  for (const line of headOf(body)) {
    const found = FROM_RE.exec(line);
    if (found !== null) {
      return found[1] ?? null;
    }
  }
  return null;
};

export type Heading = { readonly index: number; readonly title: string };

export const headings = (lines: readonly string[]): readonly Heading[] => {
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

export const rawSections = (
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

export const splitSections = (
  body: string | null,
): { readonly order: readonly string[]; readonly sections: ReadonlyMap<string, string> } => {
  const raw = rawSections(body);
  return {
    order: raw.order,
    sections: new Map(
      [...raw.sections].map(([name, text]: readonly [string, string]) => [
        name,
        unfenced(text).join("\n").trim(),
      ]),
    ),
  };
};

export const orderOf = (body: string | null): readonly number[] =>
  (splitSections(body).sections.get("Order") ?? "").split("\n").flatMap((line) => {
    const found = ORDER_RE.exec(line);
    return found === null ? [] : [toNumber(found[1] ?? "")];
  });

export const implementsOf = (body: string | null): number | null => {
  const line = linesOf(body).find((l) => l.trim() !== "");
  if (line === undefined) {
    return null;
  }
  const found = IMPLEMENTS_RE.exec(line);
  return found === null ? null : toNumber(found[1] ?? "");
};

const endAfter = (heads: readonly Heading[], start: number, length: number): number =>
  heads.find((head) => head.index > start)?.index ?? length;

export const withOrder = (body: string | null, numbers: readonly number[]): string => {
  const lines = bareLines(body);
  const heads = headings(lines);
  const block = [
    "## Order",
    "",
    ...(numbers.length > 0 ? [...numbers.map((n, k) => `${k + 1}. #${n}`), ""] : []),
  ];
  const start = heads.find((head) => head.title === "Order")?.index;
  const first = heads[0]?.index;
  let out: readonly string[];
  if (start !== undefined) {
    out = [
      ...lines.slice(0, start),
      ...block,
      ...lines.slice(endAfter(heads, start, lines.length)),
    ];
  } else if (first !== undefined) {
    out = [...lines.slice(0, first), ...block, ...lines.slice(first)];
  } else {
    const text = lines.join("\n").replace(/\n+$/u, "");
    out = [...(text === "" ? [] : [text, ""]), ...block];
  }
  return `${out.join("\n").replace(/\n+$/u, "")}\n`;
};

export type Sectioned =
  | { readonly kind: "ok"; readonly text: string }
  | { readonly kind: "error"; readonly message: string };

export const withSections = (body: string | null, newText: string, path: string): Sectioned => {
  const lines = bareLines(body);
  const goal = headings(lines).find((head) => head.title === "Goal")?.index;
  if (goal === undefined) {
    return { kind: "error", message: "the parent body has no ## Goal heading" };
  }
  const fresh = newText.replaceAll("\r", "").split("\n");
  const filled = [...fresh.keys()].filter((k) => (fresh[k] ?? "").trim() !== "");
  const first = filled[0];
  const last = filled.at(-1);
  if (first === undefined || last === undefined || (fresh[first] ?? "").trimEnd() !== "## Goal") {
    return { kind: "error", message: `${path} does not start at ## Goal` };
  }
  return {
    kind: "ok",
    text: `${[...lines.slice(0, goal), ...fresh.slice(first, last + 1)].join("\n")}\n`,
  };
};

export const designSection = (body: string | null): string => {
  const lines = bareLines(body);
  const heads = headings(lines);
  const start = heads.find((head) => head.title === "Design")?.index;
  if (start === undefined) {
    return "";
  }
  return stripNewlines(lines.slice(start, endAfter(heads, start, lines.length)).join("\n"));
};

const unfencedIndexes = (lines: readonly string[]): readonly number[] => {
  const fenced = fencedLines(lines);
  return lines.flatMap((_, k) => (fenced[k] === false ? [k] : []));
};

const isChecked = (mark: string | undefined): boolean => mark === "x" || mark === "X";

export const cutDecision = (block: readonly string[]): string => {
  const open = unfencedIndexes(block);
  const parts: string[] = [block[0] ?? ""];
  for (const k of open) {
    const found = OPTION_RE.exec(block[k] ?? "");
    if (found !== null && isChecked(found[1])) {
      let end = block.length;
      for (let j = k + 1; j < block.length; j += 1) {
        const line = block[j] ?? "";
        if (line.trim() !== "" && (!startsWithSpace(line) || OPTION_RE.test(line))) {
          end = j;
          break;
        }
      }
      parts.push(stripNewlines(block.slice(k, end).join("\n")));
    }
  }
  parts.push(
    ...open
      .map((k) => block[k] ?? "")
      .filter((line) => line.startsWith("Decided:"))
      .slice(0, 1),
  );
  return parts.join("\n\n");
};

export const cutDecisions = (text: string): string => {
  const lines = text.split("\n");
  const starts = unfencedIndexes(lines).filter((k) => DECISION_RE.test(lines[k] ?? ""));
  const first = starts[0];
  if (first === undefined) {
    return text;
  }
  const head = stripNewlines(lines.slice(0, first).join("\n"));
  const cut = starts.map((a, k) => cutDecision(lines.slice(a, starts[k + 1] ?? lines.length)));
  return [...(head === "" ? [] : [head]), ...cut].join("\n\n");
};

type DecisionBlock = { readonly number: number; readonly text: string; readonly checked: boolean };

const decisionBlocks = (body: string | null): readonly DecisionBlock[] => {
  const lines = (rawSections(body).sections.get("Decisions") ?? "").split("\n");
  const open = unfencedIndexes(lines);
  const starts = open.filter((k) => DECISION_RE.test(lines[k] ?? ""));
  return starts.map((a, k) => {
    const end = starts[k + 1] ?? lines.length;
    const block = lines.slice(a, end);
    while (block.length > 1 && (block.at(-1) ?? "").trim() === "") {
      block.pop();
    }
    return {
      number: toNumber(DECISION_RE.exec(lines[a] ?? "")?.[1] ?? ""),
      text: block.join("\n"),
      checked: open.some((j) => j > a && j < end && isChecked(OPTION_RE.exec(lines[j] ?? "")?.[1])),
    };
  });
};

export const unkept = (before: string | null, after: string, ask: boolean): readonly string[] => {
  const was = decisionBlocks(before);
  const now = decisionBlocks(after);
  const goal =
    rawSections(before).sections.get("Goal") === rawSections(after).sections.get("Goal")
      ? []
      : ["goal"];
  const changed = was
    .filter((d) => now.find((e) => e.number === d.number)?.text !== d.text)
    .map((d) => d.number);
  const fresh = now.filter(
    (d, k) =>
      !was.some((e) => e.number === d.number) || now.findIndex((e) => e.number === d.number) !== k,
  );
  const highest = Math.max(0, ...was.map((d) => d.number));
  const last = now.at(-1);
  const allowed =
    ask && last !== undefined && fresh.includes(last) && last.number > highest && !last.checked
      ? last
      : null;
  return [
    ...goal,
    ...changed.map((n) => `D${n}`),
    ...fresh.filter((d) => d !== allowed).map((d) => `D${d.number}`),
    ...(ask && fresh.length === 0 ? ["append"] : []),
  ];
};

export type Titled = {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
};

export type Broken = { readonly check: string; readonly issue: number };

export const approvedDesign = (
  issue: Titled,
  parent: Titled,
  waited: readonly Titled[],
  broken: readonly Broken[],
): string => {
  const lines = bareLines(issue.body);
  const heads = headings(lines);
  const goal = heads.find((head) => head.title === "Goal")?.index ?? 0;
  const dec = heads.find((head) => head.title === "Decisions")?.index;
  let own: readonly string[];
  if (dec === undefined) {
    own = lines.slice(goal);
  } else {
    const end = endAfter(heads, dec, lines.length);
    const cut = cutDecisions(stripNewlines(lines.slice(dec + 1, end).join("\n")));
    own = [...lines.slice(goal, dec + 1), "", cut, "", ...lines.slice(end)];
  }
  const parts = [
    `# Issue #${issue.number}: ${issue.title.replace(COUNT_RE, "")}`,
    stripNewlines(own.join("\n")),
    `# Parent #${parent.number}: ${parent.title}`,
    designSection(parent.body),
    ...waited.flatMap((q) => [
      `# Waited-on project #${q.number}: ${q.title}`,
      designSection(q.body),
    ]),
    "# Left broken on the base branch",
    broken.length > 0
      ? broken.map((b) => `- \`${b.check}\` (left by #${b.issue})`).join("\n")
      : "None.",
  ];
  return `${parts.filter((part) => part !== "").join("\n\n")}\n`;
};

const spansIn = (text: string): readonly string[] =>
  [...text.matchAll(SPAN_RE)].map((found) => found[1] ?? "");

export const isDocument = (path: string): boolean => {
  const lower = path.toLowerCase();
  return DOCUMENT_SUFFIXES.some((suffix) => lower.endsWith(suffix));
};

export type FileEntry = {
  readonly path: string;
  readonly kind: "added" | "changed" | "deleted";
  readonly has: readonly string[];
};

const isKind = (kind: string): kind is FileEntry["kind"] =>
  kind === "added" || kind === "changed" || kind === "deleted";

const hasOf = (
  path: string,
  kind: FileEntry["kind"],
  field: string | undefined,
): readonly string[] | null => {
  if (field === undefined) {
    return [];
  }
  const names = field.split(",").map((name) => name.trim());
  if (kind !== "changed" || isDocument(path) || names.some((name) => !IDENT_RE.test(name))) {
    return null;
  }
  return [...new Set(names.map((name) => name.split(".").at(-1) ?? name))];
};

export const fileList = (
  design: string,
): { readonly files: readonly FileEntry[]; readonly bad: number; readonly badHas: number } => {
  const entries: string[] = [];
  for (const line of design.split("\n")) {
    if (line.trim() === "") {
      continue;
    }
    if (BULLET_RE.test(line)) {
      entries.push(line.trim());
    } else if (entries.length > 0 && startsWithSpace(line)) {
      entries.push(`${entries.pop() ?? ""} ${line.trim()}`);
    } else {
      break;
    }
  }
  const files: FileEntry[] = [];
  let bad = 0;
  let badHas = 0;
  for (const entry of entries) {
    const found = ENTRY_RE.exec(entry);
    const kind = found?.[2] ?? "";
    if (found === null || !isKind(kind)) {
      bad += 1;
      continue;
    }
    const written = (found[1] ?? "").trim();
    const path = written.startsWith("./") ? written.slice(2) : written;
    const has = hasOf(path, kind, found[3]);
    if (has === null) {
      badHas += 1;
    }
    files.push({ path, kind, has: has ?? [] });
  }
  return { files, bad, badHas };
};

export const leftBroken = (
  design: string,
): { readonly checks: readonly string[]; readonly bad: boolean } => {
  const lines = design.split("\n");
  const k = lines.findIndex((line) => LEFT_BROKEN_RE.test(line));
  if (k === -1) {
    return { checks: [], bad: false };
  }
  const bullets: string[] = [];
  for (const line of lines.slice(k + 1)) {
    if (line.startsWith("###")) {
      break;
    }
    if (BULLET_RE.test(line)) {
      bullets.push(line.trim());
    } else if (bullets.length > 0 && line.trim() !== "" && startsWithSpace(line)) {
      bullets.push(`${bullets.pop() ?? ""} ${line.trim()}`);
    }
  }
  const checks: string[] = [];
  let bad = bullets.length === 0;
  for (const bullet of bullets) {
    const check = (spansIn(bullet)[0] ?? "").trim();
    if (check === "") {
      bad = true;
    } else if (!checks.includes(check)) {
      checks.push(check);
    }
  }
  return { checks, bad };
};

export const criteriaSpans = (sections: ReadonlyMap<string, string>): readonly string[] =>
  (sections.get("Acceptance criteria") ?? "")
    .split("\n")
    .filter((line) => BULLET_RE.test(line))
    .flatMap((line) => spansIn(line).map((span) => span.trim()));

export type Decision = {
  readonly number: number;
  readonly question: string;
  readonly option: string | null;
  readonly checked: number;
  readonly options: number;
  readonly recommended: number;
  readonly onlyYouKnow: boolean;
  readonly optionLines: boolean;
  readonly byModel: number;
  readonly byModelBad: boolean;
  readonly modelPicked: boolean;
  readonly overturned: boolean;
};

type DecisionTally = {
  number: number;
  question: string;
  option: string | null;
  checked: number;
  checkedByModel: number;
  options: number;
  recommended: number;
  onlyYouKnow: boolean;
  optionLines: boolean;
  byModel: number;
  byModelBad: boolean;
};

const decided = (d: Readonly<DecisionTally>): Decision => {
  const single = d.checked === 1 && d.byModel === 1 && !d.byModelBad;
  return {
    number: d.number,
    question: d.question,
    option: d.option,
    checked: d.checked,
    options: d.options,
    recommended: d.recommended,
    onlyYouKnow: d.onlyYouKnow,
    optionLines: d.optionLines,
    byModel: d.byModel,
    byModelBad: d.byModelBad,
    modelPicked: single && d.checkedByModel === 1,
    overturned: single && d.checkedByModel === 0,
  };
};

export const decisions = (text: string): readonly Decision[] => {
  const out: DecisionTally[] = [];
  const lines = text.split("\n");
  const fenced = fencedLines(lines);
  for (const [k, line] of lines.entries()) {
    if (fenced[k] !== false) {
      continue;
    }
    const head = DECISION_RE.exec(line);
    if (head !== null) {
      out.push({
        number: toNumber(head[1] ?? ""),
        question: line.slice(head[0].length).trim(),
        option: null,
        checked: 0,
        checkedByModel: 0,
        options: 0,
        recommended: 0,
        onlyYouKnow: false,
        optionLines: true,
        byModel: 0,
        byModelBad: false,
      });
      continue;
    }
    const d = out.at(-1);
    if (d === undefined) {
      continue;
    }
    if (ONLY_YOU_KNOW_RE.test(line)) {
      d.onlyYouKnow = true;
    }
    const found = OPTION_RE.exec(line);
    if (found !== null) {
      const checked = isChecked(found[1]);
      const recommended = line.includes(RECOMMENDED);
      d.options += 1;
      d.checked += checked ? 1 : 0;
      d.recommended += recommended ? 1 : 0;
      if (line.includes(BY_MODEL)) {
        d.byModel += 1;
        d.byModelBad ||= d.byModel > 1 || !recommended;
        d.checkedByModel += checked ? 1 : 0;
        d.option = squeeze(line.slice(found[0].length).replace(BY_MODEL, " "));
      }
      const under = lines.slice(k + 1).find((l) => l.trim() !== "") ?? "";
      if (!startsWithSpace(under) || OPTION_RE.test(under)) {
        d.optionLines = false;
      }
    }
  }
  return out.map(decided);
};

export type DecisionCounts = {
  readonly total: number;
  readonly settled: number;
  readonly open: number;
  readonly contradictory: number;
  readonly byModel: number;
  readonly overturned: number;
};

export const decisionCounts = (decs: readonly Decision[]): DecisionCounts => ({
  total: decs.length,
  settled: decs.filter((d) => d.checked === 1).length,
  open: decs.filter((d) => d.checked === 0).length,
  contradictory: decs.filter((d) => d.checked > 1).length,
  byModel: decs.filter((d) => d.modelPicked).length,
  overturned: decs.filter((d) => d.overturned).length,
});

export const isOpen = (d: Decision): boolean => d.checked === 0 && d.byModel === 0;

export type ParsedBody = {
  readonly head: readonly string[];
  readonly lineNumber: boolean;
  readonly order: readonly string[];
  readonly sections: ReadonlyMap<string, string>;
  readonly files: readonly FileEntry[];
  readonly badEntries: number;
  readonly badHas: number;
  readonly decs: readonly Decision[];
  readonly broken: readonly string[];
  readonly badBroken: boolean;
  readonly criteria: readonly string[];
  readonly stub: boolean;
};

export const parseBody = (body: string | null): ParsedBody => {
  const { order, sections } = splitSections(body);
  const design = sections.get("Design") ?? "";
  const { files, bad, badHas } = fileList(design);
  const broken = leftBroken(design);
  const text = unfenced(body).join("\n");
  return {
    head: headOf(body),
    lineNumber: LINE_ANCHOR_RE.test(text) || PATH_LINE_RE.test(text.replace(URL_RE, " ")),
    order,
    sections,
    files,
    badEntries: bad,
    badHas,
    decs: decisions(rawSections(body).sections.get("Decisions") ?? ""),
    broken: broken.checks,
    badBroken: broken.bad,
    criteria: criteriaSpans(sections),
    stub: design === "To be drawn.",
  };
};

export type LintCode =
  | "stub"
  | "sections"
  | "no-files"
  | "file-entry"
  | "has"
  | "no-symbols"
  | "criteria"
  | "breakage-entry"
  | "line-number"
  | "option-shape"
  | "decision-shape"
  | "only-you-know"
  | "decisions-open"
  | "decisions-contradictory"
  | "from"
  | "roadmap"
  | "order"
  | "task"
  | "parent"
  | "edge"
  | "outcome"
  | "decision-ticked"
  | "decision-by-model";

export type LintReason = { readonly code: LintCode; readonly fix: string };

export type LintResult = { readonly ok: boolean; readonly reasons: readonly LintReason[] };

const listed = (items: readonly string[]): string => {
  const quoted = items.map((item) => `\`${item}\``);
  return `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1) ?? ""}`;
};

export const FIXES: Readonly<Record<Exclude<LintCode, "sections">, string>> = {
  stub: "replace `To be drawn.` under `## Design` with the drawn body: `## Goal`, `## Design` opening with the file list, `## Acceptance criteria`, `## Decisions` and `## Out of scope`",
  "no-files":
    "open `## Design` with the file list, one bullet per file, e.g. ``- `src/app.ts` (changed): <what changes>``",
  "file-entry":
    "write each bullet of the file list as ``- `<path>` (added): <text>``, with `added`, `changed`, `changed; has: <name>, <name>` or `deleted` in the parentheses",
  has: "write `; has:` only on a `changed` file that is no document, as a comma-separated list of bare or dotted identifiers, e.g. ``- `src/app.ts` (changed; has: parseBody, Lint.result): <text>``",
  "no-symbols":
    "add `; has: <name>, <name>` to each `changed` file that holds named code at the base, naming the existing symbols the change rides on, e.g. ``- `src/app.ts` (changed; has: parseBody): <text>``",
  criteria:
    "give `## Acceptance criteria` one or more bullets, each with a backticked anchor: a command, a test name, a file or a symbol",
  "breakage-entry":
    "write one or more bullets under `### Left broken`, each with the backticked check that fails, e.g. ``- `npm test`: <why it fails until the project closes it>``",
  "line-number":
    "point with a path and a symbol name; write no `<path>:<n>` or `#L<n>` outside a code fence",
  "option-shape": "put at least one indented line of explanation under every `- [ ]` option",
  "decision-shape":
    "write `None.` alone under `## Decisions`, or give each `### D<n>. <question>` 2 to 4 `- [ ]` options with exactly one marked `(recommended)`, and `(by model)` on no option or on that `(recommended)` one alone",
  "only-you-know":
    "add an `Only you know: <what only the human knows>` line to each decision, before its options",
  "decisions-open":
    "a human ticks one `- [x]` option of each open decision on GitHub; a model leaves the boxes as they are",
  "decisions-contradictory": "leave exactly one `- [x]` option ticked in each decision",
  from: "put ``From: `<branch>` `` on a line of its own above the first `## ` heading",
  roadmap: `write the line as \`\`Roadmap: \`<path>\` <heading>\`\` with \`<path>\` one of ${listed(ROADMAP_PATHS)} and \`<heading>\` its \`## \` entry`,
  order: "write only numbered issue lines under `## Order`, e.g. `1. #12`",
  task: "write `None.` under `## Tasks`, or `### T1.`, `### T2.` and on in order, each with an `After: none` or `After: T<k>, T<m>` line naming tasks of this split and a `Reason:` line: `Reason: whole` or `Reason: whole: <why>` for the only task, `Reason: decision: <why>`, `Reason: risk: <why>` or `Reason: parallel: <why>` for each of two or more, and `parallel` only where two tasks wait on each other neither directly nor through others",
  parent:
    "write `unchanged` alone under `## Parent`, or one fence of four backticks (```` ```` ```` or ```` ````markdown ````) whose body starts at `## Goal` and passes `project.sh --parent-lint` apart from `From:` and `Roadmap:`",
  edge: "write `None.` under `## Edges`, or lines `- add #<n>: <why>` and `- remove #<n>: <why>`",
  outcome:
    "make the split one outcome: tasks (tasks, `## Decisions` `None.` or only `(by model)` decisions, no `- add` edge), decide (`## Tasks` `None.`, one or more open decisions, no `- add` edge), wait (`## Tasks` and `## Decisions` `None.`, an `- add` edge, `## Parent` `unchanged`) or no (`## Tasks`, `## Edges` and `## Decisions` `None.`, `## Parent` `unchanged`)",
  "decision-ticked":
    "leave every option of a decision a human settles unticked, `- [ ]`, and tick a decision the model settles on its `(recommended)` option alone, `- [x] <option> (recommended) (by model)`",
  "decision-by-model":
    "take the decision out of the sub-issue and return it under `Parent decisions:`; `(by model)` stands only in the parent's `## Decisions`",
};

export const SECTIONS_FIX = `use the sections ${SECTIONS.map((s) => `\`## ${s}\``).join(", ")}, in this order and no other \`## \` section`;
export const PARENT_SECTIONS_FIX = `use the sections ${PARENT_SECTIONS.map((s) => `\`## ${s}\``).join(", ")}, in this order, with an optional \`## Order\` before \`## Goal\` and no other \`## \` section`;

export const reasonsOf = (codes: readonly LintCode[], sections: string): readonly LintReason[] =>
  codes.map((code) => ({ code, fix: code === "sections" ? sections : FIXES[code] }));

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, k) => item === b[k]);

export const when = (failed: boolean, code: LintCode): readonly LintCode[] =>
  failed ? [code] : [];

export const decisionReasons = (decs: readonly Decision[], text: string): readonly LintCode[] => [
  ...when(
    (decs.length === 0 && text !== "None.") ||
      decs.some((d) => d.options < 2 || d.options > 4 || d.recommended !== 1 || d.byModelBad),
    "decision-shape",
  ),
  ...when(
    decs.some((d) => !d.onlyYouKnow),
    "only-you-know",
  ),
  ...when(
    decs.some((d) => d.checked === 0),
    "decisions-open",
  ),
  ...when(
    decs.some((d) => d.checked > 1),
    "decisions-contradictory",
  ),
];

const result = (codes: readonly LintCode[], sections: string): LintResult => ({
  ok: codes.length === 0,
  reasons: reasonsOf(codes, sections),
});

export const lint = (
  parsed: ParsedBody,
  holdingNames: ReadonlySet<string> = new Set(),
): LintResult => {
  if (parsed.stub) {
    return result(["stub"], SECTIONS_FIX);
  }
  const criteria = (parsed.sections.get("Acceptance criteria") ?? "")
    .split("\n")
    .filter((line) => BULLET_RE.test(line));
  return result(
    [
      ...when(!sameList(parsed.order, SECTIONS), "sections"),
      ...when(parsed.files.length === 0, "no-files"),
      ...when(parsed.badEntries > 0, "file-entry"),
      ...when(parsed.badHas > 0, "has"),
      ...when(
        parsed.files.some(
          (f) => f.kind === "changed" && holdingNames.has(f.path) && f.has.length === 0,
        ),
        "no-symbols",
      ),
      ...when(criteria.length === 0 || criteria.some((line) => !line.includes("`")), "criteria"),
      ...when(parsed.badBroken, "breakage-entry"),
      ...when(parsed.lineNumber, "line-number"),
      ...when(
        parsed.decs.some((d) => !d.optionLines),
        "option-shape",
      ),
      ...when(
        parsed.decs.some((d) => d.byModel > 0),
        "decision-by-model",
      ),
      ...decisionReasons(parsed.decs, parsed.sections.get("Decisions") ?? ""),
    ],
    SECTIONS_FIX,
  );
};

export const parentLint = (parsed: ParsedBody): LintResult => {
  const heads = parsed.order;
  const goal = heads.indexOf("Goal");
  return result(
    [
      ...when(!parsed.head.some((line) => FROM_RE.test(line)), "from"),
      ...when(
        parsed.head.some((line) => line.startsWith("Roadmap:") && roadmapPath(line) === null),
        "roadmap",
      ),
      ...when(
        (parsed.sections.get("Order") ?? "")
          .split("\n")
          .some((line) => line.trim() !== "" && !ORDER_LINE_RE.test(line.trimEnd())),
        "order",
      ),
      ...when(
        !sameList(
          heads.filter((head) => head !== "Order"),
          PARENT_SECTIONS,
        ) || heads.some((head, k) => head === "Order" && k > goal),
        "sections",
      ),
      ...decisionReasons(parsed.decs, parsed.sections.get("Decisions") ?? ""),
    ],
    PARENT_SECTIONS_FIX,
  );
};

export const HUMAN_REASONS: readonly LintCode[] = ["decisions-open", "decisions-contradictory"];

export const trimmedLines = (text: string): readonly string[] => {
  const lines = text.split("\n");
  const filled = [...lines.keys()].filter((k) => (lines[k] ?? "").trim() !== "");
  const first = filled[0];
  const last = filled.at(-1);
  return first === undefined || last === undefined ? [] : lines.slice(first, last + 1);
};

export const decisionText = (raw: string): string => unfenced(raw).join("\n").trim();

export const spliceDecisions = (body: string, blocks: string): Sectioned => {
  const lines = body.split("\n");
  const heads = headings(lines);
  const at = heads.findIndex((head) => head.title === "Decisions");
  const dec = heads[at]?.index;
  if (dec === undefined) {
    return { kind: "error", message: "the parent body has no ## Decisions heading" };
  }
  const end = heads[at + 1]?.index ?? lines.length;
  const own = trimmedLines(lines.slice(dec + 1, end).join("\n")).join("\n");
  const content = decisionText(own) === "None." ? blocks : `${own}\n\n${blocks}`;
  return {
    kind: "ok",
    text: [...lines.slice(0, dec + 1), "", content, "", ...lines.slice(end)].join("\n"),
  };
};

const renumbered = (lines: readonly string[], highest: number): readonly string[] => {
  const fenced = fencedLines(lines);
  let next = highest;
  return lines.map((line, k) => {
    const head = fenced[k] === false ? DECISION_RE.exec(line) : null;
    if (head === null) {
      return line;
    }
    next += 1;
    return `### D${next}.${line.slice(head[0].length)}`;
  });
};

export type AppendedDecisions =
  | { readonly kind: "ok"; readonly text: string; readonly numbers: readonly number[] }
  | { readonly kind: "lint"; readonly reasons: readonly LintReason[] }
  | { readonly kind: "error"; readonly message: string };

export const appendModelDecisions = (
  parentBody: string | null,
  decisionsText: string,
): AppendedDecisions => {
  const text = decisionsText.replaceAll("\r", "");
  const decs = decisions(text);
  const shape: readonly LintCode[] =
    decs.length === 0
      ? ["decision-shape"]
      : decisionReasons(decs, decisionText(text)).filter((code) => !HUMAN_REASONS.includes(code));
  const codes = [
    ...when(
      decs.some((d) => !d.optionLines),
      "option-shape",
    ),
    ...shape,
    ...when(
      decs.some((d) => !d.byModelBad && !d.modelPicked),
      "decision-ticked",
    ),
  ];
  if (codes.length > 0) {
    return { kind: "lint", reasons: reasonsOf(codes, PARENT_SECTIONS_FIX) };
  }
  const own = decisions(rawSections(parentBody).sections.get("Decisions") ?? "");
  const highest = Math.max(0, ...own.map((d) => d.number));
  const spliced = spliceDecisions(
    (parentBody ?? "").replaceAll("\r", ""),
    renumbered(trimmedLines(text), highest).join("\n"),
  );
  if (spliced.kind === "error") {
    return spliced;
  }
  const body = `${spliced.text.replace(/\n+$/u, "")}\n`;
  const kept = new Set(parentLint(parseBody(parentBody)).reasons.map(({ code }) => code));
  const broken = parentLint(parseBody(body)).reasons.filter(({ code }) => !kept.has(code));
  if (broken.length > 0) {
    return { kind: "lint", reasons: broken };
  }
  return {
    kind: "ok",
    text: body,
    numbers: decs.map((_, k) => highest + k + 1),
  };
};

export const titled = (title: string, counts: DecisionCounts): string => {
  const bare = title.replace(COUNT_RE, "");
  return counts.settled < counts.total ? `${bare} (${counts.settled}/${counts.total})` : bare;
};
