import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { run, type RunResult } from "./command.ts";
import { fetchBranch } from "./fetch.ts";
import { requiredGh } from "./pure/gh-version.ts";
import { splitLines } from "./pure/text.ts";
import { Failure, UsageError, entry, statusLine, stop } from "./status.ts";
import { located } from "./worktrees.ts";
import {
  type Broken,
  type LintResult,
  type RoadmapLine,
  approvedDesign,
  fromOf,
  isDocument,
  lint,
  decisionCounts,
  orderOf,
  parentLint,
  parseBody,
  roadmapOf,
  withOrder,
  withSections,
} from "./pure/issue-body.ts";
import {
  type BlockerNode,
  type Graph,
  type IssueView,
  type Next,
  type ParentNode,
  type Project,
  type PullRequest,
  type ProjectPr,
  type PullRequestNode,
  type Stand,
  baseBranch,
  isProjectNode,
  issueRecords,
  nextStep,
  orderGraph,
  orderList,
  projectCycle,
  projectView,
  pullRequestsByIssue,
  runOrder,
  shown,
  waitsOnEntry,
  breakageView,
} from "./pure/project-view.ts";
import { type Premises, holdsName, premises, symbolKey } from "./pure/premises.ts";
import { ROADMAP_PATHS, roadmapFiles, roadmapParse } from "./pure/roadmap-file.ts";
import { splitLint, splitParent } from "./pure/split-file.ts";

