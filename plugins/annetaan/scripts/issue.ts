import { readFileSync, statSync, writeFileSync } from "node:fs";
import { run } from "./command.ts";
import { driveIssue } from "./drive-run.ts";
import {
  Failure,
  Stopped,
  UsageError,
  entry,
  statusLine,
  stop,
  type StatusObject,
} from "./status.ts";
import { splitLines } from "./pure/text.ts";
import { DECISION_WAITS, DESIGN_COMMENT, HANDOVER, markerProblem } from "./pure/comment-markers.ts";
import {
  endDecisionWait,
  parseDecisionWaitsComment,
  renderDecisionWaitsComment,
  startDecisionWait,
  tickTimeFromEdits,
  waitSeconds,
  type ClosedDecisionWait,
  type ContentEdit,
  type DecisionWaitEntry,
} from "./pure/decision-waits.ts";
import {
  appendModelDecisions,
  decisionCounts,
  lint,
  parentLint,
  parseBody,
  unkept,
  type LintReason,
} from "./pure/issue-body.ts";
import { isoSeconds } from "./pure/phases.ts";
import {
  ANSWER_SHAPE,
  DESIGN_REVIEW_HEADING,
  designComment,
  readDesignReview,
} from "./pure/design-review.ts";
import { readCheck, readOrder, readParent, readProject } from "./project.ts";

const USAGE = `usage: issue.sh label <n> [--add <name>,...] [--remove <name>,...]
                                   add and remove labels on #<n> in one call, at least one of the two; make sure each added label exists
       issue.sh take <n>|<url>     assign #<n> to you, read it again, then label it doing, writing nothing when you hold it already; in the terminal of a run ex-drive started on #<n>, write nothing and only check that its drive still holds the issue; stop on another repository, a pull request, a closed issue, a pj issue, an issue assigned to someone else or an unassigned issue labelled ask
       issue.sh open --title <t> --body <file>
                                   file an issue labelled doing and assigned to @me in one write, making sure doing exists
       issue.sh parent --title <t> --from <branch> [--blocked-by <Q>,<R>] [--roadmap <path> <heading>] --body <file>
                                   lint the parent body with its From: and Roadmap: lines and file it labelled project in one write
       issue.sh sub <P> --title <t> [--blocked-by <n>,<m>] [--blocking <k>] [--label <name>] --body <file>
                                   file a sub-issue of #<P> whose lint fails on nothing but decisions-open and stub; with edges, read #<P> first and check them for a cycle after
       issue.sh relate <n> add|remove <m>
                                   add or remove "#<n> blocked by #<m>"; on add, read the project first, and take the edge back off when it made a cycle
       issue.sh order <P> --since <updatedAt>
                                   write the parent body from project.sh <P> --order-body
       issue.sh titles <P>         bring each open sub-issue's title to wantedTitle, and print the numbers retitled as changed
       issue.sh edit <n> --since <updatedAt> --body <file> [--title <t>]
                                   edit a body; a parent body has to pass the parent lint, except for an open decision while it has no sub-issue
       issue.sh decisions <P> --since <updatedAt> --body <file>
                                   append the decisions in <file>, each ticked on its (recommended) option with (by model), to the parent's
                                   ## Decisions, renumbered after its highest D<n>, and print the new numbers
       issue.sh redraw <P> <k> --since <updatedAt> --body <file> [--edges <file>] [--ask]
                                   lint a redrawn body, keep its goal and every decision, write the body, the edges and the order, then run its --check
       issue.sh comment <n> --body <file>
                                   post a marked comment
       issue.sh handover <P> [--since <updated_at>] --body <file>
                                   rewrite the parent's handover comment; without --since, post it only when there is none
       issue.sh design <n> --design <file>
                                   post the design comment of #<n>: **[workflow]** Design, an empty line and <file> as it is, then an empty
                                   line, ## Design review, an empty line and None. when <file> holds no such section; or rewrite the one
                                   already there in place; action is created or updated. Its last ## Design review section holds None.
                                   alone or lines - DR<k> taken|rejected (<path>, <path>): <title> — <reason>; otherwise stop malformed
                                   with "lines", the lines that are neither, and write nothing
       issue.sh close <n> --reason completed|not-planned --comment <file>
                                   post the marked comment and close #<n> in one write; on a closed issue, write nothing
       issue.sh decision-wait <P> start <issue>
                                   open a wait for #<issue> in the parent's decision waits comment; an open wait for it stays as it is
       issue.sh decision-wait <P> end
                                   close each open wait whose issue has no open decision left, at the edit that ticked its last box
A body or a comment is read from a file written with Write. Reads stay with gh and project.sh.
--since goes on edit, order, decisions, redraw and handover, the writes that replace text: the updatedAt of the issue,
or the updated_at of the handover comment, from the read the text was drawn against. Labels, titles, relationships
and new comments take none.

Every subcommand prints one JSON object and exits 0, on a write and on a stop. Exit 1 means a usage error or an
unexpected failure, with "issue: <message>" on stderr.
A write prints {"status":"ok"}, and adds:
  take, open, parent, sub  "number","url"
  titles                   "changed", the numbers retitled
  decisions                "numbers", the D<n> given to the decisions, in order
  redraw                   "reordered", true when #<k> has an open blocker after the edges
  design                   "action", created or updated
  decision-wait start      "started","issue"
  decision-wait end        "closed":[{"parent","issue","start","end","seconds"}...], one per wait it closed
A stop prints {"status":"stop","reason","message"} and changes nothing on GitHub, except cycle, which takes its own
edges back off (after redraw the body is already written), check, and assigned after the first write of take, where
only the assignment stays. Each reason, with what it adds:
  moved         "updatedAt" or "updated_at", and "github" when the call names a file: <file>.github, GitHub's text.
                The --since value is out of date. A first handover stops moved when a handover comment exists, and
                one with --since when the comment is gone
  closed        the issue written to is closed: #<n> for label, relate, edit, comment, design and take; #<P> for sub,
                order, decisions, handover and decision-wait; #<k> or #<P> for redraw. close and titles never stop on it
  no-marker     the comment file does not start with a marker
  malformed     "lines": design found these lines in the ## Design review section that are neither an answer line nor
                None. alone
  lint          "reasons":[{"code","fix"}...] from project.sh: parent, sub, redraw, decisions, or edit on a parent
                refused the body
  cycle         "number","url" after sub; "cycle" after redraw, the message of project.sh --order. An edge made a
                cycle and was taken back off: after sub the issue stays filed without its edges; after redraw every
                edge of the call comes off in reverse order
  kept          "changed": goal, D<n>, append. redraw found ## Goal or an existing decision changed, or under --ask
                not exactly one open decision appended after the highest D<n>
  check         "check", the whole --check object of #<k>. redraw wrote the body, the edges and the order, and the
                --check fails: its lint beyond what redraw allows, a premise, or breakage.unclosed
  other-repo    take was given the URL of an issue of another repository than gh repo view reads here
  not-an-issue  take was given the number of a pull request
  project       take was given an issue labelled project that has a sub-issue, or a sub-issue whose parent is
                labelled project: pj-auto drives that project. A project with no sub-issue is taken as any issue
  assigned      "login","assignees","self": take found someone else assigned to #<n>, before its write or, with self
                true, after it; the user's own assignment stays, and take adds no doing
  not-driven    take ran in the terminal of a run ex-drive started on #<n>, and #<n> is assigned to nobody, is not
                labelled driving, or is labelled doing because a person took it; nothing was written
  ask           take found #<n> labelled ask and assigned to nobody, before its write, or labelled ask after it, and
                then took the user's own assignment back off
Checks, all before the first write: usage, no-marker, malformed, lint, closed, then for sub with edges and relate add
the read of the project (exit 1, nothing written, when it fails), then moved. order checks cycle between closed and
moved; sub and relate check cycle after the write they take back. redraw checks lint, closed, moved and kept before
its first write, so a human's edit reads as moved, then cycle after its edges and check last. edit on a parent whose
only lint failure is decisions-open reads the parent within lint. decisions reads the parent once, then checks lint,
closed, the project label (exit 1 when missing) and moved. take checks usage, other-repo, not-an-issue, closed,
project on #<n>, ask, project on its parent, assigned and, in the terminal of a run ex-drive started, not-driven before
its first write, the assignment, and assigned and ask again between that and its second, doing.
`;

