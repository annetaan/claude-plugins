import { DIGIT, splitLines, squeeze } from "./text.ts";
import { isSeat, SEATS, type Seat } from "./agent-table.ts";
import type { Mention } from "./mentions.ts";
import { MAX_FIGURE_BYTES, MAX_FIGURES } from "./figures.ts";

export type ReviewDir = Readonly<Record<string, string>>;

export type Block = readonly string[];

export type Section = {
  readonly heading: string | null;
  readonly lines: readonly string[];
  readonly blocks: readonly Block[];
  readonly loose: readonly string[];
};

export type TaskScope = `task-${number}`;

export type Scope = TaskScope | "merge";

export type ReviewKind = {
  readonly kind: string;
  readonly scope: Scope;
  readonly round: number | null;
  readonly seat: Seat | null;
};

export type ParsedReview = {
  readonly kind: string | null;
  readonly scope: Scope | null;
  readonly round: number | null;
  readonly seat: Seat | null;
  readonly title: string | null;
  readonly seats: readonly string[];
  readonly answers: readonly Block[];
  readonly loose: readonly string[];
  readonly sections: readonly Section[];
};

export type OpenFindings = ReadonlyMap<string, string>;

export type Finding = {
  readonly id: string;
  readonly stood: number;
  readonly reply: string | null;
};

export type ScopeState = {
  readonly scope: Scope;
  readonly round: number;
  readonly cap: boolean;
  readonly verdict: string | null;
  readonly open: readonly Finding[];
  readonly seatFiles: readonly Seat[];
  readonly evidence: boolean;
};

export type RunArgs = {
  readonly script: string;
  readonly wt: string;
  readonly seat: Seat;
  readonly probe: string;
};

export type ProbeResult = { readonly exit: number; readonly output: string };

const D = DIGIT;
const POSITIVE = `[1-9]${D}*`;
export const SCOPE = `task-${POSITIVE}|merge`;
const SCOPE_NAME = new RegExp(`^(?:${SCOPE})$`, "u");
const ROUND_NAME = new RegExp(
  `^(${SCOPE})-round-(${POSITIVE})(?:-(a|b|reply|evidence))?\\.md$`,
  "u",
);
const FIRST_EVIDENCE_NAME = new RegExp(`^(${SCOPE})-evidence\\.md$`, "u");
const CAP = 5;
export const FENCE = /^\s*```/u;
const FINDING_SECTIONS: readonly string[] = ["Findings", "New findings"];
const FREE_SECTIONS: readonly string[] = ["Not run"];
const ENTRY_SECTIONS: readonly string[] = ["Acceptance criteria", "Flows", "Reproduced first"];
export const NO_SECTION: Section = { heading: null, lines: [], blocks: [], loose: [] };
export const FINDING_ID = `R${POSITIVE}\\.${POSITIVE}`;
export const MARK = new RegExp(
  `^- (${FINDING_ID}) (?:resolved(?:: \\S.*)?|(stands again|stands): \\S.*)$`,
  "u",
);
export const DISAGREE = "; reply: disagree";
const ANSWER = new RegExp(`^- (${FINDING_ID}) (fixed|disagree): \\S`, "u");
const SUB_BULLET = /^\s+- (ran|saw|not run):/u;
const LABEL = /^- (changes|keeps): \S/u;
const FORBIDDEN: readonly string[] = "$\"';&|<>()`".split("");

export type LintCode =
  | "name"
  | "sections"
  | "id"
  | "finding"
  | "command"
  | "entry"
  | "label"
  | "no-round"
  | "line"
  | "missing"
  | "ran"
  | "siblings"
  | "assumed"
  | "no-evidence"
  | "mentions"
  | "title"
  | "area"
  | "parts"
  | "table"
  | "figure"
  | "landed"
  | "overturn"
  | "questions"
  | "tasks"
  | "number"
  | "reason"
  | "forks"
  | "options"
  | "dropped"
  | "approaches";

export type LintReason = { readonly code: LintCode; readonly fix: string };

export type LintResult = { readonly kind: string | null; readonly reasons: readonly LintReason[] };

const NONE_ALONE = "write `None.` alone in a section with nothing in it";