const USAGE = `usage: project.sh [-R <owner/repo>] <parent> [--express]   the whole project, as JSON
       project.sh [-R <owner/repo>] <parent> --order       the run order, and the ## Order list to write, as JSON
       project.sh [-R <owner/repo>] <parent> --next [--express]
                                                           what to run next on the project, as JSON
       project.sh [-R <owner/repo>] <parent> --check <n> [<n>...]
                                                           whether each sub-issue can be implemented from its body now,
                                                           one JSON object per line
       project.sh [-R <owner/repo>] <parent> --order-body  the parent body with its ## Order list replaced, as text
       project.sh [-R <owner/repo>] <parent> --parent-body <file>
                                                           the parent body with everything from ## Goal on replaced by
                                                           <file>, as text
       project.sh [-R <owner/repo>] <parent> --split-parent <file>
                                                           the parent body that filing the split in <file> writes,
                                                           as text
       project.sh [-R <owner/repo>] <parent> --design <n>  the approved design of sub-issue <n>, as Markdown text
       project.sh --lint <file|->                          lint one sub-issue body, read from a file or standard input
       project.sh --parent-lint <file|->                   lint one parent body, read from a file or standard input
       project.sh --split-lint <file|->                    lint one split, read from a file or standard input
       project.sh --roadmap [<ref>]                        check the roadmap file, in the work tree or at <ref>, as JSON
       project.sh --start                                  check the clone, gh and the repository, and print the facts
                                                           the pj skills keep, as JSON
  -R <owner/repo>   read another repository (default: the repository of the current directory)
  --express         walk the run order in express mode (state.md, When an issue is workable): an issue on an open
                    or contradictory decision, and every issue that waits on one, is held instead of stopping the
                    walk. It goes only with <parent> and --next, and dies with "project: --express goes only with
                    <parent> and --next" beside any other mode
Nothing writes to GitHub. Every mode that reads a parent dies with "project: #<P> has no From: line" when its body
        has none. Every one but --parent-body and --split-parent reads an open issue the parent is blocked by as a
        wait, and dies with "project: #<P> is blocked by #<X>, a sub-issue of #<Y>" when that issue is a sub-issue
        of a project, and
        with "project: #<P> is blocked by #<X>, which is no project" when it carries the project label but no From: line.
        A closed one is read by its state and stateReason only. --order checks the same of every open project its walk
        reaches.
<parent> reads the parent and its sub-issues in one GraphQL query, the pull requests into the base branch in one
        gh pr list, and the branches of this project and the projects it waits on in one more query, and prints
        {"parent": {...}, "issues": [{...}...]}.
parent fields, in project.sh <parent>
  number, title, state, stateReason, updatedAt   as GitHub gives them
  url             the issue's GitHub URL, here, on each issue and on each waitsOn entry: read a link from it, never
                  build one
  labels          the names of its labels
  base            pj/<number>, the base branch
  from            the branch the From: line names
  baseExists      true once the base branch is on origin
  merged          whether the project is merged (state.md, When a project is merged)
  projectPr       {"url","number","mergeable"}, the open pull request from base into from, or null. mergeable is
                  MERGEABLE, CONFLICTING or UNKNOWN, as GitHub gives it. Read for this project only
  waitsOn         [{"number","title","url","state","stateReason","project","base","merged"}...], the issues the
                  parent is blocked by. project: it carries the project label. base: pj/<number> for a project, else
                  null. merged: for an open project as for the parent, for any other issue whether it is closed as
                  completed
  waitedOnBy      the numbers of the issues the parent blocks that carry the project label
  startable       true when the parent is OPEN, has no sub-issue, and every entry of waitsOn is merged
  order           the numbers under ## Order, as written
  orderCheck      {"ok","unknown","duplicate","early":[{"number","blocker"}...],"missing"}. ok is false when the list
                  names a number that is no sub-issue (unknown), one twice (duplicate), or an open issue before an
                  open blocker of the same project (early). missing, the open sub-issues it leaves out, does not
                  make it false
  runOrder        the issues to run, in the order to run them (state.md, When an issue is workable)
  stopAt          {"number","why"}, the issue runOrder stops at and why, or null
  waiting         the open issues of order after stopAt
  held            [{"number","why","on"}...], with --express the issues the walk passed over, in order: why is
                  decisions or contradictory for an issue on its own decision, else behind; on: its open blockers
                  already held. [] without --express
  roadmap        {"path","entry","task","tasks","onBase"}, from the Roadmap: line, or null when there is none or it
                  holds no backticked roadmap path. tasks: the sub-issues, open or closed as completed, whose
                  designPaths hold path. task: that number when tasks holds exactly one, else null. onBase: null
                  until the base branch exists, then whether an entry with the line's heading stands in path on
                  origin/<base>
  breakage        [{"issue","check","closedBy","state"}...], one per ### Left broken check of an issue open or closed
                  as completed. closedBy: the other such issues that hold the breaker in their transitive blockedBy
                  and the check in their acceptance criteria. state: unclosed with no closer, else planned while
                  the breaker is open, else closed when a closer is closed, else open
  lint            what --parent-lint prints for its body
  decisions       {"total","settled","open","contradictory","byModel","overturned"}, its ### D<n>. entries by the
                  boxes checked. byModel: the one ticked box is the (recommended) (by model) option. overturned: the
                  one ticked box is another option while the (by model) one stands unticked
  modelDecisions  [{"number","question","option","overturned"}...], each decision with (by model) on its
                  (recommended) option, standing or overturned. question: the heading after D<n>. option: that
                  option line without its box and without (by model)
issue fields, in project.sh <parent>
  number, title, url, state, stateReason, updatedAt, labels   as on the parent
  wantedTitle     the title with its decision count, closed issues included
  blockedBy       [{"number","state","parent"}...], parent the blocker's parent issue number or null
  blocking        the numbers of the issues it blocks
  pr              {"number","state","isDraft","url"} or null, state OPEN or MERGED: the pull request into the base
                  branch whose head reads Implements #<n>. An open one wins over a merged one, the lower number
                  within a state, and one closed without a merge never counts
  stub            true when ## Design reads To be drawn.
  designPaths     the paths of the file list that opens ## Design
  leftBroken      the checks its ### Left broken names
  decisions       as on the parent
  lint            {"ok","reasons"}, what --lint prints for its body
  workable        whether the issue is workable (state.md, When an issue is workable)
--order prints {"order": [issue objects without workable], "list": [numbers]}. order is the open sub-issues, each
        open blocker of the same parent before what it blocks; among the issues free to go next, the one written
        earlier under ## Order, then the one more open issues wait on, directly or not, then the lower number. list is
        what to write under ## Order: the sub-issues closed as completed, where the list has them and then by number,
        then order. It follows the open projects of waitsOn from project to project and dies with
        "project: the projects have a cycle: #12 waits on #15 waits on #12" when they wait on each other.
--next reads only. It prints {"next","why","issues","url","fingerprint","held"}: the step to run (split, doctor,
        issue, project-pr, user or done), why, the issues it names, a fingerprint of the state, and held as on the
        parent.
--check runs inside a work tree of a clone of the repository, from any directory in it. The parent comes before
        --check. It reads GitHub and fetches once whatever the count: the branch the base was made from, and the base
        branch once it exists, moving local refs and nothing else. It dies before printing anything when a number is
        no sub-issue. It prints one object per number, one per line, in the order given:
        {"number","base","from","baseExists","ok","lint":{"ok","reasons":[{"code","fix"}...]},
        "premises":{"mode","excusers","failures"},"breakage":{"unclosed"},"roadmap":{"several-tasks"}}.
        lint is issues[].lint plus no-symbols. premises.mode is full, early or none: none while the base branch does
        not exist and an entry of waitsOn is not merged, while an open blocker is outside the project, or while an
        open issue in the transitive blockedBy is a stub. excusers: the open blockers the check read. failures:
        [{"path","symbol","why"}...], symbol only when one is missing, why "symbol not found" for a has: name missing
        at the ref. breakage.unclosed: the unclosed [{"issue","check"}...] of the whole project. roadmap.several-tasks:
        parent.roadmap.tasks when it holds more than one and this issue is among them, else empty. ok: the lint is
        clear, no premise failed, nothing is unclosed and several-tasks is empty.
--order-body prints the parent body as GitHub has it now, with the CR removed and the lines under ## Order replaced
        by the list --order writes, one 1. #<n> per line framed by blank lines. A body with no ## Order gets the
        heading and the list before its first ## heading outside a code fence, or at the end. It dies like --order on
        a cycle.
--parent-body reads the parent only. It prints the lines above the parent's first ## Goal outside a code fence, then
        <file> without its leading and trailing blank lines. It dies with "project: the parent body has no ## Goal
        heading" or "project: <file> does not start at ## Goal".
--split-parent reads the parent only and writes nothing. It puts the split's ## Parent fence in place of the sections
        from ## Goal on, or keeps them when it reads unchanged, and adds the split's decisions, boxes kept, under
        ## Decisions: in place of None., or after the parent's own. It dies with "project: no such file: <file>" or
        "project: the split's D<n> is not above the parent's highest, D<m>" (D0 when the parent has none).
--design reads the parent's query only and writes nothing. It prints, one blank line between the parts:
        1. # Issue #<n>: <title> without its decision count, then the body from ## Goal on, each decision cut to its
           ### D<k>. line, its checked option with the lines under it, and its Decided: line
        2. # Parent #<P>: <title>, then the parent's ## Design section
        3. per project in waitsOn, by number, # Waited-on project #<Q>: <title>, then its ## Design
        4. # Left broken on the base branch, then - <check> (left by #<j>) per breakage entry open and not closed by
           <n>, or None.
        It dies when <n> is no sub-issue of the parent, or when a decision of <n> is open or contradictory.
--lint, --parent-lint and --split-lint touch neither GitHub nor git and always exit 0. Fix the text by each
        reason's fix until ok is true.
        --lint         {"ok","reasons":[{"code","fix"}...],"decisions":{"total","settled","open","contradictory",
                       "byModel","overturned"}}
        --parent-lint  {"ok","reasons":[{"code","fix"}...]}
        --split-lint   {"ok","reasons":[{"code","fix"}...],"outcome"}, outcome tasks, decide, wait or no, null
                       while a reason stands
--roadmap runs inside a work tree, reads no parent and touches no GitHub, and always exits 0 on a readable roadmap,
        printing {"ok","files","path","entries":[{"heading","start","end"}...],"reasons":[{"code","fix","line",
        "heading"}...]}, line and heading where the code has them. path is set when exactly one roadmap file exists;
        start and end are 1-based lines. Without <ref> it reads the work tree, with one git ls-tree and git show. It
        dies outside a work tree and on a ref git cannot read.
--start runs anywhere in the clone and reads no parent. It prints {"status": "ok", "main", "repo", "url",
        "defaultBranch", "currentBranch", "gh"}: main the first worktree of git worktree list, repo owner/name,
        currentBranch null on a detached HEAD, gh the version of gh. Or {"status": "stop", "reason", "message"} at the
        first check that fails, reason not-a-repo, no-origin (no remote origin), gh (missing or older than 2.99.0),
        gh-auth or issues-off. It exits 0 on both, and 1 when gh repo view fails.

Files. Lines inside a code fence are no heading and no entry.
sub-issue body, for --lint
  ## Goal
  ## Design
  - \`<path>\` (added): <text>        or (changed), (changed; has: <name>, <name>), (deleted)
  ### Left broken                    optional
  - \`<check>\`: <why it fails until the project closes it>
  ## Acceptance criteria
  - <criterion with a backticked command, test name, file or symbol>
  ## Decisions
  None.                              or the decisions below
  ## Out of scope
  To be drawn.                       alone under ## Design marks a stub
parent body, for --parent-lint
  From: \`<branch>\`
  Roadmap: \`<path>\` <heading>        optional
  ## Order                           optional
  1. #<n>
  ## Goal
  ## Design
  ## Decisions
  ## Out of scope
a decision, under ## Decisions
  ### D<n>. <question>
  Only you know: <what only the human knows>
  Try it: <what would be built for each option>   optional, on a question about how something looks or feels; 3 options at most then
  - [ ] <option> (recommended)       2 to 4 options, one recommended, a human ticks one
    <why>
  - [ ] <option>
    <why>
  - [x] <option> (recommended) (by model)
                                     instead, on a decision the model settles; a human overturns it by ticking another
split, for --split-lint
  ## Tasks
  ### T1. <title>                    or None.
  After: none                        or After: T<k>, T<m>
  Reason: whole                      the only task; or Reason: whole: <why>
  Reason: decision: <why>            each of two or more; or risk: <why>, parallel: <why>
  ## Parent
  unchanged                          or one \`\`\`\`markdown fence holding the parent from ## Goal
  ## Edges
  - add #<n>: <why>                  or - remove #<n>: <why>, or None.
  ## Roadmap
  ## Decisions
  None.                              or decisions, each unticked or ticked (by model)
roadmap file, for --roadmap: one of ${ROADMAP_PATHS.join(", ")}
  # <title>                          optional, once, above the first entry
  ## <heading>                       one per entry, each heading once
`;

