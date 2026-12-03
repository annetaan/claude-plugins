import {
  type LintCode,
  type LintResult,
  type Sectioned,
  decisionReasons,
  reasonsOf,
  when,
  decisions,
  fencedLines,
  headings,
  parentLint,
  parseBody,
  rawSections,
  unfenced,
  withSections,
} from "./issue-body.ts";

const SECTIONS: readonly string[] = ["Tasks", "Parent", "Edges", "Roadmap", "Decisions"];
const TASK_RE = /^###\s+T([0-9]+)\./u;
const AFTER_RE = /^After: (?:none|T[0-9]+(?:, T[0-9]+)*)$/u;
const REASON_RE = /^Reason: (?:(whole)(?:: \S.*)?|(decision|risk|parallel): \S.*)$/u;
const LONG_FENCE_RE = /^`{4,}$/u;
const EDGE_RE = /^- (remove|add) #[0-9]+: \S/u;
const NONE_OPEN_RE = /^None\.(?:\s|$)/u;
const IGNORED_PARENT_REASONS: readonly LintCode[] = ["from", "roadmap"];
const HUMAN_REASONS: readonly LintCode[] = ["decisions-open", "decisions-contradictory"];
export const SPLIT_SECTIONS_FIX = `use the sections ${SECTIONS.map((s) => `\`## ${s}\``).join(", ")}, in this order and no other \`## \` section`;

export type SplitOutcome = "tasks" | "decide" | "wait" | "no";

export type SplitReason = "whole" | "decision" | "risk" | "parallel";

const REASONS: readonly SplitReason[] = ["whole", "decision", "risk", "parallel"];

export type SplitTask = {
  readonly number: number;
  readonly after: readonly number[] | null;
  readonly reason: SplitReason | null;
};

export type SplitParent =
  | { readonly kind: "unchanged" }
  | { readonly kind: "fenced"; readonly text: string }
  | { readonly kind: "malformed" };

export type Split = {
  readonly order: readonly string[];
  readonly tasks: readonly SplitTask[];
  readonly noTasks: boolean;
  readonly parent: SplitParent;
  readonly edges: readonly string[];
  readonly decisions: string;
};

const isBlank = (line: string): boolean => line.trim() === "";

const numbersIn = (line: string): readonly number[] =>
  [...line.matchAll(/[0-9]+/gu)].map((found) => Number(found[0]));

const trimmedLines = (text: string): readonly string[] => {
  const lines = text.split("\n");
  const filled = [...lines.keys()].filter((k) => !isBlank(lines[k] ?? ""));
  const first = filled[0];
  const last = filled.at(-1);
  return first === undefined || last === undefined ? [] : lines.slice(first, last + 1);
};

const reasonOf = (line: string | undefined): SplitReason | null => {
  const found = REASON_RE.exec(line ?? "");
  const word = found?.[1] ?? found?.[2];
  return REASONS.find((reason) => reason === word) ?? null;
};

const tasksOf = (section: string): readonly SplitTask[] => {
  const lines = section.split("\n");
  const fenced = fencedLines(lines);
  const open = [...lines.keys()].filter((k) => fenced[k] === false);
  const starts = open.filter((k) => TASK_RE.test(lines[k] ?? ""));
  return starts.map((a, j) => {
    const end = starts[j + 1] ?? lines.length;
    const block = open.filter((k) => k > a && k < end).map((k) => lines[k] ?? "");
    const after = block.find((line) => line.startsWith("After:"));
    return {
      number: Number(TASK_RE.exec(lines[a] ?? "")?.[1] ?? ""),
      after:
        after === undefined || !AFTER_RE.test(after)
          ? null
          : after === "After: none"
            ? []
            : numbersIn(after),
      reason: reasonOf(block.find((line) => line.startsWith("Reason:"))),
    };
  });
};

const parentOf = (section: string): SplitParent => {
  const lines = trimmedLines(section);
  if (lines.length === 1 && lines[0] === "unchanged") {
    return { kind: "unchanged" };
  }
  const n = lines.length;
  const inner = lines.slice(1, n - 1);
  const shaped =
    n >= 3 &&
    (lines[0] === "````" || lines[0] === "````markdown") &&
    inner.every((line) => !LONG_FENCE_RE.test(line.trim())) &&
    lines[n - 1] === "````";
  return shaped ? { kind: "fenced", text: inner.join("\n") } : { kind: "malformed" };
};

export const parseSplit = (text: string): Split => {
  const { order, sections } = rawSections(text.replaceAll("\r", ""));
  const tasks = sections.get("Tasks") ?? "";
  return {
    order,
    tasks: tasksOf(tasks),
    noTasks: NONE_OPEN_RE.test(tasks.split("\n").find((line) => !isBlank(line)) ?? ""),
    parent: parentOf(sections.get("Parent") ?? ""),
    edges: (sections.get("Edges") ?? "").split("\n").filter((line) => !isBlank(line)),
    decisions: sections.get("Decisions") ?? "",
  };
};

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, k) => item === b[k]);

