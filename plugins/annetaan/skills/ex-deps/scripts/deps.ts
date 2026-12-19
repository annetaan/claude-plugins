import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "../../../scripts/command.ts";
import {
  bodyEdited,
  bodyOf,
  commentDeleted,
  commentEdited,
  commentPosted,
  commentsOf,
  keptDashboard,
  lowestOpenDashboard,
  type Dashboard,
  type DashboardSpec,
} from "../../../scripts/dashboards.ts";
import {
  DEPS_DASHBOARD_LABEL,
  DRIVE_DASHBOARD_LABEL,
  type Issue,
  originDefault,
  readGithub,
  repo,
  runOk,
  settingsAt,
} from "../../../scripts/open-issues.ts";
import { DEPS_MARKER } from "../../../scripts/pure/comment-markers.ts";
import {
  attempted,
  DEPS_LOCK_TTL_MS,
  DEPS_TRIES,
  depsLockOf,
  renderDepsDashboard,
  renderDepsLock,
  triesAt,
  triesOf,
  withStale,
  type DepsLock,
  type StaleIssue,
} from "../../../scripts/pure/deps-dashboard.ts";
import {
  conflictsOf,
  type Conflict,
  derive,
  type Edge,
  type GraphIssue,
  type Judgement,
  mergeJudgement,
  type OkPlan,
} from "../../../scripts/pure/deps-graph.ts";
import { type FileTouch, renderRecord } from "../../../scripts/pure/deps-record.ts";
import { parseOrderSettings } from "../../../scripts/pure/order-settings.ts";
import { SETTINGS_PATH } from "../../../scripts/pure/settings-file.ts";
import { squeeze } from "../../../scripts/pure/text.ts";
import { Failure, UsageError, entry } from "../../../scripts/status.ts";

const DEPS_DASHBOARD: DashboardSpec = {
  label: DEPS_DASHBOARD_LABEL,
  title: "ex-deps dashboard",
  color: "C5DEF5",
  description:
    "How the open issues depend on each other, and the lock that lets one ex-deps run work at a time.",
  marker: DEPS_MARKER,
  body: renderDepsDashboard(null),
};

