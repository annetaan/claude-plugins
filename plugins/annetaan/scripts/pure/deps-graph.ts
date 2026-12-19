import type { DepsRecord, FileTouch, Need } from "./deps-record.ts";
import { escapeRegExp, squeeze } from "./text.ts";

export type Edge = { readonly blocked: number; readonly by: number };

export type Judgement = {
  readonly issues: readonly {
    readonly number: number;
    readonly fingerprint: string;
    readonly files: readonly FileTouch[];
    readonly needs: readonly Need[];
    readonly neededBy: readonly Need[];
  }[];
};

export type GraphIssue = {
  readonly number: number;
  readonly inSet: boolean;
  readonly hold: boolean;
  readonly started: boolean;
  readonly underway: boolean;
  readonly record: DepsRecord | null;
};

export type Change = { readonly blocked: number; readonly by: number; readonly why: string };

export type Held = Change & { readonly action: "add" | "remove" };

export type Unordered = {
  readonly a: number;
  readonly b: number;
  readonly files: readonly string[];
};

export type Wait = { readonly number: number; readonly holds: readonly number[] };

export type RecordLists = {
  readonly number: number;
  readonly needs: readonly Need[];
  readonly owned: readonly number[];
  readonly keptOff: readonly number[];
};

export type Plan =
  | { readonly status: "cycle"; readonly cycle: readonly number[] }
  | {
      readonly status: "ok";
      readonly added: readonly Change[];
      readonly removed: readonly Change[];
      readonly keptOff: readonly Edge[];
      readonly held: readonly Held[];
      readonly unordered: readonly Unordered[];
      readonly waitsOnYou: readonly Wait[];
      readonly records: readonly RecordLists[];
    };

const keyOf = (edge: Edge): string => `${edge.blocked}:${edge.by}`;

const byNumber = (a: number, b: number): number => a - b;

const unique = (numbers: readonly number[]): readonly number[] =>
  [...new Set(numbers)].toSorted(byNumber);

const covers = (dir: string, path: string): boolean => dir.endsWith("/") && path.startsWith(dir);

const matches = (pattern: string, path: string): boolean =>
  new RegExp(`^${pattern.split("*").map(escapeRegExp).join("[^/]*")}$`, "u").test(path);

const unsettled = (
  files: readonly FileTouch[],
  settledFiles: readonly string[],
): readonly FileTouch[] =>
  files.filter(
    ({ path }) => path.endsWith("/") || !settledFiles.some((pattern) => matches(pattern, path)),
  );

const touchesConflict = (x: FileTouch, y: FileTouch): boolean =>
  (x.path === y.path || covers(x.path, y.path) || covers(y.path, x.path)) &&
  (x.kind === "wide" ||
    y.kind === "wide" ||
    (x.kind === "section" && y.kind === "section" && squeeze(x.section) === squeeze(y.section)));

export const conflictingFiles = (
  a: readonly FileTouch[],
  b: readonly FileTouch[],
  settledFiles: readonly string[],
): readonly string[] => {
  const left = unsettled(a, settledFiles);
  const right = unsettled(b, settledFiles);
  const conflicting = [
    ...left.filter((x) => right.some((y) => touchesConflict(x, y))),
    ...right.filter((y) => left.some((x) => touchesConflict(x, y))),
  ];
  return [...new Set(conflicting.map((touch) => touch.path))].toSorted();
};

export const blockersOf = (edges: readonly Edge[]): ReadonlyMap<number, readonly number[]> => {
  const out = new Map<number, number[]>();
  for (const edge of edges) {
    out.set(edge.blocked, [...(out.get(edge.blocked) ?? []), edge.by]);
  }
  return out;
};

const reaches = (
  blockers: ReadonlyMap<number, readonly number[]>,
  from: number,
  to: number,
): boolean => {
  const seen = new Set<number>();
  const todo = [from];
  for (let n = todo.pop(); n !== undefined; n = todo.pop()) {
    if (n === to) {
      return true;
    }
    if (!seen.has(n)) {
      seen.add(n);
      todo.push(...(blockers.get(n) ?? []));
    }
  }
  return false;
};