export const LABELS = {
  ready: [
    "0E8A16",
    "Every decision is settled and the body is complete for its day. pj-auto can work on it.",
  ],
  blocker: ["B60205", "pj-auto stopped on this. Settle it before anything else."],
  project: ["5319E7", "The parent issue of a pj project. Its sub-issues are the project's tasks."],
  doing: [
    "1D76DB",
    "Work has started: a pj parent split into sub-issues, or an issue or a project a person's run took.",
  ],
  driving: [
    "006B75",
    "An ex-drive machine runs this issue. Its drive adds and removes this label.",
  ],
} as const satisfies Readonly<Record<string, readonly [string, string]>>;

export type LabelName = keyof typeof LABELS;

const isLabel = (name: string): name is LabelName => Object.hasOwn(LABELS, name);

type View = {
  readonly state: string;
  readonly updatedAt: string;
  readonly labels: readonly string[];
  readonly parent: { readonly number: number } | null;
  readonly body: string;
};

type RawView = Omit<View, "labels"> & { readonly labels: readonly { readonly name: string }[] };

const textOf = (path: string): string => readFileSync(path, "utf8");

const gh = (args: readonly string[], input?: string): string => {
  const result = run(["gh", ...args], input === undefined ? {} : { input });
  if (result.code !== 0) {
    throw new Failure(`gh ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
};

const view = (n: number): View => {
  const raw = JSON.parse(
    gh(["issue", "view", String(n), "--json", "state,updatedAt,labels,parent,body"]),
  ) as RawView;
  return { ...raw, labels: raw.labels.map((label) => label.name) };
};

const refuseClosed = (v: { readonly state: string }, n: number): void => {
  if (v.state === "CLOSED") {
    stop("closed", `#${n} is closed`);
  }
};

const ensureLabel = (name: LabelName): void => {
  const [color, description] = LABELS[name];
  const result = run([
    "gh",
    "label",
    "create",
    name,
    "--color",
    color,
    "--description",
    description,
  ]);
  if (result.code !== 0 && !result.stderr.includes("already exists")) {
    throw new Failure(`cannot create the label ${name}: ${result.stderr.trim()}`);
  }
};

type Cycle =
  | { readonly kind: "ok"; readonly body: string }
  | { readonly kind: "cycle" | "failed"; readonly message: string };

const cycleCheck = (p: number): Cycle => {
  try {
    const result = readOrder(p, process.cwd());
    return result.kind === "cycle"
      ? { kind: "cycle", message: `project: ${result.message}` }
      : { kind: "ok", body: result.body };
  } catch (error) {
    if (error instanceof Failure) {
      return { kind: "failed", message: `project: ${error.message}` };
    }
    throw error;
  }
};

const projectRead = <T>(p: number, read: () => T): T => {
  try {
    return read();
  } catch (error) {
    if (error instanceof Failure) {
      throw new Failure(`project.sh ${p} failed: project: ${error.message}`);
    }
    throw error;
  }
};

const moved = (
  message: string,
  key: string,
  value: string | null,
  file: string | null,
  text: string | null,
): never => {
  if (file !== null && text !== null) {
    const github = `${file}.github`;
    writeFileSync(github, text);
    return stop("moved", message, { [key]: value, github });
  }
  return stop("moved", message, { [key]: value });
};

export const filed = (out: string): { readonly number: number; readonly url: string } => {
  const url = splitLines(out.trim()).at(-1) ?? "";
  return { number: Number.parseInt(url.replace(/\/+$/, "").split("/").at(-1) ?? "", 10), url };
};

const joined = (ns: readonly number[]): string => ns.join(",");

const settled = (write: () => StatusObject): StatusObject => {
  try {
    return write();
  } catch (error) {
    if (error instanceof Stopped) {
      return error.fields;
    }
    throw error;
  }
};

const labelWrite = (
  n: number,
  add: readonly LabelName[],
  remove: readonly LabelName[],
): StatusObject => {
  refuseClosed(view(n), n);
  const edit: string[] = [];
  if (add.length > 0) {
    for (const name of add) {
      ensureLabel(name);
    }
    edit.push("--add-label", add.join(","));
  }
  if (remove.length > 0) {
    edit.push("--remove-label", remove.join(","));
  }
  gh(["issue", "edit", String(n), ...edit]);
  return { status: "ok" };
};

export const editLabels = (
  n: number,
  add: readonly LabelName[],
  remove: readonly LabelName[],
): StatusObject => settled(() => labelWrite(n, add, remove));

type TakeView = {
  readonly url: string;
  readonly state: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly subIssues: number;
};

const askMessage = (n: number): string =>
  `#${n} is labelled ask: it waits on an answer. Remove the label once it is answered`;

const takeRefusal = (n: number, issue: Readonly<TakeView>): readonly [string, string] | null => {
  if (!/\/issues\/[0-9]+\/?$/.test(issue.url)) {
    return ["not-an-issue", `#${n} is a pull request`];
  }
  if (issue.state === "CLOSED") {
    return ["closed", `#${n} is closed`];
  }
  if (issue.labels.includes("project") && issue.subIssues > 0) {
    return ["project", `#${n} is labelled project and has sub-issues: pj-auto drives that project`];
  }
  if (issue.labels.includes("ask") && issue.assignees.length === 0) {
    return ["ask", askMessage(n)];
  }
  return null;
};

type IssueRef = { readonly n: number; readonly repo: string | null };

type Named = readonly { readonly name: string }[];

const names = (labels: Named): readonly string[] => labels.map((label) => label.name);

type Logins = readonly { readonly login: string }[];

const logins = (assignees: Logins): readonly string[] => assignees.map((a) => a.login);

const refuseAssigned = (
  n: number,
  login: string,
  assignees: readonly string[],
  afterWrite: boolean,
): void => {
  const others = assignees.filter((a) => a.toLowerCase() !== login.toLowerCase());
  if (others.length > 0) {
    stop("assigned", `#${n} is assigned to ${others.join(", ")}`, {
      login,
      assignees: others,
      self: afterWrite || others.length < assignees.length,
    });
  }
};

const labelsOnceAssigned = (n: number, login: string): readonly string[] => {
  gh(["issue", "edit", String(n), "--add-assignee", login]);
  const after = JSON.parse(gh(["issue", "view", String(n), "--json", "assignees,labels"])) as {
    readonly assignees: Logins;
    readonly labels: Named;
  };
  refuseAssigned(n, login, logins(after.assignees), true);
  const labels = names(after.labels);
  if (labels.includes("ask")) {
    gh(["issue", "edit", String(n), "--remove-assignee", login]);
    stop("ask", askMessage(n));
  }
  return labels;
};

const startedByDrive = (n: number): boolean => driveIssue() === n;

const takeWrite = (ref: IssueRef): StatusObject => {
  const { n } = ref;
  if (ref.repo !== null) {
    const here = gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim();
    if (here.toLowerCase() !== ref.repo.toLowerCase()) {
      stop("other-repo", `#${n} is an issue of ${ref.repo}, not of ${here}`);
    }
  }
  const raw = JSON.parse(
    gh([
      "issue",
      "view",
      String(n),
      "--json",
      "number,url,state,labels,parent,assignees,subIssuesSummary",
    ]),
  ) as Omit<TakeView, "labels" | "assignees" | "subIssues"> & {
    readonly labels: Named;
    readonly assignees: Logins;
    readonly parent: { readonly number: number; readonly url: string } | null;
    readonly subIssuesSummary: { readonly total: number };
  };
  const issue: TakeView = {
    ...raw,
    labels: names(raw.labels),
    assignees: logins(raw.assignees),
    subIssues: raw.subIssuesSummary.total,
  };
  const refusal = takeRefusal(n, issue);
  if (refusal !== null) {
    stop(refusal[0], refusal[1]);
  }
  if (raw.parent !== null) {
    const parent = JSON.parse(gh(["issue", "view", raw.parent.url, "--json", "labels"])) as {
      readonly labels: Named;
    };
    if (names(parent.labels).includes("project")) {
      stop("project", `#${n} belongs to a pj project (#${raw.parent.number} is labelled project)`);
    }
  }
  const login = gh(["api", "user", "--jq", ".login"]).trim();
  refuseAssigned(n, login, issue.assignees, false);
  if (startedByDrive(n)) {
    if (
      issue.assignees.length === 0 ||
      !issue.labels.includes("driving") ||
      issue.labels.includes("doing")
    ) {
      stop("not-driven", `#${n} is no longer held by the drive that started this run`);
    }
    return { status: "ok", number: n, url: raw.url };
  }
  const labels = issue.assignees.length > 0 ? issue.labels : labelsOnceAssigned(n, login);
  if (!labels.includes("doing")) {
    ensureLabel("doing");
    gh(["issue", "edit", String(n), "--add-label", "doing"]);
  }
  return { status: "ok", number: n, url: raw.url };
};

const openWrite = (title: string, body: string): StatusObject => {
  ensureLabel("doing");
  const { number, url } = filed(
    gh([
      "issue",
      "create",
      "--title",
      title,
      "--label",
      "doing",
      "--assignee",
      "@me",
      "--body-file",
      body,
    ]),
  );
  return { status: "ok", number, url };
};

type ParentArgs = {
  readonly title: string;
  readonly from: string;
  readonly blockedBy: readonly number[];
  readonly roadmap: readonly [string, string] | null;
  readonly body: string;
};

const parentWrite = (a: ParentArgs): StatusObject => {
  const head = [
    `From: \`${a.from}\``,
    ...(a.roadmap === null ? [] : [`Roadmap: \`${a.roadmap[0]}\` ${a.roadmap[1]}`]),
  ];
  const body = `${head.join("\n")}\n\n${textOf(a.body)}`;
  const result = parentLint(parseBody(body));
  if (!result.ok) {
    stop("lint", "the parent body fails the parent lint", { reasons: result.reasons });
  }
  ensureLabel("project");
  const create = ["issue", "create", "--label", "project", "--title", a.title, "--body-file", "-"];
  if (a.blockedBy.length > 0) {
    create.push("--blocked-by", joined(a.blockedBy));
  }
  const { number, url } = filed(gh(create, body));
  return { status: "ok", number, url };
};

export type SubArgs = {
  readonly title: string;
  readonly body: string;
  readonly blockedBy: readonly number[];
  readonly blocking: number | null;
  readonly label: LabelName | null;
};

const subWrite = (p: number, a: SubArgs): StatusObject => {
  const result = lint(parseBody(textOf(a.body)));
  if (result.reasons.some(({ code }) => code !== "decisions-open" && code !== "stub")) {
    stop("lint", "the body fails the lint", { reasons: result.reasons });
  }
  refuseClosed(view(p), p);
  if (a.blockedBy.length > 0 || a.blocking !== null) {
    projectRead(p, () => readOrder(p, process.cwd()));
  }
  if (a.label !== null) {
    ensureLabel(a.label);
  }
  const create = [
    "issue",
    "create",
    "--parent",
    String(p),
    "--title",
    a.title,
    "--body-file",
    a.body,
  ];
  const undo: string[] = [];
  if (a.blockedBy.length > 0) {
    create.push("--blocked-by", joined(a.blockedBy));
    undo.push("--remove-blocked-by", joined(a.blockedBy));
  }
  if (a.blocking !== null) {
    create.push("--blocking", String(a.blocking));
    undo.push("--remove-blocking", String(a.blocking));
  }
  if (a.label !== null) {
    create.push("--label", a.label);
  }
  const { number, url } = filed(gh(create));
  if (undo.length > 0) {
    const check = cycleCheck(p);
    if (check.kind !== "ok") {
      gh(["issue", "edit", String(number), ...undo]);
      if (check.kind === "cycle") {
        stop(
          "cycle",
          `#${number} made a cycle, so its edges are taken back off: ${check.message}`,
          {
            number,
            url,
          },
        );
      }
      throw new Failure(
        `filed #${number} ${url}, took its edges back off, and project.sh ${p} --order failed: ${check.message}`,
      );
    }
  }
  return { status: "ok", number, url };
};

export const fileSub = (p: number, sub: SubArgs): StatusObject => settled(() => subWrite(p, sub));

const relateWrite = (n: number, action: "add" | "remove", m: number): StatusObject => {
  const v = view(n);
  let x: number;
  if (v.labels.includes("project")) {
    x = n;
  } else if (v.parent !== null) {
    x = v.parent.number;
  } else {
    throw new Failure(`#${n} is neither a parent nor a sub-issue`);
  }
  refuseClosed(v, n);
  if (action === "add") {
    projectRead(x, () => readOrder(x, process.cwd()));
  }
  gh(["issue", "edit", String(n), `--${action}-blocked-by`, String(m)]);
  if (action === "add") {
    const check = cycleCheck(x);
    if (check.kind !== "ok") {
      gh(["issue", "edit", String(n), "--remove-blocked-by", String(m)]);
      if (check.kind === "cycle") {
        stop(
          "cycle",
          `#${n} blocked by #${m} made a cycle, so it is taken back off: ${check.message}`,
        );
      }
      throw new Failure(
        `took #${n} blocked by #${m} back off, because project.sh ${x} --order failed: ${check.message}`,
      );
    }
  }
  return { status: "ok" };
};

const orderWrite = (p: number, since: string): StatusObject => {
  refuseClosed(view(p), p);
  const check = cycleCheck(p);
  if (check.kind !== "ok") {
    if (check.kind === "cycle") {
      stop("cycle", check.message);
    }
    throw new Failure(`project.sh ${p} --order-body failed: ${check.message}`);
  }
  const now = view(p).updatedAt;
  if (now !== since) {
    moved(`#${p} changed on GitHub since ${since}`, "updatedAt", now, null, null);
  }
  gh(["issue", "edit", String(p), "--body-file", "-"], check.body);
  return { status: "ok" };
};

const titlesWrite = (p: number): StatusObject => {
  const issues = projectRead(p, () => readProject(p, process.cwd()).issues);
  const changed: number[] = [];
  for (const issue of issues) {
    if (issue.state === "OPEN" && issue.wantedTitle !== issue.title) {
      gh(["issue", "edit", String(issue.number), "--title", issue.wantedTitle]);
      changed.push(issue.number);
    }
  }
  return { status: "ok", changed };
};

export const syncTitles = (p: number): StatusObject => settled(() => titlesWrite(p));

const editWrite = (n: number, since: string, body: string, title: string | null): StatusObject => {
  const before = view(n);
  if (before.labels.includes("project")) {
    const { reasons } = parentLint(parseBody(textOf(body)));
    const open = reasons.some(({ code }) => code === "decisions-open");
    if (
      reasons.some(({ code }) => code !== "decisions-open") ||
      (open && projectRead(n, () => readParent(n, process.cwd())).subIssues.totalCount > 0)
    ) {
      stop("lint", "the parent body fails the parent lint", { reasons });
    }
  }
  refuseClosed(before, n);
  const now = view(n);
  if (now.updatedAt !== since) {
    moved(`#${n} changed on GitHub since ${since}`, "updatedAt", now.updatedAt, body, now.body);
  }
  gh([
    "issue",
    "edit",
    String(n),
    "--body-file",
    body,
    ...(title === null ? [] : ["--title", title]),
  ]);
  return { status: "ok" };
};

const decisionsWrite = (p: number, since: string, file: string): StatusObject => {
  const v = view(p);
  const appended = appendModelDecisions(v.body, textOf(file));
  if (appended.kind === "lint") {
    return stop("lint", `${file} fails the decisions lint`, { reasons: appended.reasons });
  }
  refuseClosed(v, p);
  if (!v.labels.includes("project")) {
    throw new Failure(`#${p} is not labelled project`);
  }
  if (appended.kind === "error") {
    throw new Failure(`#${p}: ${appended.message}`);
  }
  if (v.updatedAt !== since) {
    moved(`#${p} changed on GitHub since ${since}`, "updatedAt", v.updatedAt, null, null);
  }
  gh(["issue", "edit", String(p), "--body-file", "-"], appended.text);
  return { status: "ok", numbers: appended.numbers };
};

type Edge = { readonly a: number; readonly action: "add" | "remove"; readonly b: number };

type RedrawArgs = {
  readonly since: string;
  readonly body: string;
  readonly edges: readonly Edge[];
  readonly ask: boolean;
};

const opposite = { add: "remove", remove: "add" } as const;

const redrawWrite = (p: number, k: number, a: RedrawArgs): StatusObject => {
  const text = textOf(a.body);
  const allowed = (reasons: readonly LintReason[]): boolean =>
    reasons.every(({ code }) => a.ask && code === "decisions-open");
  const reasons = lint(parseBody(text)).reasons;
  if (!allowed(reasons)) {
    stop("lint", "the body fails the lint", { reasons });
  }
  const v = view(k);
  if (v.parent?.number !== p) {
    throw new Failure(`#${k} is not a sub-issue of #${p}`);
  }
  refuseClosed(v, k);
  refuseClosed(view(p), p);
  if (v.updatedAt !== a.since) {
    moved(`#${k} changed on GitHub since ${a.since}`, "updatedAt", v.updatedAt, a.body, v.body);
  }
  const changed = unkept(v.body, text, a.ask);
  if (changed.length > 0) {
    stop("kept", "the redrawn body changes the goal or a decision", { changed });
  }
  if (a.edges.length > 0) {
    const open = new Set(
      projectRead(p, () => readProject(p, process.cwd()).issues)
        .filter((i) => i.state === "OPEN")
        .map((i) => i.number),
    );
    for (const e of a.edges) {
      for (const x of [e.a, e.b]) {
        if (!open.has(x)) {
          throw new Failure(`#${x} is no open sub-issue of #${p}`);
        }
      }
    }
  }
  gh(["issue", "edit", String(k), "--body-file", a.body]);
  if (a.edges.length > 0) {
    for (const e of a.edges) {
      gh(["issue", "edit", String(e.a), `--${e.action}-blocked-by`, String(e.b)]);
    }
    const check = cycleCheck(p);
    if (check.kind !== "ok") {
      for (const e of a.edges.toReversed()) {
        gh(["issue", "edit", String(e.a), `--${opposite[e.action]}-blocked-by`, String(e.b)]);
      }
      if (check.kind === "cycle") {
        stop(
          "cycle",
          `the edges of #${k} made a cycle, so they are taken back off: ${check.message}`,
          {
            cycle: check.message,
          },
        );
      }
      throw new Failure(
        `wrote #${k}, took its edges back off, and project.sh ${p} --order failed: ${check.message}`,
      );
    }
    gh(["issue", "edit", String(p), "--body-file", "-"], check.body);
  }
  const check = projectRead(p, () => readCheck(p, k, process.cwd()));
  if (
    !allowed(check.lint.reasons) ||
    check.premises.failures.length > 0 ||
    check.breakage.unclosed.length > 0
  ) {
    stop("check", `#${k} is written, and its --check fails`, { check });
  }
  const reordered =
    projectRead(p, () => readProject(p, process.cwd()))
      .issues.find((i) => i.number === k)
      ?.blockedBy.some((b) => b.state === "OPEN") ?? false;
  return { status: "ok", reordered };
};

const requireMarker = (path: string): void => {
  const problem = markerProblem(path, textOf(path));
  if (problem !== null) {
    stop("no-marker", problem);
  }
};

const commentWrite = (n: number, body: string): StatusObject => {
  requireMarker(body);
  refuseClosed(view(n), n);
  gh(["issue", "comment", String(n), "--body-file", body]);
  return { status: "ok" };
};

export const postComment = (n: number, body: string): StatusObject =>
  settled(() => commentWrite(n, body));

type Handover = { readonly id: number; readonly updated_at: string; readonly body: string };

const handoverWrite = (p: number, since: string | null, body: string): StatusObject => {
  if (!textOf(body).startsWith(HANDOVER)) {
    stop("no-marker", `${body} does not start with ${HANDOVER}`);
  }
  refuseClosed(view(p), p);
  const out = gh([
    "api",
    `repos/{owner}/{repo}/issues/${p}/comments`,
    "--paginate",
    "--jq",
    `.[] | select(.body | startswith("${HANDOVER}")) | {id, updated_at, body}`,
  ]);
  const first = splitLines(out).find((line) => line.trim() !== "");
  const found = first === undefined ? null : (JSON.parse(first) as Handover);
  if (since === null) {
    if (found !== null) {
      moved(
        `#${p} already has a handover comment`,
        "updated_at",
        found.updated_at,
        body,
        found.body,
      );
    }
    gh(["issue", "comment", String(p), "--body-file", body]);
  } else {
    if (found === null) {
      return moved(`the handover comment of #${p} is gone`, "updated_at", null, body, null);
    }
    if (found.updated_at !== since) {
      moved(
        `the handover comment of #${p} changed since ${since}`,
        "updated_at",
        found.updated_at,
        body,
        found.body,
      );
    }
    gh([
      "api",
      "-X",
      "PATCH",
      `repos/{owner}/{repo}/issues/comments/${found.id}`,
      "-F",
      `body=@${body}`,
    ]);
  }
  return { status: "ok" };
};

type MarkedComment = { readonly id: number; readonly body: string };

const markedComment = (n: number, marker: string): MarkedComment | null => {
  const out = gh([
    "api",
    `repos/{owner}/{repo}/issues/${n}/comments`,
    "--paginate",
    "--jq",
    `.[] | select(.body | startswith("${marker}")) | {id, body}`,
  ]);
  const first = splitLines(out).find((line) => line.trim() !== "");
  return first === undefined ? null : (JSON.parse(first) as MarkedComment);
};

const designWrite = (n: number, design: string): StatusObject => {
  const text = designComment(textOf(design));
  const review = readDesignReview(text);
  if (review.section && review.malformed.length > 0) {
    stop("malformed", `${design}: each line under ${DESIGN_REVIEW_HEADING} is ${ANSWER_SHAPE}`, {
      lines: review.malformed,
    });
  }
  refuseClosed(view(n), n);
  const found = markedComment(n, DESIGN_COMMENT);
  if (found === null) {
    gh(["issue", "comment", String(n), "--body-file", "-"], text);
    return { status: "ok", action: "created" };
  }
  gh(
    ["api", "-X", "PATCH", `repos/{owner}/{repo}/issues/comments/${found.id}`, "-F", "body=@-"],
    text,
  );
  return { status: "ok", action: "updated" };
};

const writeWaits = (
  p: number,
  found: MarkedComment | null,
  entries: readonly DecisionWaitEntry[],
): void => {
  const body = renderDecisionWaitsComment(entries);
  if (found === null) {
    gh(["issue", "comment", String(p), "--body-file", "-"], body);
  } else {
    gh(
      ["api", "-X", "PATCH", `repos/{owner}/{repo}/issues/comments/${found.id}`, "-F", "body=@-"],
      body,
    );
  }
};

const decisionWaitStart = (p: number, issue: number): StatusObject => {
  refuseClosed(view(p), p);
  const found = markedComment(p, DECISION_WAITS);
  const current = found === null ? [] : parseDecisionWaitsComment(found.body);
  const next = startDecisionWait(current, issue, isoSeconds(new Date()));
  if (next === current) {
    return { status: "ok", started: false, issue };
  }
  writeWaits(p, found, next);
  return { status: "ok", started: true, issue };
};

type EditedIssue = {
  readonly body: string;
  readonly updatedAt: string;
  readonly userContentEdits: { readonly nodes: readonly ContentEdit[] };
};

const EDITS_QUERY =
  "query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){issue(number:$n){body updatedAt userContentEdits(first:100){nodes{editedAt diff}}}}}";

const editedIssue = (repo: string, n: number): EditedIssue => {
  const [owner = "", name = ""] = repo.split("/");
  const out = JSON.parse(
    gh([
      "api",
      "graphql",
      "-F",
      `owner=${owner}`,
      "-F",
      `name=${name}`,
      "-F",
      `n=${n}`,
      "-f",
      `query=${EDITS_QUERY}`,
    ]),
  ) as { readonly data: { readonly repository: { readonly issue: EditedIssue } } };
  return out.data.repository.issue;
};

const decisionWaitEnd = (p: number): StatusObject => {
  refuseClosed(view(p), p);
  const found = markedComment(p, DECISION_WAITS);
  if (found === null) {
    return { status: "ok", closed: [] };
  }
  const current = parseDecisionWaitsComment(found.body);
  if (current.every((entry) => entry.end !== null)) {
    return { status: "ok", closed: [] };
  }
  const repo = gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim();
  const now = isoSeconds(new Date());
  let next = current;
  const closed: ClosedDecisionWait[] = [];
  for (const [k, entry] of current.entries()) {
    if (entry.end !== null) {
      continue;
    }
    const issue = editedIssue(repo, entry.issue);
    if (decisionCounts(parseBody(issue.body).decs).open > 0) {
      continue;
    }
    const fallback =
      Date.parse(issue.updatedAt) >= Date.parse(entry.start)
        ? isoSeconds(new Date(issue.updatedAt))
        : now;
    const tickedAt = tickTimeFromEdits(issue.userContentEdits.nodes, entry.start, fallback);
    next = endDecisionWait(next, entry.issue, tickedAt);
    const end = next[k]?.end ?? tickedAt;
    closed.push({
      parent: p,
      issue: entry.issue,
      start: entry.start,
      end,
      seconds: waitSeconds(entry.start, end),
    });
  }
  if (closed.length > 0) {
    writeWaits(p, found, next);
  }
  return { status: "ok", closed };
};

const closeWrite = (
  n: number,
  reason: "completed" | "not-planned",
  comment: string,
): StatusObject => {
  requireMarker(comment);
  if (view(n).state === "CLOSED") {
    return { status: "ok" };
  }
  gh([
    "issue",
    "close",
    String(n),
    "--reason",
    reason === "not-planned" ? "not planned" : reason,
    "--comment",
    textOf(comment),
  ]);
  return { status: "ok" };
};

export const closeIssue = (
  n: number,
  reason: "completed" | "not-planned",
  comment: string,
): StatusObject => settled(() => closeWrite(n, reason, comment));

type Parsed = {
  readonly positionals: Readonly<Record<string, string>>;
  readonly options: Readonly<Record<string, readonly string[]>>;
};

const parse = (
  args: readonly string[],
  positionals: readonly string[],
  options: Readonly<Record<string, number>>,
): Parsed => {
  const given: string[] = [];
  const found: Record<string, readonly string[]> = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i] ?? "";
    if (arg.startsWith("-") && arg !== "-") {
      const count = options[arg];
      if (count === undefined) {
        throw new UsageError(`unrecognized arguments: ${arg}`);
      }
      const values = args.slice(i + 1, i + 1 + count);
      if (values.length < count || values.some((value) => value.startsWith("--"))) {
        throw new UsageError(
          `argument ${arg}: expected ${count === 1 ? "one argument" : `${count} arguments`}`,
        );
      }
      found[arg] = values;
      i += 1 + count;
    } else {
      given.push(arg);
      i += 1;
    }
  }
  if (given.length > positionals.length) {
    throw new UsageError(`unrecognized arguments: ${given.slice(positionals.length).join(" ")}`);
  }
  if (given.length < positionals.length) {
    throw new UsageError(
      `the following arguments are required: ${positionals.slice(given.length).join(", ")}`,
    );
  }
  return {
    positionals: Object.fromEntries(positionals.map((name, k) => [name, given[k] ?? ""])),
    options: found,
  };
};

