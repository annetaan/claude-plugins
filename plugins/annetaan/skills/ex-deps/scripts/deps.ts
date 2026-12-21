import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { askClaude } from "../../../scripts/ask-claude.ts";
import { run } from "../../../scripts/command.ts";
import {
  bodyEdited,
  bodyOf,
  commentDeleted,
  commentEdited,
  commentPosted,
  commentsOf,
  keptDashboard,
  labelEnsured,
  lowestOpenDashboard,
  type Dashboard,
  type DashboardSpec,
} from "../../../scripts/dashboards.ts";
import { LABELS } from "../../../scripts/issue.ts";
import {
  DEPS_DASHBOARD_LABEL,
  DRIVE_DASHBOARD_LABEL,
  QUEUE_DASHBOARD_LABEL,
  type Issue,
  originDefault,
  readGithub,
  repo,
  runOk,
  settingsAt,
} from "../../../scripts/open-issues.ts";
import { ownVersion } from "../../../scripts/plugin-copy.ts";
import { DEPS_MARKER } from "../../../scripts/pure/comment-markers.ts";
import {
  attempted,
  DEPS_LOCK_TTL_MS,
  DEPS_TRIES,
  type DepsLock,
  depsLockOf,
  renderDepsDashboard,
  renderDepsLock,
  triesAt,
  triesOf,
  withStale,
} from "../../../scripts/pure/deps-dashboard.ts";
import {
  conflictsOf,
  derive,
  type Edge,
  type GraphIssue,
  mergeJudgement,
  type OkPlan,
  type Plan,
} from "../../../scripts/pure/deps-graph.ts";
import { type DepsRecord, renderRecord } from "../../../scripts/pure/deps-record.ts";
import { parseOrderSettings } from "../../../scripts/pure/order-settings.ts";
import { SETTINGS_PATH } from "../../../scripts/pure/settings-file.ts";
import type { PluginVersion } from "../../../scripts/pure/version.ts";
import { Failure, UsageError, entry, statusLine, stop } from "../../../scripts/status.ts";
import {
  type Answer,
  type Checked,
  checkedAnswer,
  failedAnswer,
  goodEntries,
  JUDGE_FLAGS,
  JUDGE_MS,
  JUDGE_SCHEMA,
  judgePrompt,
  type Question,
  replaced,
  sectionPathsOf,
  SEND_BACK_MS,
  sendBackPrompt,
  sentBackOf,
} from "./pure/judge.ts";
import {
  cycleMessage,
  lockedMessage,
  lostMessage,
  reportOf,
  settingsMessage,
  type UrlOf,
} from "./pure/report.ts";

const DEPS_DASHBOARD: DashboardSpec = {
  label: DEPS_DASHBOARD_LABEL,
  title: "ex-deps dashboard",
  color: "C5DEF5",
  description:
    "How the open issues depend on each other, and the lock that lets one ex-deps run work at a time.",
  marker: DEPS_MARKER,
  body: renderDepsDashboard(null),
};