export const findCycle = (edges: readonly Edge[]): readonly number[] => {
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

export const holdsOf = (
  blockers: ReadonlyMap<number, readonly number[]>,
  holds: ReadonlySet<number>,
  from: number,
): readonly number[] => {
  const seen = new Set<number>([from]);
  const found: number[] = [];
  const todo = [...(blockers.get(from) ?? [])];
  for (let n = todo.pop(); n !== undefined; n = todo.pop()) {
    if (!seen.has(n)) {
      seen.add(n);
      if (holds.has(n)) {
        found.push(n);
      }
      todo.push(...(blockers.get(n) ?? []));
    }
  }
  return unique(found);
};

const addNeeds = (needs: readonly Need[], more: readonly Need[]): readonly Need[] => {
  const out = [...needs];
  for (const need of more) {
    if (!out.some((n) => n.number === need.number)) {
      out.push(need);
    }
  }
  return out.toSorted((a, b) => a.number - b.number);
};

export const mergeJudgement = (
  records: ReadonlyMap<number, DepsRecord>,
  judgement: Judgement,
): ReadonlyMap<number, DepsRecord> => {
  const judged = new Set(judgement.issues.map((entry) => entry.number));
  const neededBy = (y: number): readonly Need[] =>
    judgement.issues.flatMap((x) =>
      x.number === y
        ? []
        : x.neededBy
            .filter((need) => need.number === y)
            .map((need) => ({ number: x.number, why: need.why })),
    );
  const out = new Map<number, DepsRecord>();
  for (const [n, record] of records) {
    if (!judged.has(n)) {
      out.set(n, {
        ...record,
        needs: addNeeds(
          record.needs.filter((need) => !judged.has(need.number)),
          neededBy(n),
        ),
        keptOff: record.keptOff.filter((m) => !judged.has(m)),
      });
    }
  }
  for (const entry of judgement.issues) {
    out.set(entry.number, {
      fingerprint: entry.fingerprint,
      files: entry.files,
      needs: addNeeds(
        entry.needs.filter((need) => need.number !== entry.number),
        neededBy(entry.number),
      ),
      owned: records.get(entry.number)?.owned ?? [],
      keptOff: [],
    });
  }
  return out;
};

const rank = (issue: GraphIssue, waiting: boolean): readonly number[] => [
  issue.started ? 0 : 1,
  issue.underway ? 0 : 1,
  waiting ? 1 : 0,
  issue.number,
];

const goesFirst = (a: readonly number[], b: readonly number[]): boolean => {
  for (const [i, value] of a.entries()) {
    const other = b[i] ?? 0;
    if (value !== other) {
      return value < other;
    }
  }
  return false;
};

export const derive = (
  issues: readonly GraphIssue[],
  github: readonly Edge[],
  settledFiles: readonly string[],
): Plan => {
  const byNo = new Map(issues.map((issue) => [issue.number, issue]));
  const open = (n: number): boolean => byNo.has(n);
  const inSet = (n: number): boolean => byNo.get(n)?.inSet === true;
  const started = (n: number): boolean => byNo.get(n)?.started === true;
  const holds = new Set(issues.filter((issue) => issue.hold).map((issue) => issue.number));
  const onGithub = new Set(github.map(keyOf));
  const owned = new Set(
    issues.flatMap((issue) =>
      (issue.record?.owned ?? []).map((by) => keyOf({ blocked: issue.number, by })),
    ),
  );
  const newlyKeptOff: readonly Edge[] = issues.flatMap((issue) =>
    (issue.record?.owned ?? [])
      .filter((by) => open(by) && !onGithub.has(keyOf({ blocked: issue.number, by })))
      .map((by) => ({ blocked: issue.number, by })),
  );
  const keptOff = new Set([
    ...issues.flatMap((issue) =>
      (issue.record?.keptOff ?? []).map((by) => keyOf({ blocked: issue.number, by })),
    ),
    ...newlyKeptOff.map(keyOf),
  ]);
  const setIssues = issues.filter((issue) => issue.inSet).toSorted((a, b) => a.number - b.number);
  const whyOf = new Map<string, string>();
  const allNeeds: readonly Edge[] = setIssues.flatMap((issue) =>
    (issue.record?.needs ?? []).flatMap((need) => {
      const edge = { blocked: issue.number, by: need.number };
      if (need.number === issue.number || !inSet(need.number)) {
        return [];
      }
      whyOf.set(keyOf(edge), need.why);
      return [edge];
    }),
  );
  const needEdges = allNeeds.filter((edge) => !keptOff.has(keyOf(edge)));
  const heldAdd = (edge: Edge): boolean => started(edge.blocked) && !onGithub.has(keyOf(edge));
  const kept = github.filter((edge) => !owned.has(keyOf(edge)) || started(edge.blocked));
  const cycle = findCycle([...kept, ...needEdges]);
  if (cycle.length > 0) {
    return { status: "cycle", cycle };
  }
  const waitingBefore = blockersOf([...kept, ...needEdges]);
  const waits = (n: number): boolean => holdsOf(waitingBefore, holds, n).length > 0;
  const so = [...kept, ...needEdges.filter((edge) => !heldAdd(edge))];
  const unorderablePairs = new Set(
    allNeeds
      .filter((edge) => keptOff.has(keyOf(edge)) || heldAdd(edge))
      .flatMap((edge) => [keyOf(edge), `${edge.by}:${edge.blocked}`]),
  );
  const shared: Edge[] = [];
  const unordered: Unordered[] = [];
  for (const [i, a] of setIssues.entries()) {
    for (const b of setIssues.slice(i + 1)) {
      const files = conflictingFiles(a.record?.files ?? [], b.record?.files ?? [], settledFiles);
      if (files.length === 0) {
        continue;
      }
      const blockers = blockersOf([...so, ...shared]);
      if (reaches(blockers, a.number, b.number) || reaches(blockers, b.number, a.number)) {
        continue;
      }
      const first = goesFirst(rank(a, waits(a.number)), rank(b, waits(b.number))) ? a : b;
      const edge = { blocked: first === a ? b.number : a.number, by: first.number };
      if (keptOff.has(keyOf(edge)) || heldAdd(edge) || unorderablePairs.has(keyOf(edge))) {
        unordered.push({ a: a.number, b: b.number, files });
        continue;
      }
      whyOf.set(keyOf(edge), `both change ${files.join(", ")}`);
      shared.push(edge);
    }
  }
  const wanted = new Set([...needEdges, ...shared].map(keyOf));
  const added: Change[] = [];
  const removed: Change[] = [];
  const held: Held[] = [];
  const ownedAfter = new Map<number, number[]>();
  const own = (edge: Edge): void => {
    ownedAfter.set(edge.blocked, [...(ownedAfter.get(edge.blocked) ?? []), edge.by]);
  };
  for (const edge of [...needEdges, ...shared].toSorted(
    (x, y) => x.blocked - y.blocked || x.by - y.by,
  )) {
    const change = { ...edge, why: whyOf.get(keyOf(edge)) ?? "" };
    if (onGithub.has(keyOf(edge))) {
      if (owned.has(keyOf(edge))) {
        own(edge);
      }
    } else if (started(edge.blocked)) {
      held.push({ ...change, action: "add" });
    } else {
      added.push(change);
      own(edge);
    }
  }
  for (const issue of issues) {
    for (const by of issue.record?.owned ?? []) {
      const edge = { blocked: issue.number, by };
      if (!open(by) || !onGithub.has(keyOf(edge)) || wanted.has(keyOf(edge))) {
        continue;
      }
      const why = inSet(issue.number) && inSet(by) ? "no longer needed" : "out of the set";
      if (started(issue.number)) {
        held.push({ ...edge, why, action: "remove" });
        own(edge);
      } else {
        removed.push({ ...edge, why });
      }
    }
  }
  const finalEdges = [
    ...github.filter((edge) => !removed.some((r) => keyOf(r) === keyOf(edge))),
    ...added,
  ];
  const after = blockersOf(finalEdges);
  const waitsOnYou = setIssues.flatMap((issue) => {
    const found = holdsOf(after, holds, issue.number);
    return found.length === 0 ? [] : [{ number: issue.number, holds: found }];
  });
  const keptOffAfter: readonly Edge[] = issues.flatMap((issue) =>
    unique(
      [
        ...(issue.record?.keptOff ?? []),
        ...newlyKeptOff.filter((e) => e.blocked === issue.number).map((e) => e.by),
      ].filter(open),
    ).map((by) => ({ blocked: issue.number, by })),
  );
  const records = issues.flatMap((issue) =>
    issue.record === null
      ? []
      : [
          {
            number: issue.number,
            needs: issue.record.needs.filter((need) => open(need.number)),
            owned: unique(ownedAfter.get(issue.number) ?? []),
            keptOff: keptOffAfter.filter((e) => e.blocked === issue.number).map((e) => e.by),
          },
        ],
  );
  return {
    status: "ok",
    added,
    removed: removed.toSorted((x, y) => x.blocked - y.blocked || x.by - y.by),
    keptOff: keptOffAfter,
    held,
    unordered,
    waitsOnYou,
    records,
  };
};