const typed = <T>(name: string, value: string, convert: (s: string) => T): T => {
  try {
    return convert(value);
  } catch (error) {
    if (error instanceof TypeError) {
      throw new UsageError(`argument ${name}: ${error.message}`);
    }
    throw error;
  }
};

const positiveNumber = (s: string): number => {
  if (!/^[0-9]+$/.test(s) || Number.parseInt(s, 10) <= 0) {
    throw new TypeError(`not a positive number: ${s}`);
  }
  return Number.parseInt(s, 10);
};

const issueRef = (s: string): IssueRef => {
  if (/^[0-9]+$/.test(s)) {
    return { n: positiveNumber(s), repo: null };
  }
  const url = /^https?:\/\/[^/]+\/([^/]+)\/([^/]+)\/issues\/([0-9]+)\/?$/.exec(s);
  if (url === null) {
    throw new TypeError(`not an issue number or URL: ${s}`);
  }
  return { n: positiveNumber(url[3] ?? ""), repo: `${url[1] ?? ""}/${url[2] ?? ""}` };
};

const numberList = (s: string): readonly number[] => s.split(",").map(positiveNumber);

const edgeList = (path: string): readonly Edge[] =>
  splitLines(textOf(existingFile(path)))
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const [a, action, b, ...rest] = line.trim().split(/\s+/u);
      if (
        a === undefined ||
        b === undefined ||
        rest.length > 0 ||
        (action !== "add" && action !== "remove")
      ) {
        throw new TypeError(`not an edge line: ${line}`);
      }
      return { a: positiveNumber(a), action, b: positiveNumber(b) };
    });

