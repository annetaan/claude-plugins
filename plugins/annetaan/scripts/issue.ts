import { readFileSync, statSync } from "node:fs";
import { run } from "./command.ts";
import { driveIssue } from "./drive-run.ts";
import { Failure, UsageError, entry, statusLine, stop, type StatusObject } from "./status.ts";
import { splitLines } from "./pure/text.ts";
import { DESIGN_COMMENT } from "./pure/comment-markers.ts";
import { fingerprintOf, type Fingerprinted } from "./pure/deps-record.ts";
import { lint } from "./pure/issue-body.ts";
import {
  ANSWER_SHAPE,
  DESIGN_FILES_HEADING,
  DESIGN_REVIEW_HEADING,
  designComment,
  FILE_SHAPE,
  readDesignFiles,
  readDesignReview,
} from "./pure/design-review.ts";

const USAGE = `usage: issue.sh take <n>|<url>     assign #<n> to you, read it again, then label it doing, writing nothing when you hold it already; in the terminal of a run ex-drive started on #<n>, write nothing and only check that its drive still holds the issue; stop on another repository, a pull request, a closed issue, an issue assigned to someone else or an unassigned issue labelled ask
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
                                   ex-drive compare those in place of the issue's ex-deps record until its title or body changes. Its last
                                   ## Design review section holds None. alone or lines
                                   - DR<k> taken|rejected (<path>, <path>): <title> — <reason>; otherwise stop malformed with "lines", the
                                   lines that are none of these, and write nothing
A body or a design is read from a file written with Write. Reads stay with gh and planned-issue.sh.

Every subcommand prints one JSON object and exits 0, on a write and on a stop. Exit 1 means a usage error or an
unexpected failure, with "issue: <message>" on stderr.
A write prints {"status":"ok"}, and adds:
  take, open, planned      "number","url"
  design                   "action", created or updated
A stop prints {"status":"stop","reason","message"} and changes nothing on GitHub, except assigned after the first
write of take, where only the assignment stays. Each reason, with what it adds:
  closed        the issue written to is closed
  malformed     "lines": design found these lines in the ## Files section that name no file with its part, or in the
                ## Design review section that are neither an answer line nor None. alone. A ## Files or ## Design review
                heading among them is a section that is empty, or, for ## Files, missing
  lint          "reasons":[{"code","fix"}...] from planned-issue.sh: planned refused the body
  other-repo    take was given the URL of an issue of another repository than gh repo view reads here
  not-an-issue  take was given the number of a pull request
  assigned      "login","assignees","self": take found someone else assigned to #<n>, before its write or, with self
                true, after it; the user's own assignment stays, and take adds no doing
  not-driven    take ran in the terminal of a run ex-drive started on #<n>, and #<n> is assigned to nobody, is not
                labelled driving, or is labelled doing because a person took it; nothing was written
  ask           take found #<n> labelled ask and assigned to nobody, before its write, or labelled ask after it, and
                then took the user's own assignment back off
Checks, all before the first write: usage, malformed, lint, closed. take checks usage, other-repo, not-an-issue,
closed, ask, assigned and, in the terminal of a run ex-drive started, not-driven before its first write, the
assignment, and assigned and ask again between that and its second, doing.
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
  const written = textOf(design);
  const review = readDesignReview(written);
  const failed = [
    {
      heading: DESIGN_FILES_HEADING,
      shape: FILE_SHAPE,
      lines: readDesignFiles(written).malformed,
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

const COMMANDS = ["take", "open", "planned", "design"] as const;

const subcommand = (name: string, rest: readonly string[]): StatusObject => {
  const args = (positionals: readonly string[], options: Readonly<Record<string, number>>): Args =>
    new Args(parse(rest, positionals, options));
  switch (name) {
    case "take": {
      const a = args(["ref"], {});
      return takeWrite(a.at("ref", issueRef));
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