export const FIXES: Readonly<Record<Exclude<LintCode, "sections">, string>> = {
  name: "name the file `<scope>-round-<r>-a.md` or `<scope>-round-<r>-b.md` (seat), `<scope>-round-<r>-reply.md`, `<scope>-evidence.md` or `<scope>-round-<r>-evidence.md`, or `decisions.md`, `plan.md`, `design.md` or `options.md`, with `<scope>` one of `task-<k>` or `merge`; a round file `<scope>-round-<r>.md` is written by `flow.sh round` and never linted",
  id: "number the findings `### 1. <title>`, `### 2. <title>` and on, counting from 1 in order",
  finding: "give each finding exactly one `Command:`, one `Printed:` and one `Required:` line",
  command:
    "write `Command:` as one backticked `flow.sh run` line of five words with absolute paths, the probe under `<WT>/work-reports/`, and no `$`, quote, `;`, `&`, `|`, `<`, `>` or parenthesis, e.g. ``Command: `/abs/plugin/skills/workflow/scripts/flow.sh run /abs/wt a /abs/wt/work-reports/2026-01-01-0000-abc1234/seats/a/stale-cache` ``",
  entry:
    "give each bullet of `## Acceptance criteria` and `## Flows` indented `- ran: <command>` and `- saw: <output>` sub-bullets, or `- not run: <why>` (a `- before:` alone is no after-run); write each bullet of `## Reproduced first` as `- ran: <command>` with an indented `- saw: <output>`",
  label:
    "start each bullet of `## Acceptance criteria` with `- changes: <criterion>` or `- keeps: <criterion>`, as the design wrote it",
  "no-round":
    "answer a round that exists: write the reply as `<scope>-round-<r>-reply.md` beside the round file `<scope>-round-<r>.md`",
  line: "write every line after the title as `- R<r>.<n> fixed: <what changed>` or `- R<r>.<n> disagree: <reason>`, with continuation lines indented under one",
  missing:
    "add a `- R<r>.<n> fixed: ...` or `- R<r>.<n> disagree: ...` line for each id the round file leaves open: its `## New findings` and the earlier findings it marks `stands` or `stands again`",
  ran: "put `ran: <the finding's Command>` and `saw: <what it printed>` on every `fixed` line, run after the fix",
  siblings:
    "end every `fixed` line with `siblings: <command>; saw: <what it printed>`, a search or test for the other places of the finding's kind, run after the fix",
  assumed:
    "put `assumed: <what both earlier answers took for granted>` on the line of each finding the round marks `stands again`",
  "no-evidence":
    "write `<scope>-round-<r>-evidence.md`, a full pass after the fixes, beside a reply that holds a `fixed` line",
  mentions:
    "under `## Mentions`, write one bullet per path and name in `mentions.json`: ``- `<path>` `<name>`: unchanged: <why it still holds>`` or ``- `<path>` `<name>`: fixed: <what changed>``",
  title:
    "start the title of each entry with its scope, then a colon and a space, or a full-width colon: `## <scope>: <what was decided>`, e.g. `## settings skill: clear the proposal worktree when the pull request opens`",
  area: "open each entry with `Area: technology`, `Area: infrastructure`, `Area: database`, `Area: delivery` or `Area: question`",
  parts:
    "follow `Area:` with `### Background`, `### Place and size`, `### What was decided`, `### Options compared`, `### If it stays or is overturned`, `### Where it landed` and `### To overturn it` in this order, with nothing between `Area:` and the first and the first five not empty",
  table:
    "compare the options under `### Options compared` in a Markdown table outside a code fence, whose second line is a delimiter row such as `| --- | --- |`",
  figure: `write a figure as a line of its own, \`![<alt text>](./figures/<name>.html)\`, outside a fence and in one of the first five parts, with no square bracket in the alt text and \`<name>\` in \`[a-z0-9-]\`, unique in the file. An entry holds at most ${MAX_FIGURES}. Each \`figures/<name>.html\` beside \`decisions.md\` holds 1 to ${MAX_FIGURE_BYTES} bytes. No other image and no \`mermaid\` fence stands in an entry`,
  landed:
    "list under `### Where it landed` one or more bullets that open with a backticked path, e.g. ``- `src/session/store.ts` ``",
  overturn:
    "put under `### To overturn it` one fenced block alone whose first line is `/annetaan:workflow <the full request>`, with no placeholder",
  questions:
    "write one `Area: question` entry per `Answered: ... (by model)` line of `design.md`, and no other",
  tasks:
    "put the tasks under one `## Tasks` heading, each as `### <k>. <name>`, with at least one task",
  number: "number the tasks `### 1. <name>`, `### 2. <name>` and on, counting from 1 with no gap",
  reason:
    "follow each task heading with a line `Reason: <what a reviewer can judge in this task without reading the others>`, or `Reason: whole` in a plan of one task",
  forks:
    "start with `# Options`, then put each fork under `## <f>. <fork>`, counting from 1 with no gap and with nothing before the first, or write the one line `No fork: <why>` alone",
  options:
    "give each fork 2 to 4 options, each as `### <f>.<o> <option>` with the number of its fork first and no id twice",
  dropped:
    "end each fork, after its last option, with `Dropped: none`, or with one `Dropped:` line followed by a bullet `- <option>: <why>` per dropped option",
  approaches:
    "write one `## Approaches` section that holds the one line `No fork: <why>` alone, or one `### <fork>` block per fork, each with a Markdown table of its options and the lines `Recommended: <option>, because <why>`, `Others lose: <one sentence per option>` and `Overturned by: <what>`, the text on the same line; only a line `Widened on one model alone: <why>` may stand before the first block",
};