const labelName = (s: string): LabelName => {
  if (!isLabel(s)) {
    throw new TypeError(`not a pj label: ${s}`);
  }
  return s;
};

const labelList = (s: string): readonly LabelName[] => s.split(",").map(labelName);

const existingFile = (s: string): string => {
  let file = false;
  try {
    file = statSync(s).isFile();
  } catch {
    file = false;
  }
  if (!file) {
    throw new TypeError(`no such file: ${s}`);
  }
  return s;
};

const choice =
  <T extends string>(choices: readonly T[]) =>
  (s: string): T => {
    const found = choices.find((c) => c === s);
    if (found === undefined) {
      throw new TypeError(
        `invalid choice: '${s}' (choose from ${choices.map((c) => `'${c}'`).join(", ")})`,
      );
    }
    return found;
  };

class Args {
  readonly parsed: Parsed;

  constructor(parsed: Parsed) {
    this.parsed = parsed;
  }

  at<T>(name: string, convert: (s: string) => T): T {
    return typed(name, this.parsed.positionals[name] ?? "", convert);
  }

  optional<T>(name: string, convert: (s: string) => T): T | null {
    const values = this.parsed.options[name];
    return values === undefined ? null : typed(name, values[0] ?? "", convert);
  }

  required<T>(name: string, convert: (s: string) => T): T {
    const value = this.optional(name, convert);
    if (value === null) {
      throw new UsageError(`the following arguments are required: ${name}`);
    }
    return value;
  }