const waitedOn = (tasks: readonly SplitTask[], start: number): ReadonlySet<number> => {
  const seen = new Set<number>();
  const queue = [...(tasks[start - 1]?.after ?? [])];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (!seen.has(next)) {
      seen.add(next);
      queue.push(...(tasks[next - 1]?.after ?? []));
    }
  }
  return seen;
};

const hasUnorderedPair = (tasks: readonly SplitTask[]): boolean =>
  tasks.some((a) =>
    tasks.some(
      (b) =>
        a.number < b.number &&
        !waitedOn(tasks, a.number).has(b.number) &&
        !waitedOn(tasks, b.number).has(a.number),
    ),
  );

const reasonBroken = (tasks: readonly SplitTask[]): boolean =>
  tasks.some((t) => t.reason === null || (t.reason === "whole") !== (tasks.length === 1)) ||
  (tasks.some((t) => t.reason === "parallel") && !hasUnorderedPair(tasks));

const taskBroken = (s: Split): boolean => {
  const n = s.tasks.length;
  return (
    s.tasks.some(
      (t, k) => t.number !== k + 1 || t.after === null || t.after.some((m) => m < 1 || m > n),
    ) ||
    reasonBroken(s.tasks) ||
    (n === 0 && !s.noTasks) ||
    (n > 0 && s.noTasks)
  );
};

const parentBroken = (parent: SplitParent): boolean => {
  if (parent.kind !== "fenced") {
    return parent.kind === "malformed";
  }
  const first = parent.text.split("\n").find((line) => !isBlank(line)) ?? "";
  return (
    first.trimEnd() !== "## Goal" ||
    parentLint(parseBody(parent.text)).reasons.some(
      ({ code }) => !IGNORED_PARENT_REASONS.includes(code),
    )
  );
};

const decisionText = (raw: string): string => unfenced(raw).join("\n").trim();

const isNone = (lines: readonly string[]): boolean => sameList(lines, ["None."]);

const outcomeOf = (s: Split): SplitOutcome | null => {
  const adds = s.edges.some((line) => EDGE_RE.exec(line)?.[1] === "add");
  const decided = decisions(s.decisions).length > 0;
  if (s.tasks.length > 0 && !decided && !adds) {
    return "tasks";
  }
  if (!s.noTasks) {
    return null;
  }
  if (decided && !adds) {
    return "decide";
  }
  if (!decided && adds && s.parent.kind === "unchanged") {
    return "wait";
  }
  if (!decided && isNone(s.edges) && s.parent.kind === "unchanged") {
    return "no";
  }
  return null;
};

export const splitLint = (text: string): LintResult & { readonly outcome: SplitOutcome | null } => {
  const s = parseSplit(text);
  const decs = decisions(s.decisions);
  const shapeCodes = [
    ...when(!sameList(s.order, SECTIONS), "sections"),
    ...when(taskBroken(s), "task"),
  ];
  const codes = [
    ...shapeCodes,
    ...when(parentBroken(s.parent), "parent"),
    ...when(!(isNone(s.edges) || s.edges.every((line) => EDGE_RE.test(line))), "edge"),
    ...when(shapeCodes.length === 0 && outcomeOf(s) === null, "outcome"),
    ...decisionReasons(decs, decisionText(s.decisions)).filter(
      (code) => !HUMAN_REASONS.includes(code),
    ),
    ...when(
      decs.some((d) => d.checked > 0),
      "decision-ticked",
    ),
  ];
  const ok = codes.length === 0;
  return {
    ok,
    reasons: reasonsOf(codes, SPLIT_SECTIONS_FIX),
    outcome: ok ? outcomeOf(s) : null,
  };
};

export const splitParent = (parentBody: string | null, text: string): Sectioned => {
  const s = parseSplit(text);
  const own = decisions(rawSections(parentBody).sections.get("Decisions") ?? "");
  const highest = Math.max(0, ...own.map((d) => d.number));
  const low = decisions(s.decisions).find((d) => d.number <= highest);
  if (low !== undefined) {
    return {
      kind: "error",
      message: `the split's D${low.number} is not above the parent's highest, D${highest}`,
    };
  }
  let body = (parentBody ?? "").replaceAll("\r", "");
  if (s.parent.kind === "fenced") {
    const spliced = withSections(body, s.parent.text, "the split's ## Parent");
    if (spliced.kind === "error") {
      return spliced;
    }
    body = spliced.text;
  }
  if (decisionText(s.decisions) !== "None.") {
    const blocks = trimmedLines(s.decisions).join("\n");
    const lines = body.split("\n");
    const heads = headings(lines);
    const at = heads.findIndex((head) => head.title === "Decisions");
    const dec = heads[at]?.index;
    if (dec === undefined) {
      return { kind: "error", message: "the parent body has no ## Decisions heading" };
    }
    const end = heads[at + 1]?.index ?? lines.length;
    const ownText = trimmedLines(lines.slice(dec + 1, end).join("\n")).join("\n");
    const content = decisionText(ownText) === "None." ? blocks : `${ownText}\n\n${blocks}`;
    body = [...lines.slice(0, dec + 1), "", content, "", ...lines.slice(end)].join("\n");
  }
  return { kind: "ok", text: `${body.replace(/\n+$/u, "")}\n` };
};