const PARENT_QUERY = `
query($owner: String!, $name: String!, $n: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $n) {
      number url title state stateReason updatedAt body
      labels(first: 50) { nodes { name } }
      blockedBy(first: 50) { nodes { number url title state stateReason body labels(first: 50) { nodes { name } } parent { number labels(first: 50) { nodes { name } } } } }
      blocking(first: 50) { nodes { number labels(first: 50) { nodes { name } } } }
      subIssues(first: 100) {
        totalCount
        nodes {
          number url title state stateReason updatedAt body
          labels(first: 50) { nodes { name } }
          blockedBy(first: 50) { nodes { number state parent { number } } }
          blocking(first: 50) { nodes { number } }
        }
      }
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

type Data<T> = { readonly data?: { readonly repository?: T | null } | null };

const parsed = <T>(text: string): T | null => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

type Loaded = {
  readonly repo: Repo;
  readonly where: string;
  readonly parent: ParentNode;
  readonly base: string;
  readonly from: string;
  readonly roadmap: RoadmapLine | null;
};

const load = (repo: Repo, n: number, where: string): Loaded => {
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
      `query=${PARENT_QUERY}`,
    ],
    where,
  );
  const data =
    result.code === 0 ? parsed<Data<{ readonly issue?: ParentNode | null }>>(result.stdout) : null;
  if (data === null) {
    throw new Failure(`cannot read issue #${n} in ${repo.full}`);
  }
  const parent = data.data?.repository?.issue ?? null;
  if (parent === null) {
    throw new Failure("no such issue");
  }
  if (parent.subIssues.totalCount > parent.subIssues.nodes.length) {
    throw new Failure("more than 100 sub-issues. this script reads the first 100 only");
  }
  const from = fromOf(parent.body);
  if (from === null) {
    throw new Failure(`#${parent.number} has no From: line`);
  }
  return {
    repo,
    where,
    parent,
    base: baseBranch(parent.number),
    from,
    roadmap: roadmapOf(parent.body),
  };
};

