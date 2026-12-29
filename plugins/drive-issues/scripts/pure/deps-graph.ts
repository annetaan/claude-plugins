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
  readonly orderable: boolean;
  readonly hold: boolean;
  readonly record: DepsRecord | null;
  readonly designed: readonly FileTouch[] | null;
};

export type Change = { readonly blocked: number; readonly by: number; readonly why: string };

export type Conflict = {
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

export type OkPlan = {
  readonly status: "ok";
  readonly needs: readonly Change[];
  readonly added: readonly Change[];
  readonly removed: readonly Change[];
  readonly keptOff: readonly Edge[];
  readonly waitsOnYou: readonly Wait[];
  readonly records: readonly RecordLists[];
};

export type Plan = { readonly status: "cycle"; readonly cycle: readonly number[] } | OkPlan;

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

export const reachOf = (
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

export const holdsOf = (
  blockers: ReadonlyMap<number, readonly number[]>,
  holds: ReadonlySet<number>,
  from: number,
): readonly number[] => unique([...reachOf(blockers, from)].filter((n) => holds.has(n)));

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
  unseen: ReadonlySet<number>,
): ReadonlyMap<number, DepsRecord> => {
  const judged = new Set(judgement.issues.map((entry) => entry.number));
  const edited = new Set(
    judgement.issues
      .filter((entry) => entry.fingerprint !== records.get(entry.number)?.fingerprint)
      .map((entry) => entry.number),
  );
  const pairUnseen = (n: number, m: number): boolean => unseen.has(n) || unseen.has(m);
  const stillKeptOff = (n: number): readonly number[] =>
    (records.get(n)?.keptOff ?? []).filter(
      (m) => pairUnseen(n, m) || !(edited.has(n) || edited.has(m)),
    );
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
          record.needs.filter((need) => pairUnseen(n, need.number) || !judged.has(need.number)),
          neededBy(n),
        ),
        keptOff: stillKeptOff(n),
      });
    }
  }
  for (const entry of judgement.issues) {
    out.set(entry.number, {
      fingerprint: entry.fingerprint,
      files: entry.files,
      needs: addNeeds(
        [
          ...entry.needs.filter((need) => need.number !== entry.number),
          ...(records.get(entry.number)?.needs ?? []).filter((need) => unseen.has(need.number)),
        ],
        neededBy(entry.number),
      ),
      owned: records.get(entry.number)?.owned ?? [],
      keptOff: stillKeptOff(entry.number),
    });
  }
  return out;
};

export const plannedFiles = ({
  designed,
  record,
}: {
  readonly designed: readonly FileTouch[] | null;
  readonly record: { readonly files: readonly FileTouch[] } | null;
}): readonly FileTouch[] => designed ?? record?.files ?? [];

export const conflictsOf = (
  issues: readonly Pick<GraphIssue, "number" | "inSet" | "record" | "designed">[],
  settledFiles: readonly string[],
): readonly Conflict[] => {
  const set = issues.filter((issue) => issue.inSet).toSorted((a, b) => a.number - b.number);
  return set.flatMap((a, i) =>
    set.slice(i + 1).flatMap((b) => {
      const files = conflictingFiles(plannedFiles(a), plannedFiles(b), settledFiles);
      return files.length === 0 ? [] : [{ a: a.number, b: b.number, files }];
    }),
  );
};

export const derive = (issues: readonly GraphIssue[], github: readonly Edge[]): Plan => {
  const byNo = new Map(issues.map((issue) => [issue.number, issue]));
  const open = (n: number): boolean => byNo.has(n);
  const orderable = (n: number): boolean => byNo.get(n)?.orderable === true;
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
  const needs: readonly Change[] = issues
    .filter((issue) => issue.orderable)
    .flatMap((issue) =>
      (issue.record?.needs ?? [])
        .filter((need) => need.number !== issue.number && orderable(need.number))
        .map((need): Change => ({ blocked: issue.number, by: need.number, why: need.why })),
    )
    .filter((need) => !keptOff.has(keyOf(need)))
    .toSorted((x, y) => x.blocked - y.blocked || x.by - y.by);
  const kept = github.filter((edge) => !owned.has(keyOf(edge)));
  const cycle = findCycle([...kept, ...needs]);
  if (cycle.length > 0) {
    return { status: "cycle", cycle };
  }
  const wanted = new Set(needs.map(keyOf));
  const added: Change[] = [];
  const removed: Change[] = [];
  const ownedAfter = new Map<number, number[]>();
  const own = (edge: Edge): void => {
    ownedAfter.set(edge.blocked, [...(ownedAfter.get(edge.blocked) ?? []), edge.by]);
  };
  for (const need of needs) {
    if (onGithub.has(keyOf(need))) {
      if (owned.has(keyOf(need))) {
        own(need);
      }
    } else {
      added.push(need);
      own(need);
    }
  }
  for (const issue of issues) {
    for (const by of issue.record?.owned ?? []) {
      const edge = { blocked: issue.number, by };
      if (!open(by) || !onGithub.has(keyOf(edge)) || wanted.has(keyOf(edge))) {
        continue;
      }
      removed.push({
        ...edge,
        why: orderable(issue.number) && orderable(by) ? "no longer needed" : "out of the set",
      });
    }
  }
  const finalEdges = [
    ...github.filter((edge) => !removed.some((r) => keyOf(r) === keyOf(edge))),
    ...added,
  ];
  const after = blockersOf(finalEdges);
  const setIssues = issues.filter((issue) => issue.inSet).toSorted((a, b) => a.number - b.number);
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
    needs,
    added,
    removed: removed.toSorted((x, y) => x.blocked - y.blocked || x.by - y.by),
    keptOff: keptOffAfter,
    waitsOnYou,
    records,
  };
};