const USAGE = `usage: deps.sh read --out <dir>     take the lock, read the open issues for the judge, and write <dir>/issues.json
       deps.sh apply --out <dir>    derive the blocked-by edges from the records and <dir>/judgement.json, write
                                    them, the records and the report, and release the lock

Run both from inside a clone. Each prints one JSON object and exits 0 on ok and on stop. Exit 1 is a usage error or
an unexpected failure, with "deps: <message>" on stderr.

The set: the open issues, except those labelled decision, ask, ${DEPS_DASHBOARD_LABEL} or ${DRIVE_DASHBOARD_LABEL}, the
sub-issues of a parent labelled project, and those with a label exclude-labels names in ${SETTINGS_PATH} on origin's
default branch. A hold is an open issue labelled ask or decision, or with an excluded label, and never a dashboard
issue: an issue it blocks, directly or through open blockers, waits on the user.

The edges: one for each need, and none for a conflict. An edge an earlier run drew that no need wants comes off, and one
a person or another skill drew stays.

Likely conflicts: the pairs of the set whose changes to a file are likely to conflict: both change the same section of
it, or one changes it widely. A directory covers every path under it. Two changes that only add to a file, an addition
beside a section, and two different sections do not conflict. A file a merge-resolver-files pattern in
${SETTINGS_PATH} on origin's default branch matches conflicts for no pair. A pattern matches a whole path, * any run of
characters except /, such as merge-resolver-files: [package-lock.json, packages/*/version.json]. The records keep every
file. The dashboard lists the pairs, and ex-drive keeps them apart when it picks.

The dashboard: one open issue labelled ${DEPS_DASHBOARD_LABEL}, titled "${DEPS_DASHBOARD.title}". read keeps the lowest open one,
reopens the lowest closed one when none is open, creates one when none exists, and closes every other open one with
"${DEPS_MARKER} Closed as a duplicate of #<n>.". Its body has the needs, the issues that wait on
the user, the edges held back and the likely conflicts as the last run that ended ok left them, cut at 60,000
characters in the list of the conflicts, and ends with ## Stale: the issues whose present text is not judged, each
with its fingerprint and how many runs took it up. Only a run that holds the lock writes the body.
The lock: a comment "${DEPS_MARKER} Lock: <login> (updated <ISO 8601 UTC>)" on the dashboard, posted by read and
deleted by the run that posted it. It lapses ${DEPS_LOCK_TTL_MS / 60_000} minutes after its last refresh (read or apply). The live
lock comment with the lowest id holds the lock, whoever wrote it: one run holds it at a time, also among the runs of
one login. <dir>/lock.json, {"dashboard","comment","applies"}, names the run's lock comment.

read fetches origin's default branch and reads ${SETTINGS_PATH} there. Then it keeps the dashboard and takes the lock:
        it stops locked while another lock is live, deletes the lapsed lock comments and posts its own. When the
        issue list then shows a lower open dashboard, it deletes its comment and starts over on that one; a list
        that does not show the dashboard it just created yet is no reason to. Then it reads the comments again
        and holds the lock only when its comment is the holder, otherwise it deletes its comment and stops locked. Holding, it writes <dir>/lock.json, reads the open issues on GitHub, creates the label
        ask when the repository lacks it, adds one attempt for each stale issue to ## Stale of the dashboard's body,
        starting from 1 for a text not tried yet, and then writes <dir>/issues.json:
        {"ref","sha","issues":[{"number","title","url","body","labels","project","subIssues":
        [{"number","title","body"}],"fingerprint","stale",
        "record":{"files":[{"path","kind","section"}],"needs":[{"number","why"}]}|null}]}
        kind is append, section or wide, and section is there with kind section only.
        stale: no record, or its Judged: line differs from fingerprint. Every run takes up every stale issue. A drive
        starts ex-deps only for a text tried fewer than ${DEPS_TRIES} times. It prints
        {"status":"ok","ref","sha","excludeLabels","set","stale","file","dashboard":{"number","url"}}.
        An unexpected failure after it posted its lock comment deletes that comment.
apply first checks the lock: its comment of <dir>/lock.json still there, live and the holder. A lapsed comment is
        never refreshed. Holding, it refreshes the comment, then reads GitHub again, ${SETTINGS_PATH} at the sha of
        issues.json, and <dir>/judgement.json when it is there:
        {"issues":[{"number","fingerprint","files":[{"path","kind","section"}],"needs":[{"number","why"}],
        "neededBy":[{"number","why"}]}]}
        kind is append, section or wide. section is one non-empty line, given with kind section only, and never on a
        path that ends in /.
        It removes the edges it no longer wants, then adds the new ones, then writes the records and the dashboard's
        body, where a judged issue leaves ## Stale, deletes its lock comment, and prints
        {"status":"ok","added","removed","keptOff","held","waitsOnYou","stale","records",
        "dashboard":{"number","url"}}.
        It deletes its lock comment on every end, except the first judgement or cycle stop of the run: that one
        keeps the lock for one more apply, counted in applies of lock.json.
Stops, each writing nothing else: {"status":"stop","reason":"settings","problems"} when exclude-labels or
merge-resolver-files in ${SETTINGS_PATH} cannot be read; from read, {"status":"stop","reason":"locked","holder","lapses","url"} when another
run holds the lock, holder its login, lapses the ISO 8601 time it lapses unless refreshed and url its comment's,
each null when no live lock showed after the run posted its own; from apply,
{"status":"stop","reason":"lost","holder"} when the run's lock comment lapsed or another run holds the lock, holder
that run's login or null, {"status":"stop","reason":"judgement","problems"} when the judgement misses a stale issue,
names a number outside the set or does not parse, and {"status":"stop","reason":"cycle","cycle"} when the needs
close a cycle with the edges on GitHub.
`;

const ASK_DESCRIPTION =
  "A decision only you can make. The issues it blocks wait until you close it.";