const USAGE = `usage: deps.sh run    judge the open issues whose text changed, and write the blocked-by edges, the records and the dashboard

Run it from inside a clone. It prints one JSON object and exits 0 on ok and on stop. Exit 1 is a usage error or an
unexpected failure, with "deps: <message>" on stderr.

ok      {"status":"ok","report"}: the finished text, with the issues not judged and why, the edges added and removed,
        the issues that wait on the user, and the dashboard's URL
Stops: {"status":"stop","reason","message"}, each with no edge and no record written, with reason
  settings  exclude-labels or merge-resolver-files in ${SETTINGS_PATH} cannot be read
  locked    another run holds the lock, or the lock could not be taken
  lost      the run's lock lapsed, or another run holds it now
  cycle     the needs close a cycle with the edges on GitHub

The set: the open issues, except those labelled decision, ask, ${DEPS_DASHBOARD_LABEL}, ${DRIVE_DASHBOARD_LABEL}
or ${QUEUE_DASHBOARD_LABEL}, and those with a label exclude-labels names in ${SETTINGS_PATH} on origin's
default branch. A hold is an open issue labelled ask or decision, or with an excluded label, and never a dashboard
issue: an issue it blocks, directly or through open blockers, waits on the user. The label ask is created when the
repository lacks it.

The judge: a Claude session of its own (opus, effort medium) that reads the issues and the code at origin's default
branch with read-only git commands. It starts when an issue is stale: no record, or a record of another text. It
answers with the files each stale issue changes and the issues it needs first. The script checks each entry: its
numbers are in the set, and each section it names is in the file at that commit. What is wrong, or a cycle, goes back
to the judge once. The entries with no problem are written. An issue that still has one, or whose judge failed, stays
stale. The judge has ${JUDGE_MS / 60_000} minutes for both calls together.

The edges: one for each need, and none for a conflict. An edge an earlier run drew that no need wants comes off, and one
a person or another skill drew stays.

Likely conflicts: the pairs of the set whose changes to a file are likely to conflict: both change the same section of
it, or one changes it widely. A directory covers every path under it. Two changes that only add to a file, an addition
beside a section, and two different sections do not conflict. A file a record names with no scope changes in a part
the issue's text does not say, and conflicts only with a wide change. A file a merge-resolver-files pattern in
${SETTINGS_PATH} on origin's default branch matches conflicts for no pair. A pattern matches a whole path, * any run of
characters except /, such as merge-resolver-files: [package-lock.json, packages/*/version.json]. The records keep every
file. An issue whose design comment was posted for its present title and body is compared by the files of the design, and
any other by its record. A run never writes the design comment. The dashboard lists the pairs as of the run, and
ex-drive compares the same files when it picks.

The dashboard: one open issue labelled ${DEPS_DASHBOARD_LABEL}, titled "${DEPS_DASHBOARD.title}". A run keeps the lowest open one,
reopens the lowest closed one when none is open, creates one when none exists, and closes every other open one with
"${DEPS_MARKER} Closed as a duplicate of #<n>.". Its body has the line
"Last run: <login>, <ISO 8601 UTC>, at <commit>, plugin <version>", the needs, the issues that wait on the user and the
likely conflicts as the last run that ended ok left them, and ends with
## Stale: the issues whose present text is not judged, each with its fingerprint, how many runs took it up and the
problem of the last try. A body over 60,000 characters is cut first in the list of the conflicts, then in the
problems: every stale issue keeps its line, the first ones keep their problem, and a last line counts the problems
left out. A run counts one attempt for each stale issue before the judge starts, from 1 for a text not tried yet.
Every run takes up every stale issue. A drive starts ex-deps only for a text tried fewer than ${DEPS_TRIES} times, and at
most ${DEPS_TRIES} times for a text that it reads as not judged and a run does not, as two plugin versions can. Only a run that
holds the lock writes the body.
The lock: a comment "${DEPS_MARKER} Lock: <login> (updated <ISO 8601 UTC>, plugin <version>)" on the dashboard, which the
run that posted it deletes on every end. It lapses ${DEPS_LOCK_TTL_MS / 60_000} minutes after its last refresh. The live lock comment with the lowest id holds
the lock, whoever wrote it: one run holds it at a time, also among the runs of one login. After each judge call, and
before anything else is written, the run checks that its comment is still there, live and the holder, refreshes it,
and reads GitHub again. An issue edited meanwhile is not written and stays stale. A lapsed comment is never refreshed.
The plugin version, in the lock and in Last run:, is the one of the plugin this script is part of, such as 0.162.0, or
"0.162.0 (working tree)" when it does not run from an installed copy.
`;

const plugin = resolve(import.meta.dirname, "../../..");

const topLevel = (): string => {
  const top = run(["git", "rev-parse", "--show-toplevel"]);
  if (top.code !== 0) {
    throw new Failure("run deps.sh inside a clone");
  }
  return top.stdout.trim();
};