type Graphql = Readonly<Record<string, unknown>>;

const graphql = (
  loaded: Loaded,
  fields: string,
  ints: ReadonlyMap<string, number>,
  strs: ReadonlyMap<string, string>,
  what: string,
): Graphql => {
  const decls = [
    "$owner: String!",
    "$name: String!",
    ...[...ints.keys()].map((k) => `$${k}: Int!`),
    ...[...strs.keys()].map((k) => `$${k}: String!`),
  ];
  const result = gh(
    [
      "api",
      "graphql",
      "-f",
      `owner=${loaded.repo.owner}`,
      "-f",
      `name=${loaded.repo.name}`,
      ...[...ints].flatMap(([k, v]) => ["-F", `${k}=${v}`]),
      ...[...strs].flatMap(([k, v]) => ["-f", `${k}=${v}`]),
      "-f",
      `query=query(${decls.join(", ")}) { repository(owner: $owner, name: $name) { ${fields} } }`,
    ],
    loaded.where,
  );
  if (result.code !== 0) {
    throw new Failure(`cannot ${what}: ${result.stderr.trim()}`);
  }
  return parsed<Data<Graphql>>(result.stdout)?.data?.repository ?? {};
};

const waitsOnOf = (
  number: number,
  blockers: readonly BlockerNode[],
): ReadonlyMap<number, BlockerNode> => {
  const out = new Map<number, BlockerNode>();
  for (const blocker of blockers) {
    if (blocker.number === number) {
      continue;
    }
    if (blocker.state !== "CLOSED") {
      const parent = blocker.parent ?? null;
      if (parent?.labels !== undefined && isProjectNode({ labels: parent.labels })) {
        throw new Failure(
          `#${number} is blocked by #${blocker.number}, a sub-issue of #${parent.number}`,
        );
      }
      if (isProjectNode(blocker) && fromOf(blocker.body) === null) {
        throw new Failure(`#${number} is blocked by #${blocker.number}, which is no project`);
      }
    }
    out.set(blocker.number, blocker);
  }
  return out;
};

const sortedDeps = (deps: ReadonlyMap<number, BlockerNode>): readonly BlockerNode[] =>
  [...deps.keys()]
    .toSorted((a, b) => a - b)
    .flatMap((k) => {
      const dep = deps.get(k);
      return dep === undefined ? [] : [dep];
    });

const graphOf = (loaded: Loaded): Graph =>
  orderGraph(issueRecords(loaded.parent.subIssues.nodes), orderOf(loaded.parent.body));

const pullRequests = (loaded: Loaded): ReadonlyMap<number, PullRequest> => {
  const base = loaded.base;
  const result = gh(
    [
      "pr",
      "list",
      "-R",
      loaded.repo.full,
      "--base",
      base,
      "--state",
      "all",
      "--limit",
      "500",
      "--json",
      "number,state,isDraft,url,body",
    ],
    loaded.where,
  );
  if (result.code !== 0) {
    throw new Failure(
      `cannot list the pull requests into ${base} in ${loaded.repo.full}: ${result.stderr.trim()}`,
    );
  }
  return pullRequestsByIssue(parsed<readonly PullRequestNode[]>(result.stdout) ?? []);
};