export const sectionsFix = (kind: string): string => {
  if (kind === "seat") {
    return `start with \`# <title>\`, then \`## Findings\` and \`## Not run\` in this order and no other \`## \` section; ${NONE_ALONE}`;
  }
  if (kind === "evidence") {
    return `start with \`# <title>\`, then \`## Acceptance criteria\`, then \`## Flows\`, \`## Reproduced first\` and \`## Mentions\` when they hold entries, in this order and no other \`## \` section; ${NONE_ALONE}`;
  }
  return "start with `# <title>` on the first line and use no `## ` section";
};

const REASONS: readonly Exclude<LintCode, "name">[] = [
  "sections",
  "id",
  "finding",
  "command",
  "entry",
  "label",
  "no-round",
  "line",
  "missing",
  "ran",
  "siblings",
  "assumed",
  "no-evidence",
  "mentions",
  "title",
  "area",
  "parts",
  "table",
  "figure",
  "landed",
  "overturn",
  "questions",
  "tasks",
  "number",
  "reason",
  "forks",
  "options",
  "dropped",
  "approaches",
];

export const isScope = (text: string): text is Scope => SCOPE_NAME.test(text);

export const taskNumber = (scope: Scope): number | null =>
  scope === "merge" ? null : Number(scope.slice("task-".length));

const baseName = (key: string): string => key.slice(key.lastIndexOf("/") + 1);

export const words = (text: string): readonly string[] => {
  const squeezed = squeeze(text);
  return squeezed === "" ? [] : squeezed.split(" ");
};

export const ordered = (found: ReadonlySet<LintCode>, sections: string): readonly LintReason[] =>
  REASONS.filter((code) => found.has(code)).map((code) => ({
    code,
    fix: code === "sections" ? sections : FIXES[code],
  }));

export const reviewKind = (name: string): ReviewKind | null => {
  const round = ROUND_NAME.exec(name);
  if (round !== null) {
    const [, scope = "", number, tail] = round;
    if (!isScope(scope)) {
      return null;
    }
    const seat = tail !== undefined && isSeat(tail) ? tail : null;
    return {
      kind: seat !== null ? "seat" : (tail ?? "round"),
      scope,
      round: Number(number),
      seat,
    };
  }
  const scope = FIRST_EVIDENCE_NAME.exec(name)?.[1] ?? "";
  return isScope(scope) ? { kind: "evidence", scope, round: null, seat: null } : null;
};

type Line = { readonly text: string; readonly fenced: boolean };