type Lock = { readonly dashboard: Dashboard; readonly comment: number };

type Runner = { readonly login: string; readonly version: PluginVersion };

const lockUrl = (dashboard: Dashboard, lock: DepsLock): string =>
  `${dashboard.url}#issuecomment-${lock.commentId}`;

const locked = (dashboard: Dashboard, holder: DepsLock | null): never =>
  stop(
    "locked",
    lockedMessage(
      holder === null
        ? null
        : {
            login: holder.login,
            lapses: new Date(holder.updatedAtMs + DEPS_LOCK_TTL_MS).toISOString(),
            url: lockUrl(dashboard, holder),
          },
    ),
  );

const released = <T>(full: string, comment: number, work: () => T): T => {
  try {
    return work();
  } catch (error) {
    commentDeleted(full, comment);
    throw error;
  }
};

const lockTaken = (full: string, { login, version }: Runner, nowMs: number): Lock => {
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
      renderDepsLock(login, new Date(nowMs).toISOString(), version),
    );
    const checked = released(full, comment, (): Lock | null => {
      const lowest = lowestOpenDashboard(full, DEPS_DASHBOARD_LABEL);
      if (lowest !== null && lowest < dashboard.number) {
        commentDeleted(full, comment);
        return null;
      }
      const after = depsLockOf(commentsOf(full, dashboard.number), nowMs);
      if (after.holder?.commentId === comment) {
        return { dashboard, comment };
      }
      return locked(dashboard, after.holder);
    });
    if (checked !== null) {
      return checked;
    }
  }
};

const lockKept = (
  full: string,
  { dashboard, comment }: Lock,
  { login, version }: Runner,
): string => {
  const nowMs = Date.now();
  const { holder } = depsLockOf(commentsOf(full, dashboard.number), nowMs);
  if (holder?.commentId !== comment) {
    return stop("lost", lostMessage(holder?.login ?? null));
  }
  const at = new Date(nowMs).toISOString();
  commentEdited(full, comment, renderDepsLock(login, at, version));
  return at;
};

type Read = {
  readonly set: readonly Issue[];
  readonly stale: readonly Issue[];
};

const issuesRead = (full: string, excludeLabels: readonly string[], dashboard: number): Read => {
  const github = readGithub(full, excludeLabels);
  if (!github.askExists) {
    labelEnsured("ask", ...LABELS.ask);
  }
  const set = github.issues.filter((issue) => issue.inSet);
  const stale = set.filter((issue) => issue.record?.fingerprint !== issue.fingerprint);
  if (stale.length > 0) {
    const body = bodyOf(dashboard);
    bodyEdited(full, dashboard, withStale(body, attempted(stale, triesOf(body))));
  }
  return { set, stale };
};

const textsAt = (top: string, sha: string, paths: readonly string[]): ReadonlyMap<string, string> =>
  new Map(
    paths.flatMap((path) => {
      const shown = run(["git", "-C", top, "cat-file", "blob", `${sha}:${path}`]);
      return shown.code === 0 ? [[path, shown.stdout] as const] : [];
    }),
  );

type Judged = { readonly verdicts: readonly Checked[]; readonly failed: boolean };