  flag(name: string): boolean {
    return this.parsed.options[name] !== undefined;
  }

  pair(name: string): readonly [string, string] | null {
    const values = this.parsed.options[name];
    return values === undefined ? null : [values[0] ?? "", values[1] ?? ""];
  }
}

const text = (s: string): string => s;

const title = (s: string): string => {
  if (s.trim() === "") {
    throw new TypeError("the title is empty");
  }
  return s;
};

const COMMANDS = [
  "label",
  "take",
  "open",
  "parent",
  "sub",
  "relate",
  "order",
  "titles",
  "edit",
  "decisions",
  "redraw",
  "comment",
  "handover",
  "design",
  "close",
  "decision-wait",
] as const;

const subcommand = (name: string, rest: readonly string[]): StatusObject => {
  const args = (positionals: readonly string[], options: Readonly<Record<string, number>>): Args =>
    new Args(parse(rest, positionals, options));
  switch (name) {
    case "label": {
      const a = args(["n"], { "--add": 1, "--remove": 1 });
      const n = a.at("n", positiveNumber);
      const add = a.optional("--add", labelList) ?? [];
      const remove = a.optional("--remove", labelList) ?? [];
      if (add.length === 0 && remove.length === 0) {
        throw new UsageError("label takes --add, --remove or both");
      }
      return labelWrite(n, add, remove);
    }
    case "take": {
      const a = args(["ref"], {});
      return takeWrite(a.at("ref", issueRef));
    }
    case "open": {
      const a = args([], { "--title": 1, "--body": 1 });
      return openWrite(a.required("--title", title), a.required("--body", existingFile));
    }
    case "parent": {
      const a = args([], {
        "--title": 1,
        "--from": 1,
        "--blocked-by": 1,
        "--roadmap": 2,
        "--body": 1,
      });
      return parentWrite({
        title: a.required("--title", text),
        from: a.required("--from", text),
        blockedBy: a.optional("--blocked-by", numberList) ?? [],
        roadmap: a.pair("--roadmap"),
        body: a.required("--body", existingFile),
      });
    }
    case "sub": {
      const a = args(["p"], {
        "--title": 1,
        "--blocked-by": 1,
        "--blocking": 1,
        "--label": 1,
        "--body": 1,
      });
      const p = a.at("p", positiveNumber);
      return subWrite(p, {
        title: a.required("--title", text),
        blockedBy: a.optional("--blocked-by", numberList) ?? [],
        blocking: a.optional("--blocking", positiveNumber),
        label: a.optional("--label", labelName),
        body: a.required("--body", existingFile),
      });
    }
    case "relate": {
      const a = args(["n", "action", "m"], {});
      return relateWrite(
        a.at("n", positiveNumber),
        a.at("action", choice(["add", "remove"] as const)),
        a.at("m", positiveNumber),
      );
    }
    case "order": {
      const a = args(["p"], { "--since": 1 });
      return orderWrite(a.at("p", positiveNumber), a.required("--since", text));
    }
    case "titles": {
      const a = args(["p"], {});
      return titlesWrite(a.at("p", positiveNumber));
    }
    case "edit": {
      const a = args(["n"], { "--since": 1, "--body": 1, "--title": 1 });
      const n = a.at("n", positiveNumber);
      return editWrite(
        n,
        a.required("--since", text),
        a.required("--body", existingFile),
        a.optional("--title", text),
      );
    }
    case "decisions": {
      const a = args(["p"], { "--since": 1, "--body": 1 });
      return decisionsWrite(
        a.at("p", positiveNumber),
        a.required("--since", text),
        a.required("--body", existingFile),
      );
    }
    case "redraw": {
      const a = args(["p", "k"], { "--since": 1, "--body": 1, "--edges": 1, "--ask": 0 });
      return redrawWrite(a.at("p", positiveNumber), a.at("k", positiveNumber), {
        since: a.required("--since", text),
        body: a.required("--body", existingFile),
        edges: a.optional("--edges", edgeList) ?? [],
        ask: a.flag("--ask"),
      });
    }
    case "comment": {
      const a = args(["n"], { "--body": 1 });
      return commentWrite(a.at("n", positiveNumber), a.required("--body", existingFile));
    }
    case "handover": {
      const a = args(["p"], { "--since": 1, "--body": 1 });
      return handoverWrite(
        a.at("p", positiveNumber),
        a.optional("--since", text),
        a.required("--body", existingFile),
      );
    }
    case "design": {
      const a = args(["n"], { "--design": 1 });
      return designWrite(a.at("n", positiveNumber), a.required("--design", existingFile));
    }
    case "close": {
      const a = args(["n"], { "--reason": 1, "--comment": 1 });
      return closeWrite(
        a.at("n", positiveNumber),
        a.required("--reason", choice(["completed", "not-planned"] as const)),
        a.required("--comment", existingFile),
      );
    }
    case "decision-wait": {
      if (rest[1] === "start") {
        const a = args(["p", "action", "issue"], {});
        return decisionWaitStart(a.at("p", positiveNumber), a.at("issue", positiveNumber));
      }
      if (rest[1] === "end") {
        const a = args(["p", "action"], {});
        return decisionWaitEnd(a.at("p", positiveNumber));
      }
      throw new UsageError("decision-wait takes <P> start <issue> or <P> end");
    }
    default:
      throw new UsageError(
        `argument command: invalid choice: '${name}' (choose from ${COMMANDS.map((c) => `'${c}'`).join(", ")})`,
      );
  }
};

const main = (argv: readonly string[]): string => {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    return USAGE;
  }
  const [name, ...rest] = argv;
  if (name === undefined) {
    throw new UsageError("the following arguments are required: command");
  }
  return statusLine(subcommand(name, rest));
};

entry(import.meta.url, "issue", USAGE, main);
