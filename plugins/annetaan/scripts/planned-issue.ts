import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { run, type RunResult } from "./command.ts";
import { requiredGh } from "./pure/gh-version.ts";
import { splitLines } from "./pure/text.ts";
import { Failure, UsageError, entry, statusLine, stop } from "./status.ts";
import { located } from "./worktrees.ts";
import { lint } from "./pure/issue-body.ts";
import { type PlannedIssueNode, plannedIssueView } from "./pure/planned-issue-view.ts";
import { ROADMAP_PATHS, roadmapFiles, roadmapParse } from "./pure/roadmap-file.ts";

const USAGE = `usage: planned-issue.sh [-R <owner/repo>] <issue>  the planned issue #<issue>, as JSON
       planned-issue.sh --lint <file|->            lint one planned issue body, read from a file or standard input
       planned-issue.sh --roadmap [<ref>]          check the roadmap file, in the work tree or at <ref>, as JSON
       planned-issue.sh --start                    check the clone, gh and the repository, and print the facts plan-issues
                                                   keeps, as JSON
  -R <owner/repo>   read another repository (default: the repository of the current directory)
Nothing writes to GitHub.
<issue> reads the issue in one GraphQL query and prints one object:
  number, title, url, state, stateReason   as GitHub gives them. state is OPEN or CLOSED
  labels          the names of its labels. It is a planned issue when they hold planned
  waitsOn         [{"number","title","url","state","stateReason","merged"}...], the issues it is blocked by, by number.
                  merged: closed as completed
  startable       true when the issue is OPEN and every entry of waitsOn is merged
  roadmap         {"path","entry"}, from the Roadmap: line, or null when there is none or it holds no backticked
                  roadmap path
  lint            the code of each reason --lint prints for its body, [] when it passes
--lint touches neither GitHub nor git and always exits 0, printing {"ok","reasons":[{"code","fix"}...]}. Fix the text by
        each reason's fix until ok is true.
--roadmap runs inside a work tree and touches no GitHub, and always exits 0 on a readable roadmap,
        printing {"ok","files","path","entries":[{"heading","start","end"}...],"reasons":[{"code","fix","line",
        "heading"}...]}, line and heading where the code has them. path is set when exactly one roadmap file exists;
        start and end are 1-based lines. Without <ref> it reads the work tree, with one git ls-tree and git show. It
        dies outside a work tree and on a ref git cannot read.
--start runs anywhere in the clone. It prints {"status": "ok", "main", "repo", "url",
        "defaultBranch", "gh"}: main the first worktree of git worktree list, repo owner/name, gh the version of gh. Or
        {"status": "stop", "reason", "message"} at the first check that fails, reason not-a-repo, no-origin (no remote
        origin), gh (missing or older than 2.99.0), gh-auth or issues-off. It exits 0 on both, and 1 when gh repo view
        fails.

Files. Lines inside a code fence are no heading and no entry.
planned issue body, for --lint
  Roadmap: \`<path>\` <heading>        optional, with an empty line under it
  ## Goal
  ## Design
  ## Decisions
  None.                              or the decisions below
  ## Out of scope
a decision, under ## Decisions
  ### D<n>. <question>
  Only you know: <what only the human knows>
  Try it: <what would be built for each option>   optional, on a question about how something looks or feels; 3 options at most then
  - [ ] <option> (recommended)       2 to 4 options, one recommended, a human ticks one
    <why>
  - [ ] <option>
    <why>
  Decided: <reason>                  optional, once an option is ticked; ends in (by model) when a model ticked it
roadmap file, for --roadmap: one of ${ROADMAP_PATHS.join(", ")}
  # <title>                          optional, once, above the first entry
  ## <heading>                       one per entry, each heading once
`;

const PLANNED_ISSUE_QUERY = `
query($owner: String!, $name: String!, $n: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $n) {
      number title url state stateReason body
      labels(first: 50) { nodes { name } }
      blockedBy(first: 50) { nodes { number title url state stateReason } }
    }
  }
}`;

const line = (value: unknown): string => `${JSON.stringify(value)}\n`;

const DIGITS = /^[0-9]+$/;

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const gh = (args: readonly string[], where: string): RunResult => {
  const result = run(["gh", ...args], { cwd: where });
  if (result.code === 127) {
    throw new Failure("gh is not installed");
  }
  return result;
};