type Field = { readonly totalCount?: number; readonly nodes?: readonly unknown[] } | null;

const fieldOf = (r: Graphql, key: string): Field => (r[key] ?? null) as Field;

const stand = (r: Graphql, k: string): Stand => {
  const ref = r[`r${k}`] as { readonly compare?: { readonly status?: string } | null } | null;
  const status = ref?.compare?.status;
  return {
    exists: ref !== null && ref !== undefined,
    reached:
      (fieldOf(r, `m${k}`)?.totalCount ?? 0) > 0 || status === "AHEAD" || status === "IDENTICAL",
  };
};

type DepBranch = { readonly number: number; readonly base: string; readonly from: string };

const branches = (
  loaded: Loaded,
  deps: readonly DepBranch[],
): {
  readonly own: Stand & { readonly openPr: ProjectPr | null; readonly roadmapText: string | null };
  readonly deps: ReadonlyMap<number, Stand & { readonly states: readonly string[] }>;
} => {
  const fields: string[] = [];
  const strs = new Map<string, string>();
  const ints = new Map<string, number>();
  const refFields = (k: string, b: string, f: string, openPr: boolean): void => {
    strs.set(`q${k}`, `refs/heads/${b}`);
    strs.set(`b${k}`, b);
    strs.set(`f${k}`, f);
    fields.push(`r${k}: ref(qualifiedName: $q${k}) { compare(headRef: $f${k}) { status } }`);
    fields.push(
      `m${k}: pullRequests(headRefName: $b${k}, baseRefName: $f${k}, states: [MERGED], first: 1) { totalCount }`,
    );
    if (openPr) {
      fields.push(
        `p${k}: pullRequests(headRefName: $b${k}, baseRefName: $f${k}, states: [OPEN], first: 1) { nodes { url number mergeable } }`,
      );
    }
  };
  refFields("o", loaded.base, loaded.from, true);
  if (loaded.roadmap !== null) {
    strs.set("roadmapAt", `${loaded.base}:${loaded.roadmap.path}`);
    fields.push("roadmapBlob: object(expression: $roadmapAt) { ... on Blob { text } }");
  }
  for (const [k, dep] of deps.entries()) {
    ints.set(`n${k}`, dep.number);
    fields.push(
      `d${k}: issue(number: $n${k}) { subIssues(first: 100) { totalCount nodes { state } } }`,
    );
    refFields(String(k), dep.base, dep.from, false);
  }
  const r = graphql(loaded, fields.join(" "), ints, strs, "read the branches of the projects");
  const out = new Map<number, Stand & { readonly states: readonly string[] }>();
  for (const [k, dep] of deps.entries()) {
    const subs = (r[`d${k}`] as { readonly subIssues?: Field } | null)?.subIssues ?? null;
    const nodes = (subs?.nodes ?? []) as readonly { readonly state: string }[];
    if ((subs?.totalCount ?? 0) > nodes.length) {
      throw new Failure(
        `#${dep.number} has more than 100 sub-issues. this script reads the first 100 only`,
      );
    }
    out.set(dep.number, { ...stand(r, String(k)), states: nodes.map((s) => s.state) });
  }
  const openPrs = (fieldOf(r, "po")?.nodes ?? []) as readonly ProjectPr[];
  const blob = r["roadmapBlob"] as { readonly text?: string | null } | null | undefined;
  return {
    own: { ...stand(r, "o"), openPr: openPrs[0] ?? null, roadmapText: blob?.text ?? null },
    deps: out,
  };
};

type Viewed = {
  readonly view: Project;
  readonly graph: Graph;
  readonly baseExists: boolean;
  readonly waitsOnMerged: boolean;
};

const viewOf = (loaded: Loaded, express: boolean): Viewed => {
  const graph = graphOf(loaded);
  const depList = sortedDeps(waitsOnOf(loaded.parent.number, loaded.parent.blockedBy.nodes));
  const prs = pullRequests(loaded);
  const openDeps = depList.flatMap((d) => {
    const from = d.state === "OPEN" && isProjectNode(d) ? fromOf(d.body) : null;
    return from === null ? [] : [{ number: d.number, base: baseBranch(d.number), from }];
  });
  const stood = branches(loaded, openDeps);
  const waitsOn = depList.map((d) => {
    const st = stood.deps.get(d.number);
    return waitsOnEntry(d, st?.states ?? [], st?.reached ?? false);
  });
  const view = projectView({
    parent: loaded.parent,
    from: loaded.from,
    roadmap: loaded.roadmap,
    graph,
    prs,
    own: stood.own,
    waitsOn,
    express,
  });
  return {
    view,
    graph,
    baseExists: stood.own.exists,
    waitsOnMerged: waitsOn.every((d) => d.merged),
  };
};

