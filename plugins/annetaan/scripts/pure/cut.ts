import { CUT_COMMENT } from "./comment-markers.ts";
import { field, parseJson } from "./json.ts";
import type { RunMode } from "./run-record.ts";
import { escapeRegExp, splitLines, squeeze } from "./text.ts";

export type CutMark = {
  readonly state: "filing" | "complete";
  readonly issues: readonly number[];
};

const MARK_LINE = new RegExp(
  `^${escapeRegExp(CUT_COMMENT)}: (?:(complete)|filing [0-9]+ of [0-9]+)$`,
  "u",
);
const ISSUE_LINE = /^- #([0-9]+)$/u;

export const cutComment = (mark: CutMark, total: number): string => {
  const state = mark.state === "complete" ? "complete" : `filing ${mark.issues.length} of ${total}`;
  const issues = mark.issues.map((n) => `- #${n}\n`).join("");
  return `${CUT_COMMENT}: ${state}\n${issues === "" ? "" : `\n${issues}`}`;
};

export const readCutMark = (body: string): CutMark | null => {
  const [first, ...rest] = splitLines(body);
  const found = MARK_LINE.exec(first ?? "");
  return found === null
    ? null
    : {
        state: found[1] === undefined ? "filing" : "complete",
        issues: rest.flatMap((line) => {
          const n = ISSUE_LINE.exec(line)?.[1];
          return n === undefined ? [] : [Number(n)];
        }),
      };
};

export type CutPart = {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly waitsOn: readonly string[];
};

export type CutPlan = { readonly parts: readonly CutPart[] };

export type CutPlanRead = { readonly plan: CutPlan } | { readonly problems: readonly string[] };

const PART_ID = /^PI[1-9][0-9]*$/u;
const PLAN_SHAPE =
  'the plan is not JSON of the shape {"parts":[{"id":"PI<k>","title","body":"<path>","waitsOn":["PI<j>"...]}...]}';

const isText = (value: unknown): value is string => typeof value === "string";

const isTexts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isText);

const partOf = (value: unknown): CutPart | null => {
  const id = field(value, "id");
  const title = field(value, "title");
  const body = field(value, "body");
  const waitsOn = field(value, "waitsOn");
  return isText(id) && PART_ID.test(id) && isText(title) && isText(body) && isTexts(waitsOn)
    ? { id, title, body, waitsOn }
    : null;
};

type Edge = { readonly blocked: number; readonly by: number };

const unique = (numbers: readonly number[]): readonly number[] =>
  [...new Set(numbers)].toSorted((a, b) => a - b);

const blockersOf = (edges: readonly Edge[]): ReadonlyMap<number, readonly number[]> => {
  const out = new Map<number, number[]>();
  for (const edge of edges) {
    out.set(edge.blocked, [...(out.get(edge.blocked) ?? []), edge.by]);
  }
  return out;
};

const findCycle = (edges: readonly Edge[]): readonly number[] => {
  const blockers = blockersOf(edges);
  const done = new Set<number>();
  const path: number[] = [];
  const visit = (n: number): readonly number[] => {
    path.push(n);
    for (const m of unique(blockers.get(n) ?? [])) {
      if (path.includes(m)) {
        return [...path.slice(path.indexOf(m)), m];
      }
      if (!done.has(m)) {
        const found = visit(m);
        if (found.length > 0) {
          return found;
        }
      }
    }
    path.pop();
    done.add(n);
    return [];
  };
  for (const start of unique(edges.map((edge) => edge.blocked))) {
    if (!done.has(start)) {
      const found = visit(start);
      if (found.length > 0) {
        return found;
      }
    }
  }
  return [];
};

const reachOf = (
  next: ReadonlyMap<number, readonly number[]>,
  from: number,
): ReadonlySet<number> => {
  const reached = new Set<number>();
  const todo = [...(next.get(from) ?? [])];
  for (let n = todo.pop(); n !== undefined; n = todo.pop()) {
    if (n !== from && !reached.has(n)) {
      reached.add(n);
      todo.push(...(next.get(n) ?? []));
    }
  }
  return reached;
};

const numberOf = (id: string): number => Number(id.slice("PI".length));

const edgesOf = (parts: readonly CutPart[]): readonly Edge[] =>
  parts.flatMap((part) =>
    part.waitsOn.map((by) => ({ blocked: numberOf(part.id), by: numberOf(by) })),
  );

