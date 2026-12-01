import { MARKERS } from "./comment-markers.ts";
import {
  type DecisionCounts,
  type LintResult,
  type Sectioned,
  decisionCounts,
  decisionReasons,
  decisions,
  fencedLines,
  headings,
  parentLint,
  parseBody,
  rawSections,
  unfenced,
  withSections,
} from "./issue-body.ts";

export const PROPOSAL_HEAD = "**[pj-auto]** Split proposal";

const SECTIONS: readonly string[] = [
  "Tasks",
  "Parent",
  "Edges",
  "Roadmap",
  "Decisions",
  "Approval",
];
const WAITS_RE = /^Waits on: (?:none|#[0-9]+(?:, #[0-9]+)*)$/u;
const TASK_RE = /^###\s+T([0-9]+)\./u;
const AFTER_RE = /^After: (?:none|T[0-9]+(?:, T[0-9]+)*)$/u;
const JUDGED_RE = /^Judged alone:\s*\S/u;
const SUMMARY_RE = /^<summary>.*\S.*<\/summary>$/u;
const LONG_FENCE_RE = /^`{4,}$/u;
const EDGE_RE = /^- (remove|add) #[0-9]+: \S/u;
const APPROVAL_RE = /^- \[([ xX])\] File this split$/u;
const NONE_OPEN_RE = /^None\.(?:\s|$)/u;
const IGNORED_PARENT_REASONS: readonly string[] = ["from", "roadmap"];

export type ParentComment = {
  readonly url: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly body: string;
};

export type ProposalTask = {
  readonly number: number;
  readonly after: readonly number[] | null;
  readonly judged: boolean;
};

export type ProposalParent =
  | { readonly kind: "unchanged" }
  | { readonly kind: "fenced"; readonly text: string }
  | { readonly kind: "malformed" };

export type Proposal = {
  readonly head: string;
  readonly waitsOn: readonly number[] | null;
  readonly order: readonly string[];
  readonly tasks: readonly ProposalTask[];
  readonly noTasks: boolean;
  readonly parent: ProposalParent;
  readonly edges: readonly string[];
  readonly approval: readonly string[];
  readonly decisions: string;
};

export type SplitView = {
  readonly url: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly waitsOn: readonly number[];
  readonly decisions: DecisionCounts;
  readonly approved: boolean;
  readonly stale: boolean;
};

const isBlank = (line: string): boolean => line.trim() === "";

const numbersIn = (line: string): readonly number[] =>
  [...line.matchAll(/[0-9]+/gu)].map((found) => Number(found[0]));

const firstLine = (text: string): string => text.replaceAll("\r", "").split("\n")[0] ?? "";

const trimmedLines = (text: string): readonly string[] => {
  const lines = text.split("\n");
  const filled = [...lines.keys()].filter((k) => !isBlank(lines[k] ?? ""));
  const first = filled[0];
  const last = filled.at(-1);
  return first === undefined || last === undefined ? [] : lines.slice(first, last + 1);
};

const tasksOf = (section: string): readonly ProposalTask[] => {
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
      judged: block.some((line) => JUDGED_RE.test(line)),
    };
  });
};

const parentOf = (section: string): ProposalParent => {
  const lines = trimmedLines(section);
  if (lines.length === 1 && lines[0] === "unchanged") {
    return { kind: "unchanged" };
  }
  const n = lines.length;
  const inner = lines.slice(4, n - 3);
  const shaped =
    n >= 7 &&
    lines[0] === "<details>" &&
    SUMMARY_RE.test(lines[1] ?? "") &&
    isBlank(lines[2] ?? "") &&
    (lines[3] === "````" || lines[3] === "````markdown") &&
    inner.every((line) => !LONG_FENCE_RE.test(line.trim())) &&
    lines[n - 3] === "````" &&
    isBlank(lines[n - 2] ?? "") &&
    lines[n - 1] === "</details>";
  return shaped ? { kind: "fenced", text: inner.join("\n") } : { kind: "malformed" };
};

export const parseProposal = (text: string): Proposal => {
  const bare = text.replaceAll("\r", "");
  const lines = bare.split("\n");
  const waits = lines[1] ?? "";
  const { order, sections } = rawSections(bare);
  const tasks = sections.get("Tasks") ?? "";
  const nonBlank = (name: string): readonly string[] =>
    (sections.get(name) ?? "").split("\n").filter((line) => !isBlank(line));
  return {
    head: lines[0] ?? "",
    waitsOn: !WAITS_RE.test(waits) ? null : waits === "Waits on: none" ? [] : numbersIn(waits),
    order,
    tasks: tasksOf(tasks),
    noTasks: NONE_OPEN_RE.test(tasks.split("\n").find((line) => !isBlank(line)) ?? ""),
    parent: parentOf(sections.get("Parent") ?? ""),
    edges: nonBlank("Edges"),
    approval: nonBlank("Approval"),
    decisions: sections.get("Decisions") ?? "",
  };
};

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, k) => item === b[k]);

const taskBroken = (p: Proposal): boolean => {
  const n = p.tasks.length;
  return (
    p.tasks.some(
      (t, k) =>
        t.number !== k + 1 || t.after === null || !t.judged || t.after.some((m) => m < 1 || m > n),
    ) ||
    (n === 0 && !p.noTasks) ||
    (n > 0 && p.noTasks)
  );
};

const parentBroken = (parent: ProposalParent): boolean => {
  if (parent.kind !== "fenced") {
    return parent.kind === "malformed";
  }
  const first = parent.text.split("\n").find((line) => !isBlank(line)) ?? "";
  return (
    first.trimEnd() !== "## Goal" ||
    parentLint(parseBody(parent.text)).reasons.some(
      (reason) => !IGNORED_PARENT_REASONS.includes(reason),
    )
  );
};

const decisionText = (raw: string): string => unfenced(raw).join("\n").trim();

const isNone = (lines: readonly string[]): boolean => sameList(lines, ["None."]);

const approvalBroken = (p: Proposal): boolean =>
  isNone(p.approval)
    ? p.tasks.length > 0 || !isNone(p.edges)
    : p.approval.length !== 1 || !APPROVAL_RE.test(p.approval[0] ?? "");

export const proposalLint = (text: string): LintResult => {
  const p = parseProposal(text);
  const adds = p.edges.some((line) => EDGE_RE.exec(line)?.[1] === "add");
  const reasons = [
    ...(p.head === PROPOSAL_HEAD ? [] : ["marker"]),
    ...(p.waitsOn === null ? ["waits"] : []),
    ...(sameList(p.order, SECTIONS) ? [] : ["sections"]),
    ...(taskBroken(p) ? ["task"] : []),
    ...(parentBroken(p.parent) ? ["parent"] : []),
    ...(isNone(p.edges) || p.edges.every((line) => EDGE_RE.test(line)) ? [] : ["edge"]),
    ...(adds && p.tasks.length > 0 ? ["add-with-tasks"] : []),
    ...(approvalBroken(p) ? ["approval"] : []),
    ...decisionReasons(decisions(p.decisions), decisionText(p.decisions)).filter(
      (reason) => reason !== "decisions-open",
    ),
  ];
  return { ok: reasons.length === 0, reasons };
};

export const aboveParent = (text: string, parentBody: string | null): boolean => {
  const own = decisions(rawSections(parentBody).sections.get("Decisions") ?? "");
  const highest = Math.max(0, ...own.map((d) => d.number));
  return decisions(parseProposal(text).decisions).every((d) => d.number > highest);
};

export const isProposal = (text: string): boolean => firstLine(text) === PROPOSAL_HEAD;

export const latestProposal = (comments: readonly ParentComment[]): ParentComment | null =>
  comments.findLast((c) => isProposal(c.body)) ?? null;

const isTicked = (mark: string | undefined): boolean => mark === "x" || mark === "X";

const sameSet = (a: readonly number[], b: readonly number[]): boolean =>
  a.every((n) => b.includes(n)) && b.every((n) => a.includes(n));

export const splitView = (
  comments: readonly ParentComment[],
  waitsOn: readonly number[],
): SplitView | null => {
  const latest = latestProposal(comments);
  if (latest === null) {
    return null;
  }
  const p = parseProposal(latest.body);
  const own = p.waitsOn ?? [];
  return {
    url: latest.url,
    createdAt: latest.createdAt,
    updatedAt: latest.updatedAt,
    waitsOn: own,
    decisions: decisionCounts(decisions(p.decisions)),
    approved: p.approval.length === 1 && isTicked(APPROVAL_RE.exec(p.approval[0] ?? "")?.[1]),
    stale:
      comments.some(
        (c) =>
          c.createdAt > latest.createdAt &&
          !MARKERS.some((marker) => firstLine(c.body).startsWith(marker)),
      ) || !sameSet(own, waitsOn),
  };
};

export const splitParent = (parentBody: string | null, text: string): Sectioned => {
  const p = parseProposal(text);
  let body = (parentBody ?? "").replaceAll("\r", "");
  if (p.parent.kind === "fenced") {
    const spliced = withSections(body, p.parent.text, "the split proposal's ## Parent");
    if (spliced.kind === "error") {
      return spliced;
    }
    body = spliced.text;
  }
  if (decisionText(p.decisions) !== "None.") {
    const blocks = trimmedLines(p.decisions).join("\n");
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
    body = [...lines.slice(0, dec + 1), "", content, "", ...lines.slice(end)].join("\n");
  }
  return { kind: "ok", text: `${body.replace(/\n+$/u, "")}\n` };
};
