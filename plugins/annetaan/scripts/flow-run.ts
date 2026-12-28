import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, normalize } from "node:path";
import { git, run } from "./command.ts";
import { worktreeList } from "./clone.ts";
import { excludePaths } from "./exclude.ts";
import { withCloneLock } from "./fetch.ts";
import { isDirectory, isFile } from "./fs.ts";
import { realPath } from "./worktree-paths.ts";
import {
  IMPOSSIBLE_FILE,
  expandMissing,
  modelSignature,
  upsertImpossibleEntry,
  type ImpossibleEntry,
  type ImpossibleReason,
} from "./pure/impossible.ts";
import { firstFree, stampOf } from "./pure/reports.ts";
import { splitLines, squeeze } from "./pure/text.ts";
import { Failure, stop, type StatusObject } from "./status.ts";
import { requireLiveWorktree } from "./seats.ts";
import { stampedIn } from "./work-reports.ts";
import { parseRecordLine, recordLine } from "./pure/agent-table.ts";
import {
  DECISIONS,
  DECISIONS_RECORD,
  byModelAnswers,
  decisionEntries,
  decisionsRecordOf,
  type DecisionsRecord,
} from "./pure/decisions-file.ts";
import { FIGURES } from "./pure/figures.ts";
import {
  isoSeconds,
  parsePhaseLine,
  phaseLine,
  transitionPhase,
  type ClosedPhase,
  type PhaseEvent,
} from "./pure/phases.ts";
import {
  openSummary,
  planTasks,
  recordCounts,
  scopeState,
  type ReviewDir,
} from "./pure/review-file.ts";
import {
  nextStep,
  parseRecord,
  HEAD_LINE,
  prHead,
  statusFields,
  type Delivery,
  type DesignSession,
  type IssueRun,
  type RunFields,
  type RunFiles,
  type RunRecord,
} from "./pure/run-record.ts";

export const normPath = (path: string): string => {
  const normal = normalize(path);
  return normal.length > 1 && normal.endsWith("/") ? normal.slice(0, -1) : normal;
};

const runsIn = (root: string): readonly string[] =>
  stampedIn(root).filter((name) => isFile(join(root, name, "run.json")));

export const begin = (wt: string, fields: RunFields): StatusObject => {
  requireLiveWorktree(wt);
  const ignored = run(["git", "-C", wt, "check-ignore", "-q", "work-reports/"]);
  if (ignored.code === 1) {
    stop("not-ignored", `work-reports/ is not ignored in ${wt}`);
  }
  if (ignored.code !== 0) {
    throw new Failure(`git check-ignore failed: ${ignored.stderr.trim()}`);
  }
  const root = join(wt, "work-reports");
  const [earlier] = runsIn(root);
  if (earlier !== undefined) {
    return stop("begun", `${join(root, earlier)} already holds the run of ${wt}`);
  }
  const start = git(wt, ["rev-parse", "HEAD"]).trim();
  const workdir = withCloneLock(wt, (): string => {
    const taken = worktreeList(wt).flatMap((one) => {
      const reports = join(one.path, "work-reports");
      return isDirectory(reports) ? readdirSync(reports) : [];
    });
    const name = firstFree(`${stampOf(new Date())}-${start.slice(0, 7)}`, new Set(taken));
    for (const sub of ["review", "seats"]) {
      mkdirSync(join(root, name, sub), { recursive: true });
    }
    return join(root, name);
  });
  const phases = transitionPhase(
    [],
    { kind: "begin", entry: fields.entry },
    isoSeconds(new Date()),
  );
  const record: RunRecord = { start, ...fields, phases };
  writeFileSync(join(workdir, "run.json"), `${JSON.stringify(record)}\n`);
  return { status: "ok", start, workdir, ...fields, phases };
};

export const currentRun = (
  wt: string,
): { readonly workdir: string; readonly record: RunRecord } => {
  const root = join(wt, "work-reports");
  const names = runsIn(root);
  const [name] = names;
  if (name === undefined) {
    return stop("no-run", `no work directory under ${root} holds a run.json`);
  }
  if (names.length > 1) {
    throw new Failure(`two runs under ${root}: ${names.join(", ")}`);
  }
  const workdir = join(root, name);
  const path = join(workdir, "run.json");
  const record = parseRecord(readFileSync(path, "utf8"));
  if (record === null) {
    throw new Failure(`${path} holds no run.json of this plugin version`);
  }
  return { workdir, record };
};

export const requireIssueRun = (runRecord: RunRecord, what: string): IssueRun => {
  if (runRecord.entry !== "issue") {
    throw new Failure(`${what} needs a run begun with --entry issue`);
  }
  return runRecord;
};

export const updatePhases = (
  workdir: string,
  runRecord: RunRecord,
  event: PhaseEvent,
): RunRecord => {
  const phases = transitionPhase(runRecord.phases, event, isoSeconds(new Date()));
  if (phases === runRecord.phases) {
    return runRecord;
  }
  const updated = { ...runRecord, phases };
  writeFileSync(join(workdir, "run.json"), `${JSON.stringify(updated)}\n`);
  return updated;
};

