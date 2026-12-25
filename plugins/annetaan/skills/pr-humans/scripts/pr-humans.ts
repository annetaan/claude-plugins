import {
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { run } from "../../../scripts/command.ts";
import { settled, start } from "../../../scripts/command-line.ts";
import {
  command,
  many,
  matching,
  optional,
  present,
  required,
  text,
  type Form,
  type Kind,
} from "../../../scripts/pure/arguments.ts";
import { Failure, statusLine, stop, type Output } from "../../../scripts/status.ts";
import { bySessionStart, matchReports, matchSession, type Session } from "./pure/gather.ts";
import {
  type GraphqlIssue,
  type GraphqlPullRequest,
  issueView,
  type LinkedIssue,
  linkedIssueNumbers,
  pullRequestView,
  withoutParents,
} from "./pure/github.ts";
import { knownValues, lint } from "./pure/privacy.ts";
import {
  type GraphqlComment,
  pickRecord,
  previousBody,
  recordBody,
  type RestComment,
} from "./pure/record.ts";
import {
  chooseTargets,
  parseNumber,
  parseNumbers,
  type PullRequestNode,
  type PullRequestRow,
  recordRow,
  type Targets,
  targetsOf,
} from "./pure/targets.ts";

const ISSUE_FIELDS = `number title url state author{login} body
  labels(first:10){nodes{name}}
  userContentEdits(first:100){nodes{editor{login} editedAt diff}}
  comments(first:50){nodes{author{login} body createdAt}}`;

const ISSUE_QUERY = `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){
          issue(number:$n){${ISSUE_FIELDS} parent{${ISSUE_FIELDS}}}}}`;

const PULL_REQUEST_QUERY = `query($owner:String!,$name:String!,$n:Int!){viewer{login} repository(owner:$owner,name:$name){
      pullRequest(number:$n){number title url state merged mergedAt closedAt createdAt
        author{login} mergedBy{login} headRefName baseRefName body
        commits(first:100){nodes{commit{oid messageHeadline message committedDate parents{totalCount}
          authors(first:5){nodes{name user{login}}}}}}
        reviews(first:50){nodes{author{login} state body submittedAt
          comments(first:50){nodes{path body}}}}
        comments(first:100){nodes{author{login} body createdAt}}
        closingIssuesReferences(first:10){nodes{number}}
        timelineItems(first:100,itemTypes:[CLOSED_EVENT,MERGED_EVENT,REOPENED_EVENT,READY_FOR_REVIEW_EVENT,
          REVIEW_REQUESTED_EVENT,LABELED_EVENT]){nodes{__typename
          ... on ClosedEvent{actor{login} createdAt} ... on MergedEvent{actor{login} createdAt}
          ... on ReopenedEvent{actor{login} createdAt} ... on ReadyForReviewEvent{actor{login} createdAt}
          ... on LabeledEvent{actor{login} createdAt label{name}}}}}}}`;

const PULL_REQUESTS_QUERY = `query($owner:String!,$name:String!,$after:String){viewer{login} repository(owner:$owner,name:$name){
      pullRequests(first:50,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){
        pageInfo{hasNextPage endCursor}
        nodes{number title state url comments(last:100){nodes{author{login} body}}}}}}`;

const ONE_PULL_REQUEST_QUERY = `query($owner:String!,$name:String!,$n:Int!){viewer{login}
              repository(owner:$owner,name:$name){
              issueOrPullRequest(number:$n){__typename ... on PullRequest{
                number title state url comments(last:100){nodes{author{login} body}}}}}}`;

type Viewer = { readonly viewer?: { readonly login: string | null } | null };

const gh = (args: readonly string[], input?: string): string => {
  const argv = ["gh", ...args];
  const result = run(argv, input === undefined ? {} : { input });
  if (result.code !== 0) {
    throw new Failure(
      `${argv.slice(0, input === undefined ? 3 : 4).join(" ")}: ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
};

const ghJson = <T>(args: readonly string[]): T => JSON.parse(gh(args) || "null") as T;

const graphql = <T>(
  query: string,
  variables: Readonly<Record<string, string | number>>,
  tolerate: boolean,
): T | null => {
  const argv = ["gh", "api", "graphql", "-f", `query=${query}`];
  for (const [key, value] of Object.entries(variables)) {
    argv.push(typeof value === "number" ? "-F" : "-f", `${key}=${value}`);
  }
  const result = run(argv);
  let parsed: {
    readonly data?: T | null;
    readonly errors?: readonly { readonly type?: string }[] | null;
  };
  try {
    parsed = JSON.parse(result.stdout || "{}") as typeof parsed;
  } catch {
    throw new Failure(`gh api graphql: ${result.stderr.trim()}`);
  }
  const errors = (parsed.errors ?? []).filter((error) => !tolerate || error.type !== "NOT_FOUND");
  const data = parsed.data ?? null;
  if (errors.length > 0 || (result.code !== 0 && data === null)) {
    throw new Failure(errors.length > 0 ? JSON.stringify(errors) : result.stderr.trim());
  }
  return data;
};

const repo = (): readonly [string, string] => {
  const full = ghJson<{ readonly nameWithOwner: string }>([
    "repo",
    "view",
    "--json",
    "nameWithOwner",
  ]).nameWithOwner;
  const slash = full.indexOf("/");
  return [full.slice(0, slash), full.slice(slash + 1)];
};

const prNumbers = (args: readonly string[]): readonly number[] =>
  (ghJson<readonly { readonly number: number }[] | null>([...args, "--json", "number"]) ?? []).map(
    (pr) => pr.number,
  );

const recordedByNumber = (
  owner: string,
  name: string,
  numbers: readonly number[],
): ReadonlyMap<number, PullRequestRow> => {
  type Data = Viewer & {
    readonly repository?: {
      readonly issueOrPullRequest?: (PullRequestNode & { readonly __typename: string }) | null;
    } | null;
  };
  let me: string | null = null;
  const nodes: PullRequestNode[] = [];
  for (const n of numbers) {
    const data = graphql<Data>(ONE_PULL_REQUEST_QUERY, { owner, name, n }, true);
    me = data?.viewer?.login || me;
    const node = data?.repository?.issueOrPullRequest;
    if (node?.__typename === "PullRequest") {
      nodes.push(node);
    }
  }
  return new Map(nodes.map((node) => [node.number, recordRow(node, me)]));
};

const recordedAll = (owner: string, name: string): ReadonlyMap<number, PullRequestRow> => {
  type Data = Viewer & {
    readonly repository: {
      readonly pullRequests: {
        readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
        readonly nodes: readonly PullRequestNode[];
      };
    };
  };
  let me: string | null = null;
  const nodes: PullRequestNode[] = [];
  let after: string | null = null;
  for (;;) {
    const variables: Readonly<Record<string, string>> =
      after === null || after === "" ? { owner, name } : { owner, name, after };
    const data: Data | null = graphql<Data>(PULL_REQUESTS_QUERY, variables, false);
    if (data === null) {
      throw new Failure("gh api graphql: no data");
    }
    me = data.viewer?.login || me;
    const page = data.repository.pullRequests;
    nodes.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) {
      break;
    }
    after = page.pageInfo.endCursor;
  }
  return new Map(nodes.map((node) => [node.number, recordRow(node, me)]));
};

const targets = (asked: Targets): string => {
  const [owner, name] = repo();
  const numbers = new Set(asked.numbers);
  if (asked.search !== null) {
    const found = prNumbers([
      "pr",
      "list",
      "--state",
      "all",
      "--limit",
      "1000",
      "--search",
      asked.search,
    ]);
    for (const n of found) {
      numbers.add(n);
    }
  }
  const sorted = [...numbers].toSorted((a, b) => a - b);
  const info = asked.all ? recordedAll(owner, name) : recordedByNumber(owner, name, sorted);
  const chosen = chooseTargets(sorted, info, asked.all, asked.unrecorded);
  return statusLine({
    status: "ok",
    repo: `${owner}/${name}`,
    prs: chosen.prs,
    notPullRequests: chosen.notPullRequests,
  });
};

const readText = (path: string): string => readFileSync(path, "utf8").replace(/\r\n?/gu, "\n");

const listed = (dir: string): readonly string[] => {
  try {
    return readdirSync(dir)
      .filter((name) => !name.startsWith("."))
      .map((name) => join(dir, name));
  } catch {
    return [];
  }
};

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const sessionLogs = (base: string): readonly string[] =>
  listed(base)
    .flatMap((dir) => listed(dir).filter((path) => path.endsWith(".jsonl")))
    .toSorted();

const reportLogs = (root: string): readonly string[] =>
  [
    ...listed(join(root, "work-reports")).toSorted(),
    ...listed(join(root, ".claude", "worktrees"))
      .flatMap((worktree) => listed(join(worktree, "work-reports")))
      .toSorted(),
  ].flatMap((dir) => {
    const log = join(dir, "log.md");
    return isFile(log) ? [log] : [];
  });

const readable = (
  paths: readonly string[],
): readonly { readonly file: string; readonly text: string }[] =>
  paths.flatMap((file) => {
    try {
      return [{ file, text: readText(file) }];
    } catch {
      return [];
    }
  });

const cloneRoot = (): string | null => {
  const top = run(["git", "rev-parse", "--show-toplevel"]);
  const root = top.code === 0 ? top.stdout.trim() : "";
  if (root === "") {
    return null;
  }
  const common = run([
    "git",
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]).stdout.trim();
  return common.endsWith("/.git") ? common.slice(0, -5) : root;
};

const linkedIssues = (
  owner: string,
  name: string,
  pr: GraphqlPullRequest,
): readonly LinkedIssue[] => {
  type Data = { readonly repository?: { readonly issue?: GraphqlIssue | null } | null };
  return withoutParents(
    linkedIssueNumbers(pr).flatMap((n) => {
      const issue = graphql<Data>(ISSUE_QUERY, { owner, name, n }, true)?.repository?.issue;
      if (issue === null || issue === undefined) {
        return [];
      }
      const parent = issue.parent ?? null;
      return [{ ...issueView(issue), parent: parent === null ? null : issueView(parent) }];
    }),
  );
};

const gather = (n: number, out: string): string => {
  const [owner, name] = repo();
  const root = cloneRoot();
  type Data = Viewer & {
    readonly repository: {
      readonly pullRequest:
        | (GraphqlPullRequest & {
            readonly comments: { readonly nodes: readonly GraphqlComment[] };
          })
        | null;
    };
  };
  const data = graphql<Data>(PULL_REQUEST_QUERY, { owner, name, n }, false);
  const pr = data?.repository.pullRequest ?? null;
  if (pr === null) {
    throw new Failure(`#${n} is not a pull request`);
  }
  const me = data?.viewer?.login ?? null;
  const view = pullRequestView(pr, linkedIssues(owner, name, pr));
  const base = process.env["PR_HUMANS_PROJECTS"] || join(homedir(), ".claude", "projects");
  const found: Session[] = [];
  for (const path of sessionLogs(base)) {
    let raw: string;
    try {
      raw = readText(path);
    } catch {
      continue;
    }
    const session = matchSession({ path, raw }, view, `${owner}/${name}`, root);
    if (session !== null) {
      found.push(session);
    }
  }
  const sessions = bySessionStart(found);
  const reports = root === null ? [] : matchReports(readable(reportLogs(root)), view);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "github.json"), JSON.stringify(view, null, 1));
  writeFileSync(join(out, "sessions.json"), JSON.stringify(sessions, null, 1));
  writeFileSync(join(out, "reports.json"), JSON.stringify(reports, null, 1));
  const previous = previousBody(pr.comments.nodes, me);
  const previousPath = join(out, "previous.md");
  if (previous === null) {
    rmSync(previousPath, { force: true });
  } else {
    writeFileSync(previousPath, previous);
  }
  return statusLine({
    status: "ok",
    number: n,
    title: view.title,
    state: view.state,
    url: view.url,
    dir: out,
    previous: previous !== null,
    issues: view.issues.map((issue) => issue.number),
    parents: [
      ...new Set(
        view.issues.flatMap((issue) => (issue.parent === null ? [] : [issue.parent.number])),
      ),
    ].toSorted((a, b) => a - b),
    humanCommits: view.humanCommits.length,
    sessions: sessions.length,
    humanTurns: sessions.reduce((sum, session) => sum + session.turns.length, 0),
    reports: reports.length,
  });
};

