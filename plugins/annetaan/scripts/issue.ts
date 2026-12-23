import { readFileSync, statSync } from "node:fs";
import { run } from "./command.ts";
import { Failure, UsageError, entry, statusLine, stop, type StatusObject } from "./status.ts";
import { splitLines } from "./pure/text.ts";
import {
  CUT_COMMENT,
  DESIGN_COMMENT,
  NOTHING_LEFT_COMMENT,
  STOP_COMMENT,
} from "./pure/comment-markers.ts";
import {
  cutComment,
  filedSince,
  filingOrder,
  halfwayMessage,
  readCutMark,
  readCutPlan,
  runsInParallel,
  unlinkedParts,
  type CutMark,
  type CutPart,
  type ListedIssue,
} from "./pure/cut.ts";
import {
  FILE_SHAPE,
  FILES_HEADING,
  fingerprintOf,
  readFileList,
  type Fingerprinted,
} from "./pure/deps-record.ts";
import { heldAlone } from "./pure/held-alone.ts";
import { lint } from "./pure/issue-body.ts";
import {
  ANSWER_SHAPE,
  DESIGN_REVIEW_HEADING,
  designComment,
  readDesignReview,
} from "./pure/design-review.ts";

const USAGE = `usage: issue.sh take <n>|<url> [--express]
                                   assign #<n> to you, read it again, then label it doing, writing nothing when you hold it already; with --express, when #<n> is assigned to your login alone and carries driving and no doing, its drive started this run: write nothing and print driven true; stop on another repository, a pull request, a closed issue, an issue assigned to someone else or an unassigned issue labelled ask
       issue.sh open --title <t> --body <file>
                                   file an issue labelled doing and assigned to @me in one write, making sure doing exists
       issue.sh planned --title <t> [--blocked-by <issue>,<issue>] [--roadmap <path> <heading>] --body <file>
                                   lint the planned issue body, with the Roadmap: line and an empty line above it when --roadmap is given, and file it labelled planned in one write
       issue.sh design <n> --design <file>
                                   post the design comment of #<n>: **[workflow]** Design, an empty line, Issue text: <the fingerprint of the
                                   title and body of #<n>>, an empty line and <file> as it is, then an empty line, ## Design review, an
                                   empty line and None. when <file> holds no such section; or rewrite the one already there in place;
                                   action is created or updated. Its last ## Files section holds one line per part of a file the change
                                   touches, - \`<path>\`: append, - \`<path>\`: section <name> or - \`<path>\`: wide, and ex-deps and
                                   ex-drive compare those in place of the issue's ex-deps record until its title or body changes or a later
                                   comment holds such a list. Its last
                                   ## Design review section holds None. alone or lines
                                   - DR<k> taken|rejected (<path>, <path>): <title> — <reason>; otherwise stop malformed with "lines", the
                                   lines that are none of these, and write nothing
       issue.sh cut <n> --plan <file>
                                   when #<n> is assigned to your login alone and carries driving and no doing, file the parts of <file> as
                                   planned issues, each labelled planned and ask, a sub-issue of #<n> and blocking it, by stage and then by
                                   id, and take ask off them once #<n> has all of them as sub-issues and is blocked by all of them. One
                                   comment on #<n>, ${CUT_COMMENT}: filing <k> of <total>, then ${CUT_COMMENT}: complete, lists them, and an
                                   issue that carries it is never cut again.
                                   <file> is {"parts":[{"id":"PI<k>","title","body":"<absolute path>","waitsOn":["PI<j>"...]}...]}
       issue.sh nothing-left <n> --evidence <file> [--driven]
                                   post ${NOTHING_LEFT_COMMENT}, an empty line and <file> on #<n>, an issue that was cut, and close
                                   it as completed; with --driven, only while #<n> is assigned to your login alone and carries driving and
                                   no doing
       issue.sh stopped <n> <file>
                                   post ${STOP_COMMENT}, an empty line and <file> as it is on #<n>: why the run stopped, or what it asks
A body, a design, a plan, an evidence or a stopped file is read from a file written with Write. Reads stay with gh and planned-issue.sh.

Every subcommand prints one JSON object and exits 0, on a write and on a stop. Exit 1 means a usage error or an
unexpected failure, with "issue: <message>" on stderr.
A write prints {"status":"ok"}, and adds:
  take                     "number","url","driven", true when --express found the drive's own hold and nothing was
                           written, and false for a person's run
  open, planned            "number","url"
  design                   "action", created or updated
  cut                      "issues":[{"id","number","url"}...], in the order they were filed
  nothing-left             "number","url"
  stopped                  "number","url", the url of the comment
A stop prints {"status":"stop","reason","message"} and changes nothing on GitHub, except assigned after the first
write of take, where only the assignment stays, and halfway. Each reason, with what it adds:
  closed        the issue written to is closed
  malformed     "lines": design found these lines in the ## Files section that name no file with its part, or in the
                ## Design review section that are neither an answer line nor None. alone. A ## Files or ## Design review
                heading among them is a section that is empty, or, for ## Files, missing.
                "lines": cut found these problems in the plan: another shape, an id twice, an empty title, an id in
                waitsOn that is not in the plan, or parts that wait on each other
  lint          "reasons":[{"code","fix"}...] from planned-issue.sh: planned refused the body, or cut the body of
                "part", its id
  other-repo    take was given the URL of an issue of another repository than gh repo view reads here
  not-an-issue  take was given the number of a pull request
  assigned      "login","assignees","self": take found someone else assigned to #<n>, before its write or, with self
                true, after it; the user's own assignment stays, and take adds no doing
  not-driven    cut, or nothing-left with --driven, was given an issue that is not assigned to your login alone, is
                not labelled driving, or is labelled doing because a person took it
  ask           take found #<n> labelled ask and assigned to nobody, before its write, or labelled ask after it, and
                then took the user's own assignment back off
  not-parallel  no two parts of the plan of cut can run in parallel
  planned       cut was given an issue labelled planned
  cut-before    "issues": #<n> was cut before, into these numbers
  halfway       "filed":[{"id","number","url"}...],"error": cut failed after its first write to #<n>. What was filed
                stays, an issue gh filed before it failed to add a relationship among it, and message says how to keep
                it and how to drop it
  not-cut       nothing-left was given an issue that was never cut
  blocked       "issues": these open issues still block the issue nothing-left was given
Checks, all before the first write: usage, malformed, lint, closed. take checks usage, other-repo, not-an-issue,
closed, ask and assigned before its first write, the assignment, and assigned and ask again between that and its
second, doing. cut checks usage, malformed, lint,
not-parallel, not-driven, closed, planned and cut-before. nothing-left checks usage, closed, not-cut, blocked and,
with --driven, not-driven. stopped checks usage alone and has no stop.
`;