export const gitFacts = (
  wt: string,
  start: string,
): {
  readonly main: string;
  readonly branch: string | null;
  readonly commit: string;
  readonly progress: readonly string[];
  readonly dirty: boolean;
  readonly merging: boolean;
} => {
  const entries = worktreeList(wt);
  const here = realPath(wt);
  return {
    main: entries[0]?.path ?? "",
    branch: entries.find((one) => realPath(one.path) === here)?.branch ?? null,
    commit: git(wt, ["rev-parse", "HEAD"]).trim(),
    progress: splitLines(git(wt, ["log", "--oneline", `${start}..HEAD`])),
    dirty: git(wt, ["status", "--porcelain"]).trim() !== "",
    merging: run(["git", "-C", wt, "rev-parse", "--verify", "--quiet", "MERGE_HEAD"]).code === 0,
  };
};

export const PLAN = "plan.md";

const DETAIL = /^task-([1-9][0-9]*)\.md$/u;

export const runFiles = (workdir: string): RunFiles => {
  const present = (name: string): string | null => {
    const file = join(workdir, name);
    return isFile(file) ? file : null;
  };
  const detail = join(workdir, "detail");
  const details = isDirectory(detail)
    ? readdirSync(detail)
        .flatMap((name) => {
          const k = DETAIL.exec(name)?.[1];
          return k !== undefined && isFile(join(detail, name))
            ? [{ k: Number(k), path: join(detail, name) }]
            : [];
        })
        .toSorted((a, b) => a.k - b.k)
        .map((one) => one.path)
    : [];
  return {
    design: present("design.md"),
    plan: present(PLAN),
    details,
    merge: present("merge.md"),
    notApproved: present("not-approved.md"),
    designReview: present("design-review.md"),
    log: present("log.md"),
    decisions: present(DECISIONS),
  };
};

const pushedTo = (wt: string, name: string | null): boolean => {
  if (name === null) {
    return false;
  }
  return (
    run(["git", "-C", wt, "merge-base", "--is-ancestor", "HEAD", `refs/remotes/origin/${name}`])
      .code === 0
  );
};

export const mdFiles = (dir: string, prefix: string): readonly (readonly [string, string])[] =>
  isDirectory(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".md") && isFile(join(dir, name)))
        .map((name) => [`${prefix}/${name}`, readFileSync(join(dir, name), "utf8")] as const)
    : [];

export const workdirReview = (workdir: string): ReviewDir =>
  Object.fromEntries([
    ...mdFiles(join(workdir, "review"), "review"),
    ...mdFiles(join(workdir, "drafts"), "drafts"),
  ]);

export const setAsideMerge = (wt: string): void => {
  if (runsIn(join(wt, "work-reports")).length === 0) {
    return;
  }
  const { workdir } = currentRun(wt);
  const rounds = ["review", "drafts"].flatMap((sub) => {
    const dir = join(workdir, sub);
    return isDirectory(dir)
      ? readdirSync(dir)
          .filter((name) => name.startsWith("merge-"))
          .map((name) => join(sub, name))
      : [];
  });
  const paths = [...(isFile(join(workdir, "merge.md")) ? ["merge.md"] : []), ...rounds];
  if (paths.length === 0) {
    return;
  }
  let n = 1;
  while (existsSync(join(workdir, "merges", String(n)))) {
    n += 1;
  }
  for (const path of paths) {
    const target = join(workdir, "merges", String(n), path);
    mkdirSync(dirname(target), { recursive: true });
    renameSync(join(workdir, path), target);
  }
};

export const keptDecisions = (workdir: string): DecisionsRecord | null => {
  const path = join(workdir, DECISIONS_RECORD);
  if (!isFile(path)) {
    return null;
  }
  const kept = decisionsRecordOf(readFileSync(path, "utf8"));
  if (kept === null) {
    throw new Failure(`${path} holds no ${DECISIONS_RECORD} of this plugin version`);
  }
  return kept;
};

export const status = (wt: string): StatusObject => {
  const { workdir, record } = currentRun(wt);
  const review = workdirReview(workdir);
  const { branch, commit, progress, dirty, merging } = gitFacts(wt, record.start);
  const files = runFiles(workdir);
  const tasks = files.plan === null ? null : planTasks(readFileSync(files.plan, "utf8"));
  const pushed = pushedTo(wt, branch ?? (record.entry === "pr" ? record.head : null));
  const delivered = keptDecisions(workdir)?.delivered ?? null;
  const step = nextStep(record, {
    branch,
    commit,
    progress,
    dirty,
    merging,
    pushed,
    delivered,
    tasks,
    files,
    review,
  });
  return {
    status: "ok",
    ...statusFields(record, { workdir, branch, progress, dirty, merging, tasks, step, files }),
    ...(step.scope === null ? {} : scopeState(review, step.scope)),
  };
};