const parsedFile = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const post = (n: number, dir: string): string => {
  let body: string;
  try {
    body = readText(join(dir, "comment.md")).trim();
  } catch {
    body = "";
  }
  if (body === "") {
    return stop("no-draft", "the directory holds no comment.md, or an empty one", { number: n });
  }
  const known = knownValues({
    home: homedir(),
    dirs: [resolve(dir), realpathSync(dir)],
    sessions: parsedFile(join(dir, "sessions.json")),
    reports: parsedFile(join(dir, "reports.json")),
  });
  const problems = lint(body, known);
  if (problems.length > 0) {
    return stop("private", `the draft holds what must not be public: ${problems.join(", ")}`, {
      number: n,
      problems,
    });
  }
  const [owner, name] = repo();
  const me = ghJson<{ readonly login: string }>(["api", "user"]).login;
  const pages = ghJson<readonly RestComment[] | readonly (readonly RestComment[])[] | null>([
    "api",
    "--paginate",
    "--slurp",
    `repos/${owner}/${name}/issues/${n}/comments?per_page=100`,
  ]);
  const comments: readonly RestComment[] =
    pages !== null && Array.isArray(pages[0])
      ? (pages as readonly (readonly RestComment[])[]).flat()
      : ((pages ?? []) as readonly RestComment[]);
  const { mine, others } = pickRecord(comments, me);
  const last = mine.at(-1);
  if (last === undefined && others.length > 0) {
    return stop("recorded-by-other", `only another account's record is on #${n}`, { number: n });
  }
  const payload = JSON.stringify({ body: recordBody(body) });
  const written = JSON.parse(
    last === undefined
      ? gh(
          ["api", "-X", "POST", `repos/${owner}/${name}/issues/${n}/comments`, "--input", "-"],
          payload,
        )
      : gh(
          [
            "api",
            "-X",
            "PATCH",
            `repos/${owner}/${name}/issues/comments/${last.id}`,
            "--input",
            "-",
          ],
          payload,
        ),
  ) as { readonly html_url?: string | null };
  return statusLine({
    status: "ok",
    number: n,
    action: last === undefined ? "created" : "updated",
    url: written.html_url ?? null,
  });
};