const printed = (value: unknown): string => `${JSON.stringify(value)}\n`;

const topLevel = (): string => {
  const top = run(["git", "rev-parse", "--show-toplevel"]);
  if (top.code !== 0) {
    throw new Failure("run deps.sh inside a clone");
  }
  return top.stdout.trim();
};

const outDir = (args: readonly string[]): string => {
  const [flag, dir] = args;
  if (args.length !== 2 || flag !== "--out" || dir === undefined || dir === "") {
    throw new UsageError("give --out <dir>");
  }
  return dir;
};

type LockFile = { readonly dashboard: number; readonly comment: number; readonly applies: number };

type Taken =
  | { readonly dashboard: Dashboard; readonly comment: number }
  | { readonly stop: string };

const lockUrl = (dashboard: Dashboard, lock: DepsLock): string =>
  `${dashboard.url}#issuecomment-${lock.commentId}`;

const locked = (dashboard: Dashboard, holder: DepsLock | null): Taken => ({
  stop: printed({
    status: "stop",
    reason: "locked",
    holder: holder?.login ?? null,
    lapses: holder === null ? null : new Date(holder.updatedAtMs + DEPS_LOCK_TTL_MS).toISOString(),
    url: holder === null ? null : lockUrl(dashboard, holder),
  }),
});

const released = <T>(full: string, comment: number, work: () => T): T => {
  try {
    return work();
  } catch (error) {
    commentDeleted(full, comment);
    throw error;
  }
};

const lockTaken = (full: string, login: string, nowMs: number): Taken => {
  for (;;) {
    const dashboard = keptDashboard(full, DEPS_DASHBOARD);
    const before = depsLockOf(commentsOf(full, dashboard.number), nowMs);
    if (before.holder !== null) {
      return locked(dashboard, before.holder);
    }
    for (const id of before.expiredIds) {
      commentDeleted(full, id);
    }
    const comment = commentPosted(
      full,
      dashboard.number,
      renderDepsLock(login, new Date(nowMs).toISOString()),
    );
    const checked = released(full, comment, (): Taken | null => {
      const lowest = lowestOpenDashboard(full, DEPS_DASHBOARD_LABEL);
      if (lowest !== null && lowest < dashboard.number) {
        commentDeleted(full, comment);
        return null;
      }
      const after = depsLockOf(commentsOf(full, dashboard.number), nowMs);
      if (after.holder?.commentId === comment) {
        return { dashboard, comment };
      }
      commentDeleted(full, comment);
      return locked(dashboard, after.holder);
    });
    if (checked !== null) {
      return checked;
    }
  }
};