const splitBlocks = (
  lines: readonly Line[],
  opener: string,
  indentedOnly: boolean,
): { readonly blocks: readonly Block[]; readonly loose: readonly string[] } => {
  const blocks: string[][] = [];
  const loose: string[] = [];
  for (const { text, fenced } of lines) {
    if (text.trim() === "") {
      continue;
    }
    const last = blocks.at(-1);
    if (!fenced && text.startsWith(opener)) {
      blocks.push([text.trimEnd()]);
    } else if (
      last !== undefined &&
      (fenced || !indentedOnly || text[0] === " " || text[0] === "\t")
    ) {
      if (!fenced) {
        last.push(text.trimEnd());
      }
    } else {
      loose.push(text.trim());
    }
  }
  return { blocks, loose };
};

export const parseText = (name: string, text: string): ParsedReview => {
  const lines = splitLines(text);
  const head: Line[] = [];
  const sections: { readonly heading: string; readonly body: Line[] }[] = [];
  let fenced = false;
  for (const text of lines.slice(1)) {
    const fence = FENCE.test(text);
    if (!(fenced || fence) && text.startsWith("## ")) {
      sections.push({ heading: text.slice(3).trim(), body: [] });
    } else {
      (sections.at(-1)?.body ?? head).push({ text, fenced: fenced || fence });
    }
    if (fence) {
      fenced = !fenced;
    }
  }
  const kind = reviewKind(name);
  const first = lines[0];
  const answers = splitBlocks(head, "- ", true);
  return {
    kind: kind?.kind ?? null,
    scope: kind?.scope ?? null,
    round: kind?.round ?? null,
    seat: kind?.seat ?? null,
    title: first !== undefined && first.startsWith("# ") ? first : null,
    seats: head
      .filter((line) => !line.fenced && line.text.startsWith("Seats:"))
      .map((line) => line.text),
    answers: answers.blocks,
    loose: answers.loose,
    sections: sections.map(
      ({ heading, body }: { readonly heading: string; readonly body: readonly Line[] }) => {
        const split = FINDING_SECTIONS.includes(heading)
          ? splitBlocks(body, "### ", false)
          : splitBlocks(body, "- ", true);
        return {
          heading,
          lines: body.map((line) => line.text.trim()).filter((line) => line !== ""),
          blocks: split.blocks,
          loose: split.loose,
        };
      },
    ),
  };
};

export const parseReview = (dir: ReviewDir, key: string): ParsedReview =>
  parseText(baseName(key), dir[key] ?? "");

export const section = (parsed: ParsedReview, heading: string): Section =>
  parsed.sections.find((s) => s.heading === heading) ?? NO_SECTION;

export type Answer = { readonly id: string; readonly answer: string; readonly text: string };

export const answered = (parsed: ParsedReview): readonly Answer[] =>
  parsed.answers.flatMap((block): readonly Answer[] => {
    const found = ANSWER.exec(block[0] ?? "");
    return found === null
      ? []
      : [{ id: found[1] ?? "", answer: found[2] ?? "", text: block.join("\n") }];
  });

export const openAfter = (parsed: ParsedReview): OpenFindings => {
  const still = new Map<string, string>();
  for (const block of section(parsed, "Earlier findings").blocks) {
    const found = MARK.exec(block[0] ?? "");
    if (found !== null && found[2] !== undefined) {
      still.set(found[1] ?? "", found[2]);
    }
  }
  const r = parsed.round ?? 0;
  section(parsed, "New findings").blocks.forEach((block, i) => {
    if (new RegExp(`^### R${r}\\.${i + 1} \\S`, "u").test(block[0] ?? "")) {
      still.set(`R${r}.${i + 1}`, "new");
    }
  });
  return still;
};

export const has = (dir: ReviewDir, key: string): boolean => dir[key] !== undefined;

const reviewNames = (dir: ReviewDir): readonly string[] =>
  Object.keys(dir)
    .filter((key) => key.startsWith("review/"))
    .map(baseName);

export const scopesIn = (dir: ReviewDir): ReadonlySet<Scope> =>
  new Set(
    reviewNames(dir).flatMap((name) => {
      const kind = reviewKind(name);
      return kind === null ? [] : [kind.scope];
    }),
  );