const number = matching("<N>", parseNumber, "a pull request number");

const directory: Kind<string> = {
  shown: "<DIR>",
  read: (path) => (isDirectory(path) ? { value: path } : { problem: `not a directory: ${path}` }),
};

const FORM: Form<Output> = {
  script: "pr-humans",
  lead: `Gather what the pr-humans skill needs, and post its comment.
Every subcommand prints one line of JSON with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 is a usage error or an unexpected failure, such as a gh call that fails.`,
  commands: {
    targets: command({
      about: `Resolve pull requests. Numbers and ranges name them directly. --search passes <query> to the GitHub search
(for example "author:@me created:>=2026-10-01"). --all takes every pull request. --unrecorded keeps only those
whose recordedBy is null, and alone it means --all --unrecorded.
{"status":"ok","repo","prs":[{"number","title","state","url","recordedBy":"me"|"other"|null}],
"notPullRequests":[<number>...]}. recordedBy: who posted the pr-humans comment on it, null for nobody.
notPullRequests: the numbers named that are an issue or do not exist.`,
      takes: {
        numbers: many(matching("<N>|<A>-<B>", parseNumbers, "a pull request number or a range")),
      },
      flags: {
        "--search": optional(matching("<query>", (word) => word || null, "a query")),
        "--all": present,
        "--unrecorded": present,
      },
      run: (given) =>
        targets(
          settled(
            targetsOf({
              numbers: given.numbers.flat(),
              search: given["--search"],
              all: given["--all"],
              unrecorded: given["--unrecorded"],
            }),
          ),
        ),
    }),
    gather: command({
      about: `Write <DIR>/github.json (the pull request, its commits, reviews and comments, the issues it closes with their
parents and the checkbox ticks in their edit history, each tick with the heading it sits under), <DIR>/sessions.json
(the Claude Code sessions on this machine that touch it, with their working directories, the pull requests they
linked in order, and what the human said and answered in each), <DIR>/reports.json (the log.md of each work report
that names it) and, only when this account already recorded the pull request, <DIR>/previous.md (that comment without
its marker). Runs of pr-humans itself are left out of the sessions' turns.
{"status":"ok","number","title","state","url","dir","previous":true|false,"issues":[<number>...],
"parents":[<number>...],"humanCommits","sessions","humanTurns","reports"}. dir: <DIR>. previous: whether
previous.md was written. The last four are counts.`,
      takes: { number: required(number) },
      flags: { "--out": required(text("DIR")) },
      run: (given) => gather(given.number, given["--out"]),
    }),
    post: command({
      about: `Create the pr-humans comment on pull request <N>, the marker and then the body in <DIR>/comment.md, or rewrite
this account's own when there is one.
{"status":"ok","number","action":"created"|"updated","url"}. url: the comment's.`,
      takes: { number: required(number), dir: required(directory) },
      flags: {},
      run: (given) => post(given.number, given.dir),
    }),
  },
  tail: `Stops, of post alone: {"status":"stop","reason","message","number"} with reason
  no-draft           <DIR> has no comment.md, or an empty one
  private            the draft holds what must not be public. It also carries "problems", one or more of these, in
                     this order: local-path (a path on this machine, <DIR>, $HOME, or a directory or file
                     sessions.json or reports.json names), session-id (a log file or a session id) and mention
                     (a bare @login)
  recorded-by-other  only another account's record is on the pull request
A stop writes nothing.

Environment: PR_HUMANS_PROJECTS overrides ~/.claude/projects (tests).`,
};

start(import.meta.url, FORM);