const judged = (
  top: string,
  urlOf: UrlOf,
  { sha, issues, asked }: Question,
  prompt: string,
  timeoutMs: number,
): Judged => {
  const said = askClaude({
    flags: JUDGE_FLAGS,
    schema: JUDGE_SCHEMA,
    prompt,
    cwd: top,
    timeoutMs,
  });
  if ("failure" in said) {
    return { verdicts: failedAnswer(asked, said.failure), failed: true };
  }
  const answer = said.answer as Answer;
  const known = {
    set: issues.map((issue) => issue.number),
    texts: textsAt(top, sha, sectionPathsOf(answer)),
    urlOf,
  };
  return { verdicts: checkedAnswer(answer, asked, known), failed: false };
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

type Planned = {
  readonly issues: readonly Issue[];
  readonly graph: readonly GraphIssue[];
  readonly merged: ReadonlyMap<number, DepsRecord>;
  readonly judged: readonly number[];
  readonly plan: Plan;
};

const planned = (
  issues: readonly Issue[],
  readBefore: readonly Issue[],
  verdicts: readonly Checked[],
): Planned => {
  const now = new Map(issues.map((issue) => [issue.number, issue]));
  const before = new Map(readBefore.map((issue) => [issue.number, issue.fingerprint]));
  const fresh = goodEntries(verdicts).flatMap((judgedEntry) => {
    const issue = now.get(judgedEntry.number);
    return issue !== undefined &&
      issue.inSet &&
      issue.fingerprint === before.get(judgedEntry.number)
      ? [{ ...judgedEntry, fingerprint: issue.fingerprint }]
      : [];
  });
  const records = new Map(
    issues.flatMap((issue) =>
      issue.record === null ? [] : [[issue.number, issue.record] as const],
    ),
  );
  const merged = mergeJudgement(records, { issues: fresh });
  const graph: readonly GraphIssue[] = issues.map((issue) => ({
    number: issue.number,
    inSet: issue.inSet,
    hold: issue.hold,
    record: merged.get(issue.number) ?? null,
    designed: issue.designed,
  }));
  const edges: readonly Edge[] = issues.flatMap((issue) =>
    issue.blockedBy.filter((by) => now.has(by)).map((by) => ({ blocked: issue.number, by })),
  );
  return {
    issues,
    graph,
    merged,
    judged: fresh.map((judgedEntry) => judgedEntry.number),
    plan: derive(graph, edges),
  };
};

const edgesAndRecordsWritten = (
  full: string,
  issues: readonly Issue[],
  merged: ReadonlyMap<number, DepsRecord>,
  plan: OkPlan,
): void => {
  for (const edge of plan.removed) {
    runOk(["gh", "issue", "edit", String(edge.blocked), "--remove-blocked-by", String(edge.by)]);
  }
  for (const edge of plan.added) {
    runOk(["gh", "issue", "edit", String(edge.blocked), "--add-blocked-by", String(edge.by)]);
  }
  const texts = new Map(
    plan.records.flatMap((lists) => {
      const record = merged.get(lists.number);
      return record === undefined
        ? []
        : [[lists.number, renderRecord({ ...record, ...lists })] as const];
    }),
  );
  for (const issue of issues.toSorted((a, b) => a.number - b.number)) {
    const text = texts.get(issue.number);
    if (
      text !== undefined &&
      text.trimEnd() !== (issue.comment?.body ?? "").replaceAll("\r", "").trimEnd()
    ) {
      writeRecord(full, issue, text);
    }
  }
};

type PlannedAt = Planned & { readonly at: string };

const decided = (
  top: string,
  urlOf: UrlOf,
  question: Question,
  planNow: (verdicts: readonly Checked[]) => PlannedAt,
): { readonly verdicts: readonly Checked[]; readonly now: PlannedAt } => {
  if (question.asked.length === 0) {
    return { verdicts: [], now: planNow([]) };
  }
  const judgeMs = Number(process.env["EX_DEPS_JUDGE_MS"] ?? JUDGE_MS);
  const startedMs = Date.now();
  const first = judged(top, urlOf, question, judgePrompt(question), judgeMs);
  const leftMs = judgeMs - (Date.now() - startedMs);
  const now = planNow(first.verdicts);
  const ring = now.plan.status === "cycle" ? now.plan.cycle : [];
  const asked = sentBackOf(
    first.verdicts,
    ring.filter((number) => now.judged.includes(number)),
  );
  if (first.failed || asked.length === 0 || leftMs < SEND_BACK_MS) {
    return { verdicts: first.verdicts, now };
  }
  const again: Question = { ...question, asked };
  const second = judged(top, urlOf, again, sendBackPrompt(again, first.verdicts, ring), leftMs);
  const verdicts = replaced(first.verdicts, second.verdicts);
  return { verdicts, now: planNow(verdicts) };
};

type Left = {
  readonly number: number;
  readonly fingerprint: string;
  readonly problems: readonly string[];
};

const leftOf = (
  issues: readonly Issue[],
  merged: ReadonlyMap<number, DepsRecord>,
  readBefore: readonly Issue[],
  verdicts: readonly Checked[],
): readonly Left[] =>
  issues
    .filter((issue) => issue.inSet && merged.get(issue.number)?.fingerprint !== issue.fingerprint)
    .map(({ number, fingerprint }) => ({
      number,
      fingerprint,
      problems: readBefore.some(
        (issue) => issue.number === number && issue.fingerprint === fingerprint,
      )
        ? (verdicts.find((checked) => checked.number === number)?.problems ?? [])
        : [],
    }));

const worked = (
  top: string,
  full: string,
  runner: Runner,
  sha: string,
  settings: { readonly excludeLabels: readonly string[]; readonly settledFiles: readonly string[] },
  lock: Lock,
): string => {
  const { number: dashboard, url } = lock.dashboard;
  const urlOf: UrlOf = (issue) => url.replace(/[0-9]+$/u, String(issue));
  const { set, stale } = issuesRead(full, settings.excludeLabels, dashboard);
  const question: Question = {
    role: readFileSync(join(import.meta.dirname, "../roles/judge.md"), "utf8"),
    sha,
    issues: set,
    asked: stale.map((issue) => issue.number),
  };
  const { verdicts, now } = decided(top, urlOf, question, (checked) => {
    const at = lockKept(full, lock, runner);
    return { at, ...planned(readGithub(full, settings.excludeLabels).issues, set, checked) };
  });
  const { at, issues, graph, merged, plan } = now;
  if (plan.status === "cycle") {
    return stop("cycle", cycleMessage(plan.cycle, urlOf));
  }
  edgesAndRecordsWritten(full, issues, merged, plan);
  const left = leftOf(issues, merged, set, verdicts);
  const tries = triesOf(bodyOf(dashboard));
  const { needs, added, removed, waitsOnYou } = plan;
  bodyEdited(
    full,
    dashboard,
    renderDepsDashboard({
      ...runner,
      at,
      sha,
      needs,
      waitsOnYou,
      conflicts: conflictsOf(graph, settings.settledFiles),
      stale: left.map(({ number, fingerprint, problems }) => ({
        number,
        fingerprint,
        tries: triesAt(tries, { number, fingerprint }),
        problem: problems[0] ?? null,
      })),
    }),
  );
  return reportOf(
    {
      unjudged: left.filter(({ problems }) => problems.length > 0),
      added,
      removed,
      waitsOnYou,
      changed: left.flatMap(({ number, problems }) => (problems.length === 0 ? [number] : [])),
      dashboard: url,
    },
    urlOf,
  );
};

const depsRun = (): string => {
  const top = topLevel();
  const { sha } = originDefault(top);
  const settings = parseOrderSettings(settingsAt(top, sha));
  if ("problems" in settings) {
    return stop("settings", settingsMessage(settings.problems));
  }
  const full = repo();
  const runner: Runner = {
    login: runOk(["gh", "api", "user", "--jq", ".login"]).trim(),
    version: ownVersion(plugin),
  };
  const lock = lockTaken(full, runner, Date.now());
  const report = released(full, lock.comment, () => worked(top, full, runner, sha, settings, lock));
  commentDeleted(full, lock.comment);
  return statusLine({ status: "ok", report });
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  if (command !== "run" || rest.length > 0) {
    throw new UsageError(command === undefined ? "" : `unknown arguments: ${argv.join(" ")}`);
  }
  return depsRun();
};

entry(import.meta.url, "deps", USAGE, main);