export type OrderResult =
  | {
      readonly kind: "order";
      readonly order: readonly Omit<IssueView, "workable">[];
      readonly list: readonly number[];
      readonly body: string;
    }
  | { readonly kind: "cycle"; readonly message: string };

const projectDeps = (loaded: Loaded): ReadonlyMap<number, readonly number[]> => {
  const deps = new Map<number, readonly number[]>();
  const todo: number[] = [];
  const record = (n: number, blockers: readonly BlockerNode[]): void => {
    const found = waitsOnOf(n, blockers);
    deps.set(n, [...found.keys()]);
    todo.push(
      ...[...found.values()]
        .filter((b) => b.state === "OPEN" && isProjectNode(b))
        .map((b) => b.number),
    );
  };
  record(loaded.parent.number, loaded.parent.blockedBy.nodes);
  for (let n = todo.shift(); n !== undefined; n = todo.shift()) {
    if (deps.has(n)) {
      continue;
    }
    const r = graphql(
      loaded,
      "p: issue(number: $n) { blockedBy(first: 50) { nodes { number title state stateReason body labels(first: 50) { nodes { name } } parent { number labels(first: 50) { nodes { name } } } } } }",
      new Map([["n", n]]),
      new Map(),
      `read project #${n}`,
    );
    const p = r["p"] as { readonly blockedBy?: { readonly nodes?: readonly BlockerNode[] } } | null;
    record(n, p?.blockedBy?.nodes ?? []);
  }
  return deps;
};

const orderFor = (loaded: Loaded): OrderResult => {
  const graph = graphOf(loaded);
  waitsOnOf(loaded.parent.number, loaded.parent.blockedBy.nodes);
  const prs = pullRequests(loaded);
  const { result, cycle } = runOrder(graph);
  if (cycle.length > 0) {
    return {
      kind: "cycle",
      message: `the blocked-by relationships have a cycle: ${cycle.map((n) => `#${n}`).join(" blocked by ")}`,
    };
  }
  const projects = projectCycle(loaded.parent.number, projectDeps(loaded));
  if (projects.length > 0) {
    return {
      kind: "cycle",
      message: `the projects have a cycle: ${projects.map((n) => `#${n}`).join(" waits on ")}`,
    };
  }
  const list = orderList(graph, result);
  return {
    kind: "order",
    order: result.flatMap((n) => {
      const record = graph.byNumber.get(n);
      return record === undefined ? [] : [shown(record, prs.get(n) ?? null)];
    }),
    list,
    body: withOrder(loaded.parent.body, list),
  };
};

const designFor = (loaded: Loaded, n: number): string => {
  const graph = graphOf(loaded);
  const deps = sortedDeps(waitsOnOf(loaded.parent.number, loaded.parent.blockedBy.nodes)).filter(
    isProjectNode,
  );
  const record = graph.byNumber.get(n);
  if (record === undefined) {
    throw new Failure(`#${n} is not a sub-issue of #${loaded.parent.number}`);
  }
  const counts = record.decisions;
  if (counts.open > 0 || counts.contradictory > 0) {
    throw new Failure(
      `#${n} has decisions not settled: ${counts.open} open, ${counts.contradictory} contradictory`,
    );
  }
  return approvedDesign(
    { number: n, title: record.title, body: record.body },
    { number: loaded.parent.number, title: loaded.parent.title, body: loaded.parent.body },
    deps.map((d) => ({ number: d.number, title: d.title, body: d.body })),
    breakageView(graph)
      .filter((b) => b.state === "open" && !b.closedBy.includes(n))
      .map((b) => ({ check: b.check, issue: b.issue })),
  );
};

const gitAt = (top: string, args: readonly string[]): RunResult =>
  run(["git", ...args], { cwd: top });

export type IssueCheck = {
  readonly number: number;
  readonly base: string;
  readonly from: string;
  readonly baseExists: boolean;
  readonly ok: boolean;
  readonly lint: LintResult;
  readonly premises: Premises;
  readonly breakage: { readonly unclosed: readonly Broken[] };
  readonly roadmap: { readonly "several-tasks": readonly number[] };
};