export const scopeState = (dir: ReviewDir, scope: Scope): ScopeState => {
  const rounds = reviewNames(dir)
    .map(reviewKind)
    .filter((kind) => kind !== null && kind.kind === "round" && kind.scope === scope)
    .map((kind) => kind?.round ?? 0)
    .toSorted((x, y) => x - y);
  const files = rounds.map((r) => parseReview(dir, `review/${scope}-round-${r}.md`));
  const last = rounds.at(-1) ?? 0;
  const lastFile = files.at(-1);
  const verdict = lastFile === undefined ? null : (section(lastFile, "Verdict").lines[0] ?? null);
  const still = lastFile === undefined ? [] : [...openAfter(lastFile).keys()];
  const marks = files.map(openAfter);
  const replyKey = `review/${scope}-round-${last}-reply.md`;
  const answers = new Map(
    has(dir, replyKey)
      ? answered(parseReview(dir, replyKey)).map((answer) => [answer.id, answer.answer] as const)
      : [],
  );
  return {
    scope,
    round: last + 1,
    cap: rounds.length >= CAP && verdict !== "approve",
    verdict,
    open: still.map((id) => ({
      id,
      stood: marks.filter((mark) => {
        const state = mark.get(id);
        return state === "stands" || state === "stands again";
      }).length,
      reply: answers.get(id) ?? null,
    })),
    seatFiles: SEATS.filter((seat) => has(dir, `review/${scope}-round-${last + 1}-${seat}.md`)),
    evidence:
      last === 0
        ? has(dir, `review/${scope}-evidence.md`)
        : has(dir, `review/${scope}-round-${last}-evidence.md`),
  };
};

export const nothingToJudge = (
  dir: ReviewDir,
  scope: Scope,
  r: number,
  seats: readonly Seat[],
): boolean => {
  const draft = parseReview(dir, `drafts/${scope}-round-${r}.md`);
  const seatFiles = seats.map((seat) => `review/${scope}-round-${r}-${seat}.md`);
  return (
    section(draft, "Earlier findings").blocks.every((block) => {
      const found = MARK.exec(block[0] ?? "");
      return found !== null && found[2] === undefined;
    }) &&
    section(draft, "New findings").blocks.length === 0 &&
    seatFiles.every(
      (key) =>
        has(dir, key) &&
        section(parseReview(dir, key), "Not run").lines.every((line) => line === "None."),
    )
  );
};

export const raisedBlock = (dir: ReviewDir, scope: Scope, id: string): Block => {
  const [j = 0, n = 0] = id.slice(1).split(".").map(Number);
  const raiser = parseReview(dir, `review/${scope}-round-${j}.md`);
  return section(raiser, "New findings").blocks[n - 1] ?? [];
};

export const runArgs = (line: string): RunArgs | null => {
  const parts = words(line);
  if (parts.length !== 5 || FORBIDDEN.some((c) => line.includes(c))) {
    return null;
  }
  const [script = "", sub, wt = "", seat = "", probe = ""] = parts;
  if (
    script.startsWith("/") &&
    script.endsWith("/flow.sh") &&
    sub === "run" &&
    wt.startsWith("/") &&
    isSeat(seat) &&
    probe.startsWith(`${wt.replace(/\/+$/u, "")}/work-reports/`)
  ) {
    return { script, wt, seat, probe };
  }
  return null;
};

export const fields = (
  block: Block,
  names: readonly string[],
): Readonly<Record<string, readonly string[]>> =>
  Object.fromEntries(
    names.map((name) => [
      name,
      block
        .slice(1)
        .filter((text) => text.startsWith(`${name}:`))
        .map((text) => text.slice(name.length + 1).trim()),
    ]),
  );

export const findingReasons = (block: Block, names: readonly string[]): ReadonlySet<LintCode> => {
  const got = fields(block, names);
  const reasons = new Set<LintCode>();
  if (Object.values(got).some((values) => values.length !== 1)) {
    reasons.add("finding");
  }
  const commands = got["Command"] ?? [];
  if (
    !commands.every(
      (c) =>
        c.length > 1 && c.startsWith("`") && c.endsWith("`") && runArgs(c.slice(1, -1)) !== null,
    )
  ) {
    reasons.add("command");
  }
  return reasons;
};

export const entryOk = (block: Block, reproduced: boolean): boolean => {
  const subs = new Set(
    block.slice(1).flatMap((text) => {
      const found = SUB_BULLET.exec(text);
      return found === null ? [] : [found[1] ?? ""];
    }),
  );
  if (reproduced) {
    return (block[0] ?? "").startsWith("- ran:") && subs.has("saw");
  }
  return (subs.has("ran") && subs.has("saw")) || subs.has("not run");
};