export const designSession = (wt: string, session: DesignSession): StatusObject => {
  const { workdir, record: begunRecord } = currentRun(wt);
  const runRecord = requireIssueRun(begunRecord, "design-session");
  const phases = transitionPhase(
    runRecord.phases,
    { kind: "design-session" },
    isoSeconds(new Date()),
  );
  writeFileSync(
    join(workdir, "run.json"),
    `${JSON.stringify({ ...runRecord, designSession: session, phases })}\n`,
  );
  return { status: "ok", designSession: session };
};

export const decisionsIn = (path: string): ReturnType<typeof decisionEntries> => {
  const design = join(dirname(path), "design.md");
  const figures = join(dirname(path), FIGURES);
  return decisionEntries(
    readFileSync(path, "utf8"),
    isFile(design) ? byModelAnswers(readFileSync(design, "utf8")) : 0,
    new Map(
      (isDirectory(figures) ? readdirSync(figures) : [])
        .filter((name) => name.endsWith(".html"))
        .map((name) => [basename(name, ".html"), statSync(join(figures, name)).size]),
    ),
  );
};

export const requireDelivery = (runRecord: RunRecord): Delivery => {
  if (runRecord.entry !== "issue" || runRecord.decisions === null) {
    throw new Failure("decisions needs a run begun with --decisions issue or pr");
  }
  return runRecord.decisions;
};

export const record = (wt: string): StatusObject => {
  const { workdir, record: begunRecord } = currentRun(wt);
  const log = join(workdir, "log.md");
  const review = join(workdir, "review");
  if (!isFile(log)) {
    stop("no-log", `no log.md in ${workdir}`);
  }
  if (!isDirectory(review)) {
    stop("no-review", `no review/ in ${workdir}`);
  }
  const diff = join(workdir, "changes.diff");
  git(wt, ["diff", `--output=${diff}`, `origin/${begunRecord.base}...HEAD`]);
  const runRecord = updatePhases(workdir, begunRecord, { kind: "record" });
  const counts = recordCounts(workdirReview(workdir));
  const line = recordLine({
    level: runRecord.level,
    source: runRecord.source,
    designRunner: (runRecord.entry === "issue" ? runRecord.designSession?.runner : null) ?? "none",
    tasks: counts.tasks,
    rounds: counts.rounds,
    findings: counts.findings,
  });
  const phases = runRecord.phases
    .filter((entry): entry is ClosedPhase => entry.end !== null)
    .map(phaseLine);
  let lines = readFileSync(log, "utf8")
    .split("\n")
    .filter((one) => {
      const trimmed = one.replace(/\r$/u, "");
      return parseRecordLine(trimmed) === null && parsePhaseLine(trimmed) === null;
    });
  const head = prHead(runRecord);
  if (head.length > 0) {
    let first = 0;
    while (
      first < lines.length &&
      ((lines[first] ?? "").trim() === "" ||
        HEAD_LINE.test((lines[first] ?? "").replace(/\r$/u, "")))
    ) {
      first += 1;
    }
    lines = [...head, "", ...lines.slice(first)];
  }
  const tail = [...phases, line].join("\n");
  writeFileSync(log, `${lines.join("\n").replace(/[\r\n]+$/u, "")}\n\n${tail}\n`);
  return { status: "ok", line, phases, diff };
};

const firstHeading = (path: string | null): string | null => {
  const line =
    path === null
      ? undefined
      : splitLines(readFileSync(path, "utf8")).find((one) => one.startsWith("# "));
  return line === undefined ? null : squeeze(line.slice(2)) || null;
};

type Impossible = {
  readonly reason: ImpossibleReason;
  readonly check: string | null;
  readonly missing: string | null;
};

export const impossible = (wt: string, given: Impossible): StatusObject => {
  requireLiveWorktree(wt);
  const { workdir, record: begunRecord } = currentRun(wt);
  const runRecord = requireIssueRun(begunRecord, "impossible");
  const main = worktreeList(wt)[0]?.path ?? wt;
  const heading = firstHeading(runFiles(workdir).design);
  const runner = runRecord.designSession?.runner ?? "none";
  const entry: ImpossibleEntry = {
    date: stampOf(new Date()).slice(0, 10),
    request: squeeze(`#${runRecord.issue} ${heading ?? ""}`),
    level: runRecord.level,
    source: runRecord.source,
    runner,
    model: modelSignature(runRecord.level, runner),
    reason: given.reason,
    check: squeeze(given.check ?? "") || openSummary(workdirReview(workdir)),
    missing: expandMissing(given.missing),
    report: `work-reports/${basename(workdir)}`,
  };
  return withCloneLock(main, (): StatusObject => {
    excludePaths(main, [`/${IMPOSSIBLE_FILE}`]);
    const path = join(main, IMPOSSIBLE_FILE);
    const upserted = upsertImpossibleEntry(isFile(path) ? readFileSync(path, "utf8") : "", entry);
    writeFileSync(path, upserted.text);
    return { status: "ok", path, action: upserted.action, entry };
  });
};