export const LABELS = {
  planned: [
    "5319E7",
    "Planned before it was filed. Its body holds the goal, the design and the decisions.",
  ],
  doing: ["1D76DB", "Work has started: a person's run took this issue."],
  driving: [
    "006B75",
    "An ex-drive machine runs this issue. Its drive adds and removes this label.",
  ],
  ask: ["d93f0b", "A decision only you can make. The issues it blocks wait until you close it."],
} as const satisfies Readonly<Record<string, readonly [string, string]>>;

type LabelName = keyof typeof LABELS;

const textOf = (path: string): string => readFileSync(path, "utf8");

const gh = (args: readonly string[], input?: string): string => {
  const result = run(["gh", ...args], input === undefined ? {} : { input });
  if (result.code !== 0) {
    throw new Failure(`gh ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
};

const openIssueText = (n: number): Fingerprinted => {
  const { state, title, body } = JSON.parse(
    gh(["issue", "view", String(n), "--json", "state,title,body"]),
  ) as Fingerprinted & { readonly state: string };
  if (state === "CLOSED") {
    stop("closed", `#${n} is closed`);
  }
  return { title, body };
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

export const filed = (out: string): { readonly number: number; readonly url: string } => {
  const url = splitLines(out.trim()).at(-1) ?? "";
  return { number: Number.parseInt(url.replace(/\/+$/, "").split("/").at(-1) ?? "", 10), url };
};

type TakeView = {
  readonly url: string;
  readonly state: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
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

const takeWrite = (ref: IssueRef, express: boolean): StatusObject => {
  const { n } = ref;
  if (ref.repo !== null) {
    const here = gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim();
    if (here.toLowerCase() !== ref.repo.toLowerCase()) {
      stop("other-repo", `#${n} is an issue of ${ref.repo}, not of ${here}`);
    }
  }
  const raw = JSON.parse(
    gh(["issue", "view", String(n), "--json", "number,url,state,labels,assignees"]),
  ) as Omit<TakeView, "labels" | "assignees"> & {
    readonly labels: Named;
    readonly assignees: Logins;
  };
  const issue: TakeView = {
    ...raw,
    labels: names(raw.labels),
    assignees: logins(raw.assignees),
  };
  const refusal = takeRefusal(n, issue);
  if (refusal !== null) {
    stop(refusal[0], refusal[1]);
  }
  const login = gh(["api", "user", "--jq", ".login"]).trim();
  refuseAssigned(n, login, issue.assignees, false);
  if (express && heldAlone(issue, login)) {
    return { status: "ok", number: n, url: raw.url, driven: true };
  }
  const labels = issue.assignees.length > 0 ? issue.labels : labelsOnceAssigned(n, login);
  if (!labels.includes("doing")) {
    ensureLabel("doing");
    gh(["issue", "edit", String(n), "--add-label", "doing"]);
  }
  return { status: "ok", number: n, url: raw.url, driven: false };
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

type PlannedArgs = {
  readonly title: string;
  readonly blockedBy: readonly number[];
  readonly roadmap: readonly [string, string] | null;
  readonly body: string;
};

const plannedWrite = (a: PlannedArgs): StatusObject => {
  const planned = textOf(a.body);
  const body =
    a.roadmap === null ? planned : `Roadmap: \`${a.roadmap[0]}\` ${a.roadmap[1]}\n\n${planned}`;
  const result = lint(body);
  if (!result.ok) {
    stop("lint", "the body fails the lint", { reasons: result.reasons });
  }
  ensureLabel("planned");
  const create = ["issue", "create", "--label", "planned", "--title", a.title, "--body-file", "-"];
  if (a.blockedBy.length > 0) {
    create.push("--blocked-by", a.blockedBy.join(","));
  }
  const { number, url } = filed(gh(create, body));
  return { status: "ok", number, url };
};

type MarkedComment = { readonly id: number; readonly body: string };

const markedComments = (n: number, marker: string): readonly MarkedComment[] =>
  splitLines(
    gh([
      "api",
      `repos/{owner}/{repo}/issues/${n}/comments`,
      "--paginate",
      "--jq",
      `.[] | select(.body | startswith("${marker}")) | {id, body}`,
    ]),
  )
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as MarkedComment);

const commentRewritten = (id: number, body: string): void => {
  gh(["api", "-X", "PATCH", `repos/{owner}/{repo}/issues/comments/${id}`, "-F", "body=@-"], body);
};

const designWrite = (n: number, design: string): StatusObject => {
  const written = textOf(design);
  const review = readDesignReview(written);
  const failed = [
    {
      heading: FILES_HEADING,
      shape: FILE_SHAPE,
      lines: readFileList(written).malformed,
    },
    {
      heading: DESIGN_REVIEW_HEADING,
      shape: ANSWER_SHAPE,
      lines: review.section ? review.malformed : [],
    },
  ].filter(({ lines }) => lines.length > 0);
  if (failed.length > 0) {
    const shapes = failed.map(({ heading, shape }) => `each line under ${heading} is ${shape}`);
    stop("malformed", `${design}: ${shapes.join("; ")}`, {
      lines: failed.flatMap(({ lines }) => lines),
    });
  }
  const text = designComment(written, fingerprintOf(openIssueText(n)));
  const [found] = markedComments(n, DESIGN_COMMENT);
  if (found === undefined) {
    gh(["issue", "comment", String(n), "--body-file", "-"], text);
    return { status: "ok", action: "created" };
  }
  commentRewritten(found.id, text);
  return { status: "ok", action: "updated" };
};

const cutMarkOf = (n: number): CutMark | null =>
  markedComments(n, CUT_COMMENT)
    .map(({ body }) => readCutMark(body))
    .find((mark) => mark !== null) ?? null;

const viewed = <T>(n: number, fields: string): T =>
  JSON.parse(gh(["issue", "view", String(n), "--json", fields])) as T;

type HolderView = {
  readonly state: string;
  readonly labels: Named;
  readonly assignees: Logins;
};

const heldByMe = (issue: HolderView): boolean =>
  heldAlone(
    { assignees: logins(issue.assignees), labels: names(issue.labels) },
    gh(["api", "user", "--jq", ".login"]).trim(),
  );

type BlockersView = {
  readonly blockedBy: {
    readonly nodes: readonly { readonly number: number; readonly state: string }[];
  };
};

type SubIssuesView = {
  readonly subIssues: { readonly nodes: readonly { readonly number: number }[] };
};

type LintedPart = { readonly part: CutPart; readonly body: string };

const lintedParts = (planFile: string): readonly LintedPart[] => {
  const read = readCutPlan(textOf(planFile));
  if ("problems" in read) {
    return stop("malformed", `${planFile}: ${read.problems.join("; ")}`, { lines: read.problems });
  }
  const parts = filingOrder(read.plan).map((part) => ({
    part,
    body: textOf(typed(`--plan: body of ${part.id}`, part.body, existingFile)),
  }));
  for (const { part, body } of parts) {
    const result = lint(body);
    if (!result.ok) {
      stop("lint", `the body of ${part.id} fails the lint`, {
        part: part.id,
        reasons: result.reasons,
      });
    }
  }
  if (!runsInParallel(read.plan)) {
    stop("not-parallel", "no two parts of the plan can run in parallel");
  }
  return parts;
};

const refuseCut = (n: number): void => {
  const issue = viewed<HolderView>(n, "state,labels,assignees");
  if (!heldByMe(issue)) {
    stop(
      "not-driven",
      `#${n} is not held by a drive of your login alone, and only its run cuts it`,
    );
  }
  if (issue.state === "CLOSED") {
    stop("closed", `#${n} is closed`);
  }
  if (names(issue.labels).includes("planned")) {
    stop("planned", `#${n} is a planned issue, which is never cut`);
  }
  const mark = cutMarkOf(n);
  if (mark !== null) {
    stop("cut-before", `#${n} was cut before`, { issues: mark.issues });
  }
};

type CutIssue = { readonly id: string; readonly number: number; readonly url: string };

const partFiled = (n: number, { part, body }: LintedPart, done: readonly CutIssue[]): CutIssue => {
  const waitsOn = done.filter(({ id }) => part.waitsOn.includes(id)).map((issue) => issue.number);
  const created = gh(
    [
      "issue",
      "create",
      "--label",
      "planned",
      "--label",
      "ask",
      "--parent",
      String(n),
      "--blocking",
      String(n),
      "--title",
      part.title,
      "--body-file",
      "-",
      ...(waitsOn.length === 0 ? [] : ["--blocked-by", waitsOn.join(",")]),
    ],
    body,
  );
  return { id: part.id, ...filed(created) };
};

const newestIssue = (): number => {
  const [newest] = JSON.parse(
    gh(["issue", "list", "--state", "all", "--limit", "1", "--json", "number"]),
  ) as readonly { readonly number: number }[];
  return newest?.number ?? 0;
};

const myNewestIssues = (): readonly ListedIssue[] =>
  JSON.parse(
    gh([
      "issue",
      "list",
      "--state",
      "all",
      "--author",
      "@me",
      "--limit",
      "100",
      "--json",
      "number,title,body,url",
    ]),
  ) as readonly ListedIssue[];

const orFailure = <T>(act: () => T): T | Failure => {
  try {
    return act();
  } catch (error) {
    if (error instanceof Failure) {
      return error;
    }
    throw error;
  }
};

const cutWrite = (n: number, planFile: string): StatusObject => {
  const parts = lintedParts(planFile);
  refuseCut(n);
  const newestBefore = newestIssue();
  ensureLabel("planned");
  ensureLabel("ask");
  let done: readonly CutIssue[] = [];
  let unfound: string | null = null;
  const markIn = (state: CutMark["state"]): string =>
    cutComment({ state, issues: done.map((issue) => issue.number) }, parts.length);
  try {
    const comment = Number(
      gh(
        ["api", `repos/{owner}/{repo}/issues/${n}/comments`, "-F", "body=@-", "--jq", ".id"],
        markIn("filing"),
      ),
    );
    for (const linted of parts) {
      const { id, title } = linted.part;
      const made = orFailure(() => partFiled(n, linted, done));
      if (made instanceof Failure) {
        const listed = orFailure(() =>
          filedSince(newestBefore, title, linted.body, myNewestIssues()),
        );
        if (listed === null || listed instanceof Failure) {
          unfound = title;
        } else {
          done = [...done, { id, number: listed.number, url: listed.url }];
          orFailure(() => {
            commentRewritten(comment, markIn("filing"));
          });
        }
        throw made;
      }
      done = [...done, made];
      commentRewritten(comment, markIn("filing"));
    }
    const linked = viewed<SubIssuesView & BlockersView>(n, "subIssues,blockedBy");
    const unlinked = unlinkedParts(
      n,
      done.map((issue) => issue.number),
      {
        blockers: linked.blockedBy.nodes.map((b) => b.number),
        subIssues: linked.subIssues.nodes.map((s) => s.number),
      },
    );
    if (unlinked !== null) {
      throw new Failure(unlinked);
    }
    for (const issue of done) {
      gh(["issue", "edit", String(issue.number), "--remove-label", "ask"]);
    }
    commentRewritten(comment, markIn("complete"));
  } catch (error) {
    if (!(error instanceof Failure)) {
      throw error;
    }
    const message = halfwayMessage(
      n,
      done.map((issue) => issue.number),
      unfound,
    );
    stop("halfway", message, { filed: done, error: error.message });
  }
  return { status: "ok", issues: done };
};

const nothingLeftWrite = (n: number, evidence: string, driven: boolean): StatusObject => {
  const issue = viewed<HolderView & BlockersView & { readonly url: string }>(
    n,
    "url,state,labels,assignees,blockedBy",
  );
  if (issue.state === "CLOSED") {
    stop("closed", `#${n} is closed`);
  }
  if (cutMarkOf(n) === null) {
    stop("not-cut", `#${n} was never cut into planned issues`);
  }
  const open = issue.blockedBy.nodes.filter((b) => b.state === "OPEN").map((b) => b.number);
  if (open.length > 0) {
    stop("blocked", `#${n} is still blocked by ${open.map((m) => `#${m}`).join(", ")}`, {
      issues: open,
    });
  }
  if (driven && !heldByMe(issue)) {
    stop("not-driven", `#${n} is no longer held by the drive that started this run`);
  }
  gh(
    ["issue", "comment", String(n), "--body-file", "-"],
    `${NOTHING_LEFT_COMMENT}\n\n${textOf(evidence)}`,
  );
  gh(["issue", "close", String(n), "--reason", "completed"]);
  return { status: "ok", number: n, url: issue.url };
};

const stoppedWrite = (n: number, file: string): StatusObject => {
  const url = gh(
    ["issue", "comment", String(n), "--body-file", "-"],
    `${STOP_COMMENT}\n\n${textOf(file)}`,
  ).trim();
  return { status: "ok", number: n, url };
};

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

  has(name: string): boolean {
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

const COMMANDS = ["take", "open", "planned", "design", "cut", "nothing-left", "stopped"] as const;

const subcommand = (name: string, rest: readonly string[]): StatusObject => {
  const args = (positionals: readonly string[], options: Readonly<Record<string, number>>): Args =>
    new Args(parse(rest, positionals, options));
  switch (name) {
    case "take": {
      const a = args(["ref"], { "--express": 0 });
      return takeWrite(a.at("ref", issueRef), a.has("--express"));
    }
    case "open": {
      const a = args([], { "--title": 1, "--body": 1 });
      return openWrite(a.required("--title", title), a.required("--body", existingFile));
    }
    case "planned": {
      const a = args([], {
        "--title": 1,
        "--blocked-by": 1,
        "--roadmap": 2,
        "--body": 1,
      });
      return plannedWrite({
        title: a.required("--title", text),
        blockedBy: a.optional("--blocked-by", numberList) ?? [],
        roadmap: a.pair("--roadmap"),
        body: a.required("--body", existingFile),
      });
    }
    case "design": {
      const a = args(["n"], { "--design": 1 });
      return designWrite(a.at("n", positiveNumber), a.required("--design", existingFile));
    }
    case "cut": {
      const a = args(["n"], { "--plan": 1 });
      return cutWrite(a.at("n", positiveNumber), a.required("--plan", existingFile));
    }
    case "nothing-left": {
      const a = args(["n"], { "--evidence": 1, "--driven": 0 });
      return nothingLeftWrite(
        a.at("n", positiveNumber),
        a.required("--evidence", existingFile),
        a.has("--driven"),
      );
    }
    case "stopped": {
      const a = args(["n", "file"], {});
      return stoppedWrite(a.at("n", positiveNumber), a.at("file", existingFile));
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