const issuesRead = (
  out: string,
  full: string,
  { ref, sha }: { readonly ref: string; readonly sha: string },
  excludeLabels: readonly string[],
  dashboard: Dashboard,
): string => {
  const github = readGithub(full, excludeLabels);
  if (!github.askExists) {
    runOk(["gh", "label", "create", "ask", "--color", "d93f0b", "--description", ASK_DESCRIPTION]);
  }
  const set = github.issues.filter((issue) => issue.inSet);
  const isStale = (issue: Issue): boolean => issue.record?.fingerprint !== issue.fingerprint;
  const stale = set.filter(isStale);
  if (stale.length > 0) {
    const body = bodyOf(dashboard.number);
    bodyEdited(full, dashboard.number, withStale(body, attempted(stale, triesOf(body))));
  }
  const file = join(out, "issues.json");
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        ref,
        sha,
        issues: set.map((issue) => ({
          number: issue.number,
          title: issue.title,
          url: issue.url,
          body: issue.body,
          labels: issue.labels,
          project: issue.project,
          subIssues: issue.subIssues,
          fingerprint: issue.fingerprint,
          stale: isStale(issue),
          record:
            issue.record === null ? null : { files: issue.record.files, needs: issue.record.needs },
        })),
      },
      null,
      1,
    )}\n`,
  );
  return printed({
    status: "ok",
    ref,
    sha,
    excludeLabels,
    set: set.map((issue) => issue.number),
    stale: stale.map((issue) => issue.number),
    file,
    dashboard: { number: dashboard.number, url: dashboard.url },
  });
};

const read = (args: readonly string[]): string => {
  const out = outDir(args);
  const top = topLevel();
  const { ref, sha } = originDefault(top);
  const settings = parseOrderSettings(settingsAt(top, sha));
  if ("problems" in settings) {
    return printed({ status: "stop", reason: "settings", problems: settings.problems });
  }
  const full = repo();
  const login = runOk(["gh", "api", "user", "--jq", ".login"]).trim();
  const taken = lockTaken(full, login, Date.now());
  if ("stop" in taken) {
    return taken.stop;
  }
  return released(full, taken.comment, () => {
    mkdirSync(out, { recursive: true });
    const lock: LockFile = {
      dashboard: taken.dashboard.number,
      comment: taken.comment,
      applies: 0,
    };
    writeFileSync(join(out, "lock.json"), `${JSON.stringify(lock)}\n`);
    return issuesRead(out, full, { ref, sha }, settings.excludeLabels, taken.dashboard);
  });
};

type ReadFile = {
  readonly sha: string;
  readonly issues: readonly {
    readonly number: number;
    readonly fingerprint: string;
    readonly stale: boolean;
  }[];
};

const isNeedList = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.every(
    (need: unknown) =>
      typeof need === "object" &&
      need !== null &&
      Number.isInteger((need as { readonly number?: unknown }).number) &&
      typeof (need as { readonly why?: unknown }).why === "string",
  );

const isTouch = (value: unknown): boolean => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { path, kind, section } = value as {
    readonly path?: unknown;
    readonly kind?: unknown;
    readonly section?: unknown;
  };
  return (
    typeof path === "string" &&
    (kind === "section"
      ? typeof section === "string"
      : (kind === "append" || kind === "wide") && section === undefined)
  );
};

const touchProblems = (touch: FileTouch): readonly string[] => {
  const file = JSON.stringify(touch.path);
  const unwritable = /^[^`\r\n]+$/u.test(touch.path)
    ? []
    : [`the file ${file} cannot be written in a record`];
  if (touch.kind !== "section") {
    return unwritable;
  }
  return [
    ...unwritable,
    ...(touch.path.endsWith("/") ? [`the directory ${file} has a section`] : []),
    ...(/[\r\n]/u.test(touch.section) || squeeze(touch.section) === ""
      ? [`the section ${JSON.stringify(touch.section)} of ${file} is not one non-empty line`]
      : []),
  ];
};

const judgementOf = (
  dir: string,
  readSet: ReadFile,
): { readonly judgement: Judgement } | { readonly problems: readonly string[] } => {
  const path = join(dir, "judgement.json");
  const stale = readSet.issues.filter((issue) => issue.stale).map((issue) => issue.number);
  if (!existsSync(path)) {
    return stale.length === 0
      ? { judgement: { issues: [] } }
      : { problems: stale.map((n) => `#${n} is stale and judgement.json is missing`) };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return { problems: [`judgement.json does not parse: ${(error as Error).message}`] };
  }
  const entries = (raw as { readonly issues?: unknown } | null)?.issues;
  if (
    !Array.isArray(entries) ||
    !entries.every(
      (e: unknown) =>
        typeof e === "object" &&
        e !== null &&
        Number.isInteger((e as { readonly number?: unknown }).number) &&
        typeof (e as { readonly fingerprint?: unknown }).fingerprint === "string" &&
        Array.isArray((e as { readonly files?: unknown }).files) &&
        (e as { readonly files: readonly unknown[] }).files.every(isTouch) &&
        isNeedList((e as { readonly needs?: unknown }).needs) &&
        isNeedList((e as { readonly neededBy?: unknown }).neededBy),
    )
  ) {
    return {
      problems: [
        'judgement.json does not parse: it is not {"issues":[...]} in the shape --help gives',
      ],
    };
  }
  const judgement = raw as Judgement;
  const known = new Map(readSet.issues.map((issue) => [issue.number, issue.fingerprint]));
  const problems: string[] = [];
  const judged = judgement.issues.map((e) => e.number);
  for (const e of judgement.issues) {
    if (!known.has(e.number)) {
      problems.push(`#${e.number} is outside the set`);
    } else if (known.get(e.number) !== e.fingerprint) {
      problems.push(`#${e.number}: the fingerprint is not the one issues.json gives`);
    }
    for (const need of [...e.needs, ...e.neededBy]) {
      if (!known.has(need.number)) {
        problems.push(`#${e.number} names #${need.number}, which is outside the set`);
      }
      if (squeeze(need.why) === "") {
        problems.push(`#${e.number} names #${need.number} with an empty why`);
      }
    }
    problems.push(...e.files.flatMap(touchProblems).map((problem) => `#${e.number}: ${problem}`));
  }
  for (const n of new Set(judged.filter((n, i) => judged.indexOf(n) !== i))) {
    problems.push(`#${n} is judged twice`);
  }
  for (const n of stale) {
    if (!judged.includes(n)) {
      problems.push(`#${n} is stale and the judgement does not judge it`);
    }
  }
  return problems.length > 0 ? { problems } : { judgement };
};