const checkFor = (loaded: Loaded, numbers: readonly number[]): readonly IssueCheck[] => {
  const top = gitAt(loaded.where, ["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) {
    throw new Failure(
      `--check runs inside a work tree of a clone of ${loaded.repo.owner}/${loaded.repo.name}`,
    );
  }
  const viewed = viewOf(loaded, false);
  const where = top.stdout.trim();
  const { graph } = viewed;
  for (const n of numbers) {
    if (!graph.byNumber.has(n)) {
      throw new Failure(`#${n} is not a sub-issue of #${loaded.parent.number}`);
    }
  }
  const { base, from } = loaded;
  for (const branch of [from, ...(viewed.baseExists ? [base] : [])]) {
    const fetched = fetchBranch(where, branch);
    if (fetched.code !== 0) {
      throw new Failure(`cannot fetch ${branch} from origin: ${fetched.stderr.trim()}`);
    }
  }
  const ref = `origin/${viewed.baseExists ? base : from}`;
  const unclosed = breakageView(graph)
    .filter((b) => b.state === "unclosed")
    .map((b) => ({ issue: b.issue, check: b.check }));
  const rv = viewed.view.parent.roadmap;
  const several = rv !== null && rv.tasks.length > 1 ? rv.tasks : [];
  const show = (path: string): RunResult => gitAt(where, ["show", `${ref}:${path}`]);
  return numbers.flatMap((n): readonly IssueCheck[] => {
    const issue = graph.byNumber.get(n);
    if (issue === undefined) {
      return [];
    }
    const mine = several.includes(n) ? several : [];
    const holding = new Set(
      issue.files
        .filter((f) => f.kind === "changed" && !isDocument(f.path))
        .filter((f) => {
          const shown = show(f.path);
          return shown.code === 0 && holdsName(shown.stdout);
        })
        .map((f) => f.path),
    );
    const checkLint = lint(parseBody(issue.body), holding);
    const exists = new Set(
      issue.files
        .map((f) => f.path)
        .filter((path) => gitAt(where, ["cat-file", "-e", `${ref}:${path}`]).code === 0),
    );
    const found = new Set<string>();
    for (const f of issue.files) {
      if (f.kind !== "changed" || !exists.has(f.path)) {
        continue;
      }
      for (const symbol of f.has) {
        if (gitAt(where, ["grep", "-w", "-F", "-q", symbol, ref, "--", f.path]).code === 0) {
          found.add(symbolKey(f.path, symbol));
        }
      }
    }
    const roadmap = loaded.roadmap;
    const roadmapShown =
      roadmap !== null && issue.files.some((f) => f.kind === "changed" && f.path === roadmap.path)
        ? show(roadmap.path)
        : null;
    const roadmapHeadings =
      roadmapShown !== null && roadmapShown.code === 0
        ? roadmapParse(roadmapShown.stdout).entries.map((e) => e.heading)
        : [];
    const found_ = premises(issue, graph, {
      baseExists: viewed.baseExists,
      waitsOnMerged: viewed.waitsOnMerged,
      exists,
      found,
      roadmap,
      roadmapHeadings,
    });
    return [
      {
        number: n,
        base,
        from,
        baseExists: viewed.baseExists,
        ok:
          checkLint.ok &&
          found_.failures.length === 0 &&
          unclosed.length === 0 &&
          mine.length === 0,
        lint: checkLint,
        premises: found_,
        breakage: { unclosed },
        roadmap: { "several-tasks": mine },
      },
    ];
  });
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

const loadIn = (parent: number, where: string): Loaded => load(repoIn(where), parent, where);

export const readParent = (parent: number, where: string): ParentNode =>
  loadIn(parent, where).parent;

export const readProject = (parent: number, where: string): Project =>
  viewOf(loadIn(parent, where), false).view;

export const readExpressNext = (parent: number, where: string): Next =>
  nextStep(viewOf(loadIn(parent, where), true).view);

export const startableAfter = (
  proj: Project,
  where: string,
): readonly { readonly number: number; readonly title: string }[] =>
  proj.parent.waitedOnBy
    .flatMap((m) => {
      try {
        const q = readProject(m, where);
        return q.parent.startable ? [{ number: m, title: q.parent.title }] : [];
      } catch (error) {
        if (error instanceof Failure) {
          return [];
        }
        throw error;
      }
    })
    .toSorted((a, b) => a.number - b.number);

export const readCheck = (parent: number, n: number, where: string): IssueCheck => {
  const [check] = checkFor(loadIn(parent, where), [n]);
  if (check === undefined) {
    throw new Failure(`#${n} is not a sub-issue of #${parent}`);
  }
  return check;
};

export const readOrder = (parent: number, where: string): OrderResult =>
  orderFor(loadIn(parent, where));

export type StartFacts = {
  readonly main: string;
  readonly repo: string;
  readonly url: string;
  readonly defaultBranch: string;
  readonly currentBranch: string | null;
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

export const startFacts = (): StartFacts => {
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
  const branch = run(["git", "branch", "--show-current"]).stdout.trim();
  return {
    main,
    repo,
    url: stringAt(view, "url"),
    defaultBranch: stringAt(jsonField(view, "defaultBranchRef"), "name"),
    currentBranch: branch === "" ? null : branch,
    gh: gh.version,
  };
};

type Mode =
  | "project"
  | "order"
  | "order-body"
  | "parent-body"
  | "next"
  | "design"
  | "check"
  | "lint"
  | "parent-lint"
  | "split-lint"
  | "split-parent"
  | "roadmap"
  | "start";

type Options = {
  repo: string;
  mode: Mode;
  express: boolean;
  parent: string;
  targets: number[];
  file: string;
  design: string;
  ref: string;
};

const parseArgs = (args: readonly string[]): Options => {
  const o: Options = {
    repo: "",
    mode: "project",
    express: false,
    parent: "",
    targets: [],
    file: "",
    design: "",
    ref: "",
  };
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
      o.repo = args[i + 1] ?? "";
      i += 2;
    } else if (arg === "--order" || arg === "--order-body" || arg === "--next") {
      o.mode = arg === "--order" ? "order" : arg === "--next" ? "next" : "order-body";
      i += 1;
    } else if (arg === "--parent-body" || arg === "--split-parent") {
      need(2);
      o.mode = arg === "--parent-body" ? "parent-body" : "split-parent";
      o.file = args[i + 1] ?? "";
      i += 2;
    } else if (arg === "--design") {
      o.mode = "design";
      o.design = args[i + 1] ?? "";
      if (!DIGITS.test(o.design)) {
        throw new Failure("--design takes one issue number");
      }
      i += 2;
    } else if (arg === "--check") {
      o.mode = "check";
      i += 1;
      while (i < args.length && DIGITS.test(args[i] ?? "")) {
        o.targets.push(Number(args[i]));
        i += 1;
      }
      if (o.targets.length === 0) {
        throw new Failure("--check takes issue numbers");
      }
    } else if (arg === "--lint" || arg === "--parent-lint" || arg === "--split-lint") {
      need(2);
      o.mode = arg === "--lint" ? "lint" : arg === "--parent-lint" ? "parent-lint" : "split-lint";
      o.file = args[i + 1] ?? "";
      i += 2;
    } else if (arg === "--roadmap") {
      o.mode = "roadmap";
      i += 1;
      const next = args[i];
      if (next !== undefined && !next.startsWith("-")) {
        o.ref = next;
        i += 1;
      }
    } else if (arg === "--start") {
      o.mode = "start";
      i += 1;
    } else if (arg === "--express") {
      o.express = true;
      i += 1;
    } else if (arg === "-h" || arg === "--help") {
      throw new UsageError("");
    } else if (arg.length > 1 && arg.startsWith("-")) {
      throw new Failure(`unknown option: ${arg}`);
    } else {
      if (o.parent !== "") {
        throw new Failure("one parent issue at a time");
      }
      o.parent = arg;
      i += 1;
    }
  }
  return o;
};

const readBody = (file: string): string =>
  file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8");

const main = (args: readonly string[]): string => {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    return USAGE;
  }
  const o = parseArgs(args);
  if (o.express && o.mode !== "project" && o.mode !== "next") {
    throw new Failure("--express goes only with <parent> and --next");
  }
  if (o.mode === "lint" || o.mode === "parent-lint" || o.mode === "split-lint") {
    if (o.parent !== "") {
      throw new Failure(`--${o.mode} takes no parent`);
    }
    if (o.file !== "-" && !isFile(o.file)) {
      throw new Failure(`no such file: ${o.file}`);
    }
    const text = readBody(o.file);
    if (o.mode === "split-lint") {
      return line(splitLint(text));
    }
    const body = parseBody(text);
    return o.mode === "lint"
      ? line({ ...lint(body), decisions: decisionCounts(body.decs) })
      : line(parentLint(body));
  }
  if (o.mode === "roadmap") {
    if (o.parent !== "") {
      throw new Failure("--roadmap takes no parent");
    }
    return roadmapRead(o.ref);
  }
  if (o.mode === "start") {
    if (o.parent !== "") {
      throw new Failure("--start takes no parent");
    }
    return statusLine({ status: "ok", ...startFacts() });
  }
  if (o.parent === "") {
    throw new UsageError("");
  }
  if (!DIGITS.test(o.parent)) {
    throw new Failure(`the parent must be an issue number: ${o.parent}`);
  }
  if ((o.mode === "parent-body" || o.mode === "split-parent") && !isFile(o.file)) {
    throw new Failure(`no such file: ${o.file}`);
  }
  const where = process.cwd();
  const repo = o.repo === "" ? repoIn(where) : repoOf(o.repo);
  const loaded = load(repo, Number(o.parent), where);
  switch (o.mode) {
    case "parent-body": {
      const done = withSections(loaded.parent.body, readFileSync(o.file, "utf8"), o.file);
      if (done.kind === "error") {
        throw new Failure(done.message);
      }
      return done.text;
    }
    case "split-parent": {
      const done = splitParent(loaded.parent.body, readFileSync(o.file, "utf8"));
      if (done.kind === "error") {
        throw new Failure(done.message);
      }
      return done.text;
    }
    case "design":
      return designFor(loaded, Number(o.design));
    case "check":
      return checkFor(loaded, o.targets).map(line).join("");
    case "project":
      return line(viewOf(loaded, o.express).view);
    case "next":
      return line(nextStep(viewOf(loaded, o.express).view));
    case "order":
    case "order-body": {
      const order = orderFor(loaded);
      if (order.kind === "cycle") {
        throw new Failure(order.message);
      }
      return o.mode === "order-body" ? order.body : line({ order: order.order, list: order.list });
    }
  }
};

entry(import.meta.url, "project", USAGE, main);