const problemsOf = (parts: readonly CutPart[]): readonly string[] => {
  const ids = parts.map((part) => part.id);
  const named = [
    ...new Set(ids.filter((id, k) => ids.indexOf(id) !== k).map((id) => `${id} is there twice`)),
    ...parts.filter((part) => part.title.trim() === "").map((part) => `${part.id} has no title`),
    ...parts.flatMap((part) =>
      part.waitsOn
        .filter((id) => !ids.includes(id))
        .map((id) => `${part.id} waits on ${id}, which is not in the plan`),
    ),
  ];
  const cycle = named.length > 0 ? [] : findCycle(edgesOf(parts));
  return cycle.length === 0
    ? named
    : [`the parts wait on each other: ${cycle.map((n) => `PI${n}`).join(" -> ")}`];
};

export const readCutPlan = (text: string): CutPlanRead => {
  const written = field(parseJson(text), "parts");
  const read = Array.isArray(written) ? written.map(partOf) : [null];
  const parts = read.filter((part) => part !== null);
  if (parts.length < read.length) {
    return { problems: [PLAN_SHAPE] };
  }
  const problems = problemsOf(parts);
  return problems.length > 0 ? { problems } : { plan: { parts } };
};

const stageOf = (parts: readonly CutPart[], part: CutPart): number =>
  1 +
  Math.max(
    0,
    ...parts
      .filter((other) => part.waitsOn.includes(other.id))
      .map((other) => stageOf(parts, other)),
  );

export const filingOrder = ({ parts }: CutPlan): readonly CutPart[] =>
  parts.toSorted(
    (a, b) => stageOf(parts, a) - stageOf(parts, b) || numberOf(a.id) - numberOf(b.id),
  );

export const runsInParallel = ({ parts }: CutPlan): boolean => {
  const blockers = blockersOf(edgesOf(parts));
  const waits = (a: number, b: number): boolean => reachOf(blockers, a).has(b);
  const numbers = parts.map((part) => numberOf(part.id));
  return numbers.some((a) => numbers.some((b) => a !== b && !waits(a, b) && !waits(b, a)));
};

export type ListedIssue = {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly url: string;
};

export const filedSince = (
  newestBefore: number,
  title: string,
  body: string,
  listed: readonly ListedIssue[],
): ListedIssue | null =>
  listed.find(
    (issue) =>
      issue.number > newestBefore &&
      squeeze(issue.title) === squeeze(title) &&
      squeeze(issue.body) === squeeze(body),
  ) ?? null;

export const unlinkedParts = (
  n: number,
  filed: readonly number[],
  links: { readonly blockers: readonly number[]; readonly subIssues: readonly number[] },
): string | null => {
  const outside = (linked: readonly number[]): string =>
    filed
      .filter((m) => !linked.includes(m))
      .map((m) => `#${m}`)
      .join(", ");
  const [unblocking, strangers] = [outside(links.blockers), outside(links.subIssues)];
  const problems = [
    ...(unblocking === "" ? [] : [`#${n} is not blocked by ${unblocking}`]),
    ...(strangers === "" ? [] : [`#${n} does not have ${strangers} as a sub-issue`]),
  ];
  return problems.length === 0 ? null : problems.join(", and ");
};

export const halfwayMessage = (
  n: number,
  filed: readonly number[],
  unfound: string | null,
): string => {
  const maybe =
    unfound === null
      ? ""
      : `. The part "${unfound}" was not found among the issues, but it may have been filed: treat an issue with this title that is newer than the Cut comment on #${n} as filed too`;
  if (filed.length === 0) {
    return `cutting #${n} failed with no planned issue listed${maybe}. To go on, remove ask from #${n}: a run then carries it whole`;
  }
  const issues = filed.map((m) => `#${m}`).join(", ");
  return `cutting #${n} failed halfway, with ${issues} filed${maybe}. To keep what was filed, check that #${n} is blocked by ${issues} and has each as a sub-issue, then remove ask from ${issues} and from #${n}: once they are merged, a run on #${n} does what is left. To drop it, close ${issues} as not planned and remove ask from #${n}: a run then carries #${n} whole`;
};

export type CutStance = "may" | "after" | "no";

export const cutStanceOf = (at: {
  readonly mode: RunMode;
  readonly planned: boolean;
  readonly marked: boolean;
}): CutStance => {
  if (at.marked) {
    return "after";
  }
  return at.mode === "driven" && !at.planned ? "may" : "no";
};