export const holds = (s: Section): boolean => {
  if (s.heading !== null && FREE_SECTIONS.includes(s.heading)) {
    return s.lines.length > 0;
  }
  return s.blocks.length > 0 || (s.lines.length === 1 && s.lines[0] === "None.");
};

const wantedSections = (kind: string, headings: readonly string[]): readonly string[] => {
  if (kind === "seat") {
    return ["Findings", "Not run"];
  }
  if (kind === "evidence") {
    return [
      "Acceptance criteria",
      ...["Flows", "Reproduced first", "Mentions"].filter((h) => headings.includes(h)),
    ];
  }
  return [];
};

const sameList = (x: readonly string[], y: readonly string[]): boolean =>
  x.length === y.length && x.every((item, i) => item === y[i]);

export const MENTIONS_FILE = "mentions.json";

const mentioned = (dir: ReviewDir): readonly string[] => {
  const text = dir[MENTIONS_FILE];
  const hits = text === undefined ? [] : (JSON.parse(text) as readonly Mention[]);
  return hits.map((hit) => `- ${codeSpan(hit.path)} ${codeSpan(hit.name)}: `);
};

const SIBLINGS = /siblings: \S.*; saw: \S/su;

const VERDICT = /^(?:unchanged|fixed): \S/u;

const mentionsJudged = (dir: ReviewDir, judged: Section): boolean => {
  const firsts = judged.blocks.map((block) => block[0] ?? "");
  return mentioned(dir).every((start) =>
    firsts.some((line) => line.startsWith(start) && VERDICT.test(line.slice(start.length))),
  );
};

export const lintReasons = (dir: ReviewDir, key: string): LintResult => {
  const named = reviewKind(baseName(key));
  if (named === null || named.kind === "round") {
    return { kind: null, reasons: [{ code: "name", fix: FIXES.name }] };
  }
  const parsed = parseReview(dir, key);
  const kind = parsed.kind ?? "";
  const scope = parsed.scope ?? "";
  const r = parsed.round ?? 0;
  const headings = parsed.sections.map((s) => s.heading ?? "");
  const want = wantedSections(kind, headings);
  const found = new Set<LintCode>();
  if (parsed.title === null || !sameList(headings, want) || !parsed.sections.every(holds)) {
    found.add("sections");
  }
  if (kind === "seat" || kind === "evidence") {
    for (const s of parsed.sections) {
      if (
        s.heading !== null &&
        ENTRY_SECTIONS.includes(s.heading) &&
        !s.blocks.every((b) => entryOk(b, s.heading === "Reproduced first"))
      ) {
        found.add("entry");
      }
    }
  }
  if (
    kind === "evidence" &&
    !section(parsed, "Acceptance criteria").blocks.every((block) => LABEL.test(block[0] ?? ""))
  ) {
    found.add("label");
  }
  if (kind === "evidence" && !mentionsJudged(dir, section(parsed, "Mentions"))) {
    found.add("mentions");
  }
  if (kind === "seat") {
    section(parsed, "Findings").blocks.forEach((block, i) => {
      if (!new RegExp(`^### ${i + 1}\\. \\S`, "u").test(block[0] ?? "")) {
        found.add("id");
      }
      for (const reason of findingReasons(block, ["Command", "Printed", "Required"])) {
        found.add(reason);
      }
    });
  }
  if (kind === "reply") {
    const got = answered(parsed);
    const fixed = got.filter((answer) => answer.answer === "fixed").map((answer) => answer.text);
    if (parsed.loose.length > 0 || got.length !== parsed.answers.length) {
      found.add("line");
    }
    const heads = fixed.map((text) => text.split("siblings:")[0] ?? "");
    if (heads.some((head) => !(head.includes("ran:") && head.includes("saw:")))) {
      found.add("ran");
    }
    if (fixed.some((text) => !SIBLINGS.test(text))) {
      found.add("siblings");
    }
    const round = `review/${scope}-round-${r}.md`;
    if (has(dir, round)) {
      const before = openAfter(parseReview(dir, round));
      const ids = new Set(got.map((answer) => answer.id));
      if ([...before.keys()].some((id) => !ids.has(id))) {
        found.add("missing");
      }
      if (
        got.some(
          (answer) => before.get(answer.id) === "stands again" && !answer.text.includes("assumed:"),
        )
      ) {
        found.add("assumed");
      }
    } else {
      found.add("no-round");
    }
    if (fixed.length > 0 && !has(dir, `review/${scope}-round-${r}-evidence.md`)) {
      found.add("no-evidence");
    }
  }
  return { kind, reasons: ordered(found, sectionsFix(kind)) };
};