const writeRecord = (full: string, issue: Issue, body: string): void => {
  const payload = JSON.stringify({ body });
  if (issue.comment === null) {
    runOk(
      ["gh", "api", "-X", "POST", `repos/${full}/issues/${issue.number}/comments`, "--input", "-"],
      payload,
    );
  } else {
    runOk(
      [
        "gh",
        "api",
        "-X",
        "PATCH",
        `repos/${full}/issues/comments/${issue.comment.id}`,
        "--input",
        "-",
      ],
      payload,
    );
  }
};

type Stopped =
  | { readonly status: "stop"; readonly reason: "settings"; readonly problems: readonly string[] }
  | { readonly status: "stop"; readonly reason: "judgement"; readonly problems: readonly string[] }
  | { readonly status: "stop"; readonly reason: "cycle"; readonly cycle: readonly number[] };

type Written = Pick<OkPlan, "needs" | "added" | "removed" | "keptOff" | "held" | "waitsOnYou"> & {
  readonly status: "ok";
  readonly conflicts: readonly Conflict[];
  readonly stale: readonly Pick<StaleIssue, "number" | "fingerprint">[];
  readonly records: readonly number[];
};

const fileOf = <T>(out: string, name: string): T => {
  try {
    return JSON.parse(readFileSync(join(out, name), "utf8")) as T;
  } catch {
    throw new Failure(`no ${name} in ${out}. run deps.sh read --out ${out} first`);
  }
};

const apply = (args: readonly string[]): string => {
  const out = outDir(args);
  const top = topLevel();
  const readSet = fileOf<ReadFile>(out, "issues.json");
  const lock = fileOf<LockFile>(out, "lock.json");
  const full = repo();
  return released(full, lock.comment, () => {
    const nowMs = Date.now();
    const comments = commentsOf(full, lock.dashboard);
    const holder = depsLockOf(comments, nowMs).holder;
    const own = comments.find((comment) => comment.id === lock.comment);
    if (own === undefined || holder?.commentId !== lock.comment) {
      if (own !== undefined) {
        commentDeleted(full, own.id);
      }
      return printed({ status: "stop", reason: "lost", holder: holder?.login ?? null });
    }
    const at = new Date(nowMs).toISOString();
    commentEdited(full, lock.comment, renderDepsLock(own.login, at));
    const result = applied(out, top, full, readSet);
    if (result.status === "stop" && result.reason !== "settings" && lock.applies === 0) {
      writeFileSync(join(out, "lock.json"), `${JSON.stringify({ ...lock, applies: 1 })}\n`);
      return printed(result);
    }
    if (result.status === "stop") {
      commentDeleted(full, lock.comment);
      return printed(result);
    }
    const { status, needs, added, removed, keptOff, held, waitsOnYou, conflicts, records } = result;
    const tries = triesOf(bodyOf(lock.dashboard));
    const url = bodyEdited(
      full,
      lock.dashboard,
      renderDepsDashboard({
        login: own.login,
        at,
        sha: readSet.sha,
        needs,
        waitsOnYou,
        held,
        conflicts,
        stale: result.stale.map(({ number, fingerprint }) => ({
          number,
          fingerprint,
          tries: triesAt(tries, { number, fingerprint }),
        })),
      }),
    );
    commentDeleted(full, lock.comment);
    return printed({
      status,
      added,
      removed,
      keptOff,
      held,
      waitsOnYou,
      stale: result.stale.map((issue) => issue.number),
      records,
      dashboard: { number: lock.dashboard, url },
    });
  });
};