type Repo = { readonly full: string; readonly owner: string; readonly name: string };

const repoOf = (full: string): Repo => {
  const slash = full.indexOf("/");
  if (slash === -1) {
    throw new Failure(`the repository must read <owner/repo>: ${full}`);
  }
  return { full, owner: full.slice(0, slash), name: full.slice(slash + 1) };
};

const repoIn = (where: string): Repo => {
  const result = gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], where);
  if (result.code !== 0) {
    throw new Failure(
      "cannot tell the repository. run this inside a clone or pass -R <owner/repo>",
    );
  }
  return repoOf(result.stdout.replace(/\n+$/u, ""));
};

type Answer = {
  readonly data?: {
    readonly repository?: { readonly issue?: PlannedIssueNode | null } | null;
  } | null;
};

const parsed = (text: string): Answer | null => {
  try {
    return JSON.parse(text) as Answer;
  } catch {
    return null;
  }
};

const readPlannedIssue = (repo: Repo, n: number, where: string): PlannedIssueNode => {
  const result = gh(
    [
      "api",
      "graphql",
      "-F",
      `owner=${repo.owner}`,
      "-F",
      `name=${repo.name}`,
      "-F",
      `n=${n}`,
      "-f",
      `query=${PLANNED_ISSUE_QUERY}`,
    ],
    where,
  );
  const answer = result.code === 0 ? parsed(result.stdout) : null;
  if (answer === null) {
    throw new Failure(`cannot read issue #${n} in ${repo.full}`);
  }
  const issue = answer.data?.repository?.issue ?? null;
  if (issue === null) {
    throw new Failure("no such issue");
  }
  return issue;
};

const roadmapRead = (ref: string): string => {
  const shown = run(["git", "rev-parse", "--show-toplevel"]);
  if (shown.code !== 0) {
    throw new Failure("not inside a git work tree");
  }
  const top = shown.stdout.trim();
  const found: string[] = [];
  if (ref !== "") {
    const unreadable = new Failure(`git cannot read the ref: ${ref}`);
    if (
      ref.startsWith("-") ||
      run(["git", "-C", top, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).code !== 0
    ) {
      throw unreadable;
    }
    const tree = run(["git", "-C", top, "ls-tree", ref, "--", ...ROADMAP_PATHS]);
    if (tree.code !== 0) {
      throw unreadable;
    }
    for (const record of tree.stdout.split("\n")) {
      const tab = record.indexOf("\t");
      const meta = tab === -1 ? record : record.slice(0, tab);
      const path = tab === -1 ? "" : record.slice(tab + 1);
      if (meta.split(" ")[1] === "blob") {
        found.push(path.replace(/^"+|"+$/gu, ""));
      }
    }
  } else {
    for (const dir of ["", "doc", "docs"]) {
      let names: readonly string[];
      try {
        names = readdirSync(join(top, dir));
      } catch {
        continue;
      }
      for (const name of names) {
        const path = dir === "" ? name : `${dir}/${name}`;
        if (ROADMAP_PATHS.includes(path) && isFile(join(top, path))) {
          found.push(path);
        }
      }
    }
  }
  const files = roadmapFiles(found);
  if (files.path === null) {
    return line({ ok: false, files: files.files, path: null, entries: [], reasons: files.reasons });
  }
  let text: string;
  if (ref !== "") {
    const shownFile = run(["git", "-C", top, "show", `${ref}:${files.path}`]);
    if (shownFile.code !== 0) {
      throw new Failure(`git cannot read ${files.path} at ${ref}`);
    }
    text = shownFile.stdout;
  } else {
    text = readFileSync(join(top, files.path), "utf8");
  }
  const parsedRoadmap = roadmapParse(text);
  return line({
    ok: parsedRoadmap.reasons.length === 0,
    files: files.files,
    path: files.path,
    entries: parsedRoadmap.entries,
    reasons: parsedRoadmap.reasons,
  });
};

type StartFacts = {
  readonly main: string;
  readonly repo: string;
  readonly url: string;
  readonly defaultBranch: string;
  readonly gh: string;
};

const UNREADABLE_VIEW = "cannot read the repository: unreadable output from gh repo view";

const jsonField = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)[key]
    : undefined;