export const codeSpan = (text: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length));
  const ticks = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${ticks}${pad}${text}${pad}${ticks}`;
};

export const printed = (result: ProbeResult): string => {
  const shown = splitLines(result.output)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const lastLine = shown.at(-1);
  return `exit ${result.exit}${lastLine === undefined ? "" : `, ${codeSpan(lastLine)}`}`;
};

export const droppedLine = (seat: Seat, why: string, numbers: readonly number[]): string => {
  const what =
    why === "exit-0"
      ? "the command exited 0, so the failure did not show"
      : `the command could not be run again, ${why}`;
  return `- ${seat}: ${numbers.length}, ${what} (finding${numbers.length > 1 ? "s" : ""} ${numbers.join(", ")})`;
};

export const draftText = (
  scope: Scope,
  r: number,
  earlierLines: readonly string[],
  newBlocks: readonly string[],
  droppedLines: readonly string[],
): string =>
  `# ${scope}, round ${r}, draft\n\n## Earlier findings\n\n${earlierLines.join("\n") || "None."}\n\n## New findings\n\n${newBlocks.join("\n\n") || "None."}\n\n## Dropped\n\n${droppedLines.join("\n")}\n`;

export type RecordCounts = {
  readonly tasks: number;
  readonly rounds: number;
  readonly findings: number;
};

export const recordCounts = (dir: ReviewDir): RecordCounts => {
  const counted = reviewNames(dir).flatMap((name) => {
    const kind = reviewKind(name);
    return kind !== null && kind.kind === "round" && kind.scope !== "merge"
      ? [{ scope: kind.scope, name } as const]
      : [];
  });
  return {
    tasks: new Set(counted.map(({ scope }) => scope)).size,
    rounds: counted.length,
    findings: counted.reduce(
      (sum, { name }) =>
        sum + section(parseReview(dir, `review/${name}`), "New findings").blocks.length,
      0,
    ),
  };
};

const TASK_HEADING = new RegExp(`^### (${D}+)\\.\\s+(\\S.*)$`, "u");
const REASON_LINE = /^Reason: \S/u;

type PlanTask = { readonly k: number; readonly name: string; readonly reason: boolean };

const planHeadings = (text: string): readonly PlanTask[] | null => {
  const found: PlanTask[] = [];
  let fenced = false;
  let inTasks = false;
  let seen = false;
  let waiting = false;
  for (const line of splitLines(text)) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      waiting = false;
    } else if (!fenced && line.startsWith("## ")) {
      inTasks = !seen && line.slice(3).trim() === "Tasks";
      seen ||= inTasks;
      waiting = false;
    } else if (!fenced && inTasks) {
      const heading = TASK_HEADING.exec(line);
      if (heading !== null) {
        found.push({ k: Number(heading[1]), name: (heading[2] ?? "").trim(), reason: false });
        waiting = true;
      } else if (waiting && line.trim() !== "") {
        const last = found.pop();
        if (last !== undefined) {
          found.push({ ...last, reason: REASON_LINE.test(line) });
        }
        waiting = false;
      }
    }
  }
  return seen ? found : null;
};

export const planReasons = (text: string): readonly LintReason[] => {
  const tasks = planHeadings(text);
  const found = new Set<LintCode>();
  if (tasks === null || tasks.length === 0) {
    found.add("tasks");
  }
  if (tasks !== null && !tasks.every((task, i) => task.k === i + 1)) {
    found.add("number");
  }
  if (tasks !== null && !tasks.every((task) => task.reason)) {
    found.add("reason");
  }
  return ordered(found, "");
};

export const planTasks = (text: string): readonly string[] | null =>
  planReasons(text).length === 0 ? (planHeadings(text) ?? []).map((task) => task.name) : null;