const applied = (out: string, top: string, full: string, readSet: ReadFile): Stopped | Written => {
  const settings = parseOrderSettings(settingsAt(top, readSet.sha));
  if ("problems" in settings) {
    return { status: "stop", reason: "settings", problems: settings.problems };
  }
  const judged = judgementOf(out, readSet);
  if ("problems" in judged) {
    return { status: "stop", reason: "judgement", problems: judged.problems };
  }
  const github = readGithub(full, settings.excludeLabels);
  const now = new Map(github.issues.map((issue) => [issue.number, issue]));
  const fresh = judged.judgement.issues.filter((e) => {
    const issue = now.get(e.number);
    return issue !== undefined && issue.inSet && issue.fingerprint === e.fingerprint;
  });
  const records = new Map(
    github.issues.flatMap((issue) =>
      issue.record === null ? [] : [[issue.number, issue.record] as const],
    ),
  );
  const merged = mergeJudgement(records, { issues: fresh });
  const graphIssues: readonly GraphIssue[] = github.issues.map((issue) => ({
    number: issue.number,
    inSet: issue.inSet,
    hold: issue.hold,
    started: issue.started,
    record: merged.get(issue.number) ?? null,
  }));
  const edges: readonly Edge[] = github.issues.flatMap((issue) =>
    issue.blockedBy.filter((by) => now.has(by)).map((by) => ({ blocked: issue.number, by })),
  );
  const plan = derive(graphIssues, edges);
  if (plan.status === "cycle") {
    return { status: "stop", reason: "cycle", cycle: plan.cycle };
  }
  const texts = new Map(
    plan.records.flatMap((lists) => {
      const record = merged.get(lists.number);
      return record === undefined
        ? []
        : [[lists.number, renderRecord({ ...record, ...lists })] as const];
    }),
  );
  const changed = (issue: Issue): boolean => {
    const text = texts.get(issue.number);
    return (
      text !== undefined &&
      text.trimEnd() !== (issue.comment?.body ?? "").replaceAll("\r", "").trimEnd()
    );
  };
  const written: number[] = [];
  for (const edge of plan.removed) {
    runOk(["gh", "issue", "edit", String(edge.blocked), "--remove-blocked-by", String(edge.by)]);
  }
  for (const edge of plan.added) {
    runOk(["gh", "issue", "edit", String(edge.blocked), "--add-blocked-by", String(edge.by)]);
  }
  for (const issue of github.issues.toSorted((a, b) => a.number - b.number)) {
    const text = texts.get(issue.number);
    if (text !== undefined && changed(issue)) {
      writeRecord(full, issue, text);
      written.push(issue.number);
    }
  }
  return {
    status: "ok",
    needs: plan.needs,
    added: plan.added,
    removed: plan.removed,
    keptOff: plan.keptOff,
    held: plan.held,
    waitsOnYou: plan.waitsOnYou,
    conflicts: conflictsOf(graphIssues, settings.settledFiles),
    stale: github.issues.filter(
      (issue) => issue.inSet && merged.get(issue.number)?.fingerprint !== issue.fingerprint,
    ),
    records: written,
  };
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  switch (command) {
    case undefined:
      throw new UsageError("");
    case "read":
      return read(rest);
    case "apply":
      return apply(rest);
    default:
      throw new UsageError(`unknown subcommand: ${command}`);
  }
};

entry(import.meta.url, "deps", USAGE, main);