const stringAt = (value: unknown, key: string): string => {
  const found = jsonField(value, key);
  if (typeof found !== "string") {
    throw new Failure(UNREADABLE_VIEW);
  }
  return found;
};

const startFacts = (): StartFacts => {
  const main = located();
  if (run(["git", "-C", main, "remote", "get-url", "origin"]).code !== 0) {
    stop("no-origin", "the clone has no remote named origin");
  }
  const version = run(["gh", "--version"]);
  if (version.code === 127) {
    stop("gh", "gh is not installed");
  }
  const gh = requiredGh(version.stdout);
  if (gh.kind === "old") {
    return stop("gh", gh.message);
  }
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    stop("gh-auth", `gh is not logged in: ${splitLines(auth.stderr.trim()).at(-1) ?? ""}`);
  }
  const viewed = run([
    "gh",
    "repo",
    "view",
    "--json",
    "nameWithOwner,url,hasIssuesEnabled,defaultBranchRef",
  ]);
  if (viewed.code !== 0) {
    throw new Failure(`cannot read the repository: ${viewed.stderr.trim()}`);
  }
  let view: unknown;
  try {
    view = JSON.parse(viewed.stdout);
  } catch {
    throw new Failure(UNREADABLE_VIEW);
  }
  const repo = stringAt(view, "nameWithOwner");
  if (jsonField(view, "hasIssuesEnabled") !== true) {
    stop("issues-off", `issues are turned off in ${repo}`);
  }
  return {
    main,
    repo,
    url: stringAt(view, "url"),
    defaultBranch: stringAt(jsonField(view, "defaultBranchRef"), "name"),
    gh: gh.version,
  };
};

type Mode = "planned-issue" | "lint" | "roadmap" | "start";

type Options = {
  readonly mode: Mode;
  readonly repo: string;
  readonly number: string;
  readonly file: string;
  readonly ref: string;
};

const parseArgs = (args: readonly string[]): Options => {
  let mode: Mode = "planned-issue";
  let repo = "";
  let number = "";
  let file = "";
  let ref = "";
  let i = 0;
  const need = (count: number): void => {
    if (args.length - i < count) {
      throw new UsageError("");
    }
  };
  while (i < args.length) {
    const arg = args[i] ?? "";
    if (arg === "-R" || arg === "--repo") {
      need(2);
      repo = args[i + 1] ?? "";
      i += 2;
    } else if (arg === "--lint") {
      need(2);
      mode = "lint";
      file = args[i + 1] ?? "";
      i += 2;
    } else if (arg === "--roadmap") {
      mode = "roadmap";
      i += 1;
      const next = args[i];
      if (next !== undefined && !next.startsWith("-")) {
        ref = next;
        i += 1;
      }
    } else if (arg === "--start") {
      mode = "start";
      i += 1;
    } else if (arg === "-h" || arg === "--help") {
      throw new UsageError("");
    } else if (arg.length > 1 && arg.startsWith("-")) {
      throw new Failure(`unknown option: ${arg}`);
    } else {
      if (number !== "") {
        throw new Failure("one planned issue at a time");
      }
      number = arg;
      i += 1;
    }
  }
  return { mode, repo, number, file, ref };
};

const readBody = (file: string): string =>
  file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8");

const main = (args: readonly string[]): string => {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    return USAGE;
  }
  const o = parseArgs(args);
  if (o.mode !== "planned-issue" && o.number !== "") {
    throw new Failure(`--${o.mode} takes no issue number`);
  }
  switch (o.mode) {
    case "lint":
      if (o.file !== "-" && !isFile(o.file)) {
        throw new Failure(`no such file: ${o.file}`);
      }
      return line(lint(readBody(o.file)));
    case "roadmap":
      return roadmapRead(o.ref);
    case "start":
      return statusLine({ status: "ok", ...startFacts() });
    case "planned-issue": {
      if (o.number === "") {
        throw new UsageError("");
      }
      if (!DIGITS.test(o.number)) {
        throw new Failure(`the planned issue must be a number: ${o.number}`);
      }
      const where = process.cwd();
      const repo = o.repo === "" ? repoIn(where) : repoOf(o.repo);
      return line(plannedIssueView(readPlannedIssue(repo, Number(o.number), where)));
    }
  }
};

entry(import.meta.url, "planned-issue", USAGE, main);
