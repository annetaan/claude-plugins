# The state of a project

This file holds how `project.sh` reads a project, and how it judges when a project is merged, when an issue is ready
and when it is workable, and whether a body still holds against the code. `pj-auto`'s project reviewer reads it first,
its steps the sections they name. The issues and their bodies are in `format.md`, and what the skills
agree on between them is in `between-skills.md`, both next to this file.

## Reading a project

`project.sh` is `<plugin>/scripts/project.sh`. It reads the parent and every sub-issue in one
GraphQL query, the pull requests into the base branch in one `gh pr list`, and where the branches of this project and the
projects it waits on stand in one more GraphQL query. `--order` also reads one query per
open project it follows through `waitsOn`, and stops at a closed one, which waits on nothing. `--design` reads the parent and its sub-issues in the one GraphQL query, and
neither the pull requests nor the branches. It writes nothing to GitHub. **It is the only parser of a sub-issue body, of
a parent body and its `From:` and `Roadmap:` lines, of a pull request's head and of the roadmap file.** Every skill and the issue writer go through it. Pass `-R <owner/repo>` to read a repository other than the current one.

Every mode that reads a parent fails with `project: #<P> has no From: line` when the parent body has none. It also
fails with `project: #<P> is blocked by #<X>, which is no project` when an open issue the parent is blocked by has no
`project` label or no `From:` line. A closed one is taken as it is, read by its `state` and `stateReason` only.
`--order` checks the same of every open project its walk reaches. `--design` checks both the `From:` line and the
open issues the parent is blocked by. `--parent-body` and `--split-parent` check the `From:` line but not the issues the parent is blocked by, because they stop right after the parent is read. `--lint`, `--parent-lint`, `--split-lint`, `--roadmap` and `--start` read no parent.

```bash
project.sh <P>               # the whole project, as JSON
project.sh <P> --order       # the run order, and the ## Order list to write
project.sh <P> --order-body  # the parent body with its ## Order list replaced, as text
project.sh <P> --parent-body <file>   # the parent body with everything from ## Goal on replaced by the file, as text
project.sh <P> --split-parent <file>   # the parent body that filing the split in the file writes, as text
project.sh <P> --design <n>  # the approved design of sub-issue <n>, as Markdown text
project.sh <P> --next        # what to run next on the project, and a fingerprint (see What comes next)
project.sh <P> --check <n> [<n>...]   # whether each sub-issue's body still holds against the code and the project (see Is the body still current?)
project.sh --lint <file>     # the lint of one body, from a file, or from standard input with -
project.sh --parent-lint <file>   # the lint of one parent body, from a file, or from standard input with -
project.sh --split-lint <file>   # the lint of one split, from a file, or from standard input with -
project.sh --roadmap [<ref>] # the roadmap file, in the work tree or at <ref>, checked against the format (see format.md)
project.sh --start           # the clone, gh and the repository checked, and the facts the pj skills keep, as JSON
```

`project.sh --start` runs in the clone, from any directory in it, and prints
`{"status": "ok", "main", "repo", "url", "defaultBranch", "currentBranch", "gh"}` or
`{"status": "stop", "reason", "message"}`, and exits 0 on both. `main` is the main working tree, the first `worktree`
line of `git worktree list --porcelain`. `repo` is `owner/name`, `url` the repository's URL, `defaultBranch` the name of
its default branch, `currentBranch` the branch checked out in the directory it runs in, null on a detached HEAD, and
`gh` the version of `gh`. It stops at the first check that fails, with one of five reasons: `not-a-repo` outside a
repository, `no-origin` with no remote named origin, `gh` when `gh` is missing or older than 2.99.0, `gh-auth` when
`gh` is not logged in, and `issues-off` when issues are turned off. It exits 1 with a message when `gh repo view` fails.

`project.sh <P>` prints:

```
{"parent": {"number", "title", "url", "state", "stateReason", "updatedAt", "labels": [names], "base", "from",
            "baseExists", "merged", "projectPr": {"url", "number", "mergeable"} or null,
            "waitedOnBy": [numbers], "startable",
            "waitsOn": [{"number", "title", "url", "state", "stateReason", "base", "merged"}],
            "order": [numbers],
            "orderCheck": {"ok", "unknown": [numbers], "duplicate": [numbers],
                           "early": [{"number", "blocker"}], "missing": [numbers]},
            "runOrder": [numbers], "stopAt": {"number", "why"} or null, "waiting": [numbers],
            "roadmap": {"path", "entry", "task": number or null, "tasks": [numbers], "onBase": bool or null} or null,
            "breakage": [{"issue", "check", "closedBy": [numbers], "state"}],
            "lint": {"ok", "reasons": [{"code", "fix"}]},
            "decisions": {"total", "settled", "open", "contradictory", "byModel", "overturned"},
            "modelDecisions": [{"number", "question", "option", "overturned"}]},
 "issues": [{"number", "title", "url", "wantedTitle", "state", "stateReason", "updatedAt", "labels": [names],
             "blockedBy": [{"number", "state", "parent"}], "blocking": [numbers],
             "pr": {"number", "state", "isDraft", "url"} or null, "stub",
             "designPaths": [paths], "leftBroken": [checks],
             "decisions": {"total", "settled", "open", "contradictory", "byModel", "overturned"},
             "lint": {"ok", "reasons": [{"code", "fix"}]}, "workable"}]}
```

- `url` is the issue's GitHub URL, on the parent, on each issue and on each `waitsOn` entry. A skill reads a link
  from it and never builds one.
- `labels` on the parent is the names of its labels, the same as `labels` on an issue.
- `base` is the base branch `pj/<number>`, the parent's number, and `from` is the branch its `From:` line names
  (`format.md`, **The parent issue body**).
- `baseExists` is true once the base branch is on origin, and `merged` is whether the project is merged (see
  **When a project is merged**).
- `projectPr` is the open pull request with the base branch as head and `<from>` as base, or null: its `url`,
  `number` and `mergeable` (`MERGEABLE`, `CONFLICTING` or `UNKNOWN`, as GitHub gives it). It is read for this project
  only, not for the projects in `waitsOn`.
- `waitsOn` is the projects this one waits on: the issues this parent is blocked by, by number. An open one is a
  project, with the `project` label and a `From:` line. A closed one is any issue the parent is blocked by, and its
  `merged` is read from its `stateReason`. Each carries its own `base`, `pj/<its number>`, and `merged`.
- `waitedOnBy` is the numbers of the issues this parent blocks that carry the `project` label.
- `startable` is true when the parent is `OPEN`, has no sub-issue, and every project in `waitsOn` is `merged`.
- `order` is the numbers under `## Order`, as written. `orderCheck.ok` is false when the list names a number that is
  no sub-issue (`unknown`), names one twice (`duplicate`), or puts an open issue before an open blocker of the same
  project (`early`). `missing` is the open sub-issues the list leaves out, and does not make it false.
- `runOrder` is the issues to run, in the order to run them, `stopAt` is the issue that order stops at with the reason
  `why`, or null, and `waiting` is the open issues of `order` after `stopAt` (see **When an issue is workable**).
- `roadmap` is read from the parent's `Roadmap:` line (`format.md`, **The parent issue body**), and is null when the
  parent has none or the line is unreadable: no backticked path, or a path outside the six of the roadmap file.
  `path` and `entry` are the line's. `tasks` is the numbers of the sub-issues whose `designPaths` hold `path` and that
  are open or closed as completed. `task` is that number when exactly one sub-issue is in `tasks`, else null: the
  roadmap task (`format.md`, **The roadmap task**). `onBase` is null while the base branch does not exist, and
  otherwise whether an entry with the line's heading stands in `path` on `origin/<base>`, false when the file or the
  entry is missing. It is read in the query that reads the branches.
- `breakage` is the declared breakage of the project (`format.md`, **Declared breakage**), one entry per check of each
  issue that is open or closed as completed. `closedBy` is the other such issues that hold the breaker in their
  transitive `blockedBy` and carry the check in their acceptance criteria. `state` is `unclosed` with no closer, else
  `planned` while the breaker is open, else `closed` when a closer is closed, else `open`. `leftBroken` on an issue is
  the checks its `### Left broken` names.
- `lint` on the parent is what `--parent-lint` prints for its body (`format.md`, **What the lint checks**).
- `decisions` on the parent counts its `### D<n>.` entries as `decisions` on an issue does. `byModel` is the decisions
  whose one ticked box is the `(recommended) (by model)` option, and `overturned` the decisions whose one ticked box is
  another option while the `(by model)` one stands unticked (`format.md`, **Decisions**).
- `modelDecisions` is each decision of the parent that carries `(by model)` on exactly one option, the `(recommended)`
  one: its `number`, its `question` (the heading after `D<n>.`), its `option` (that option line without the box and
  without `(by model)`, `(recommended)` kept) and whether it is `overturned`. It lists the model-ticked decisions
  standing and overturned, for the drive's report and the project's pull request.
- `wantedTitle` is the title with the decision count from **The title** in `format.md`. Every sub-issue carries it,
  closed ones included. A skill edits an open issue's title when the two differ, and never retitles a closed one
  (`between-skills.md`, **Titles**).
- `parent` in `blockedBy` is the number of the blocker's parent issue, or null.
- `pr` is the issue's pull request, open or merged (see **The pull request of an issue** below), or null. Its `state`
  is `OPEN` or `MERGED`.
- `stub` is true when `## Design` reads `To be drawn.`.
- `designPaths` is the paths of the file list that opens `## Design` (`format.md`, **The file list**).
- `decisions` counts the `### D<n>.` entries by how many boxes each has checked, and `byModel` and `overturned` as on
  the parent (`format.md`, **Decisions**).
- `lint` is the `ok` and `reasons` that `--lint` prints for the body (`format.md`, **What the lint checks**).
- `workable` is whether the issue is workable (see **When an issue is workable**).

**The pull request of an issue** is a pull request into the base branch whose head reads `Implements #<n>`. An open
one wins over a merged one, and the lower number wins within the same state. One closed without a merge never counts.

`--lint` needs no parent and touches neither GitHub nor git. It prints
`{"ok", "reasons", "decisions": {"total", "settled", "open", "contradictory", "byModel", "overturned"}}` and exits 0 whatever the result.
`--parent-lint` reads a parent body the same way and prints `{"ok", "reasons"}`, and `--split-lint` reads a split
the same way and prints `{"ok", "reasons", "outcome"}` (`format.md`, **The split**). The issue writer runs `--lint` on a
body before returning it:

```bash
project.sh --lint - <<'EOF'
<the body>
EOF
```

`--roadmap` needs no parent and touches no GitHub. Without a ref it reads the working tree from the top of the work
tree. With `<ref>` it reads that ref through `git ls-tree` and `git show`. It dies outside a work tree and on a ref git
cannot read, and otherwise exits 0 whatever the result:

```
{"ok", "files": [paths], "path": <path or null>,
 "entries": [{"heading", "start", "end"}],
 "reasons": [{"code", "fix", "line", "heading"}]}
```

`path` is set when exactly one roadmap file exists. `start` and `end` are the first and last line of an entry, 1-based.
`line` and `heading` appear on a reason when one applies. Each reason carries the `fix` to apply, and `project.sh --help` gives the shape of the file.

`--check <n> [<n>...]` runs inside a work tree of a clone of the repository, from any directory in it. It takes one or more
numbers after the parent, reads the project and fetches once per call, and prints one object per number, one per line, in
the order given. It fetches `<from>` from origin every time, and the base branch
only once it exists, which moves local refs and nothing else. Each object has the shape:

```
{"number", "base", "from", "baseExists", "ok", "lint": {"ok", "reasons": [{"code", "fix"}]},
 "premises": {"mode": "full" | "early" | "none", "excusers": [numbers],
              "failures": [{"path", "symbol" (when one is missing), "why"}]},
 "breakage": {"unclosed": [{"issue", "check"}]},
 "roadmap": {"several-tasks": [numbers]}}
```

A name in `has:` missing from its file at the ref fails with `"why"` `symbol not found`.

The `lint` here is `issues[].lint` plus `no-symbols`, which `issues[].lint` and `--lint` never report, because only
`--check` reads the file at the ref.

`breakage.unclosed` holds the `unclosed` entries of the whole project, not only this issue's, and is filled under
every `premises.mode`. `roadmap.several-tasks` holds the numbers in `parent.roadmap.tasks` when it holds more than one
and this issue is among them, else it is empty, and it is filled under every `premises.mode`. `ok` is true when the
lint is clear, no premise failed, no breakage of the project is unclosed and `roadmap.several-tasks` is empty. `premises.mode` is `none` while the base branch does not
exist and a project in `waitsOn` is not `merged`, while an open blocker is outside the project, or while an open
issue in the transitive `blockedBy` is a stub. `excusers` names the open blockers the check read (see **Is the body
still current?**).

`--order` prints `{"order": [issue objects], "list": [numbers]}`. `order` is the open sub-issues, as issue objects
without `workable`, each a blocker
before what it blocks. Only open sub-issues of the same parent count as blockers here. Among the issues free to go
next, the one written earlier under `## Order` goes first, then the one more open issues wait on, directly or not,
then the lower number. `list` is what to write under `## Order`: the sub-issues closed as completed, where the list
has them and then by number, followed by `order`. `--order` also follows `waitsOn` from project to project, and
fails when the projects wait on each other: `project: the projects have a cycle: #12 waits on #15 waits on #12`.

`--order-body` prints the parent's body as GitHub has it now, with the CR removed and the lines under `## Order`
replaced by `list`: one `1. #<n>` per line, framed by blank lines. A body with no `## Order` heading gets the heading
and the list before its first `## ` heading outside a code fence, or at the end. The lines above the first heading,
`From:` and `Roadmap:`, stay as they are. It fails like `--order` on a cycle.
`issue.sh order` writes this text, guarded by `--since` (`between-skills.md`, **Writing to GitHub**).

`--parent-body <file>` is the same splice for the sections from `## Goal` on. It prints the parent's body as GitHub has it now, with the CR removed, keeps the lines above its first `## Goal`
heading outside a code fence, `## Order` among them, and puts the file after them, with the file's leading and
trailing blank lines dropped and one newline at the end. It writes nothing. It fails with
`project: the parent body has no ## Goal heading` when the body has no such heading, and with
`project: <file> does not start at ## Goal` when the file's first non-blank line is not `## Goal`. It reads only the
parent, not the pull requests or the branches.

`--split-parent <file>` prints the parent body that filing the split in `<file>` writes (`format.md`, **The split**).
It reads the parent as `--parent-body` does and writes nothing. It takes the parent's body as GitHub has it now, with
the CR removed, puts the fence of the split's `## Parent` in place of the sections from `## Goal` on as
`--parent-body` does, or keeps them when `## Parent` reads `unchanged`, and adds the split's decision blocks, boxes
kept, under `## Decisions`: in place of `None.`, or after the parent's own decisions with one blank line between. It
fails with `project: no such file: <file>`, and with `project: the split's D<n> is not above the parent's highest,
D<m>` for the first decision of the split whose number is not above the highest `D<m>` of the parent (`D0` when the
parent has none).

`--design <n>` prints the approved design of sub-issue `#<n>` as Markdown text and exits 0. It prints, with the CR
removed, one blank line between the parts and one newline at the end:

1. `# Issue #<n>: <title>`, the title without its decision count, then the issue's body from `## Goal` on, with each
   decision under `## Decisions` cut to its `### D<k>.` line, the one option line whose box is checked, the lines
   under that option up to the next line that is neither blank nor indented or is itself an option, and its line
   that starts with `Decided:` when there is one. `None.` and the other lines before the first `### D<k>.` stay as
   they are. A `### D<k>.` line or an option line inside a code fence is not one.
2. `# Parent #<P>: <title>`, then the parent's `## Design` section, its heading included, up to the next `## `
   heading outside a code fence.
3. For each project in `waitsOn`, by number, `# Waited-on project #<Q>: <title>`, then its `## Design` the same way.
4. `# Left broken on the base branch`, then one line `` - `<check>` (left by #<j>) `` per entry of `breakage` whose
   `state` is `open` and whose `closedBy` does not hold `<n>`, or `None.` when there is none.

It fails with `project: #<n> is not a sub-issue of #<P>` when `<n>` is no sub-issue of the parent, and with
`project: #<n> has decisions not settled: <open> open, <contradictory> contradictory` when a decision of `#<n>` is open
or contradictory, and prints nothing on standard output then. It writes nothing. Its caller redirects it into a file
(`between-skills.md`, **Commands**).

## When a project is merged

**A project is `merged`** when either of these holds:

- the parent is `CLOSED` with the state reason `COMPLETED`, or
- the parent is `OPEN`, it has at least one sub-issue and every one of them is closed, and the base branch has
  reached `<from>` (`format.md`, **The parent issue body**): a pull request with the base branch as head and `<from>`
  as base was merged, or `<from>` on origin contains the base branch.

The sub-issues have to be there and closed because a fresh base branch is identical to `<from>`. A parent closed as
not planned is a project given up on, and is not merged.

## When an issue is ready

`ready` goes on when all of these hold:

- every decision under `## Decisions` has exactly one box checked, or it reads `None.`
- `## Design` reads as the decisions say, with no "depending on D1" left in it
- nothing in the body contradicts the parent's `## Design`, or another open issue
- the project review found nothing left on it (see `pj-auto/steps/doctor.md`)
- **the body is complete for its day**: the goal, the boundary it has to match and every decision a human has to make,
  with the lint clear (`format.md`, **What the lint checks**). The issue step checks its premises against the code before it
  runs, so the body need not hold the interior of every file.

## When an issue is workable

An issue is **workable**, `issues[].workable`, when it carries `ready`, is no stub, has no open or contradictory
decision, every issue in its `blockedBy` is `CLOSED`, and its project has `baseExists`, or every project in `waitsOn`
is `merged`. It does not look at the issue's `state`: a reader checks `state` first. An issue that carries both
`ready` and `blocker` is workable. `--check` is no part of it.

`runOrder`, `stopAt` and `waiting` on the parent come from one walk of the run order:

1. The open issues whose `pr` is `MERGED` go first, in their `order` position, then the ones `order` does not name,
   by number. They count as taken.
2. When `orderCheck.ok` is false or `order` is empty, the walk ends there: `runOrder` is those issues, `stopAt` is
   null and `waiting` is empty.
3. Otherwise it walks `order` from the top. It passes over a closed issue and one already taken, and takes each other
   issue while it is workable, counting an issue in its `blockedBy` that was taken as closed. At the first issue that
   is not, `stopAt` is its number and `why`, and the walk stops. Nothing after the stop is taken, because the order
   is the user's (`format.md`, **The run order**).
4. `waiting` is the open issues `order` names after `stopAt`, in `order` position, leaving out the ones taken in
   step 1. It is empty when `stopAt` is null.

`why` is the first of these that applies:

| why | when |
|-----|------|
| `blocker` | the issue carries the `blocker` label |
| `stub` | it is a stub |
| `contradictory` | it has a contradictory decision |
| `decisions` | it has an open decision |
| `not-ready` | it does not carry `ready` |
| `blocked` | an issue in its `blockedBy` is neither `CLOSED` nor taken |
| `waits` | `baseExists` is false and a project in `waitsOn` is not `merged` |

## What comes next

`project.sh <P> --next` prints one line, read from the same view as `project.sh <P>`, and writes nothing to GitHub:

```
{"next": "split" | "doctor" | "issue" | "project-pr" | "user" | "done", "why": "<code>", "issues": [<n>, ...],
 "url": <string> or null, "fingerprint": "<sha256 hex>"}
```

The rules run top to bottom, and the first that matches decides. `issues` holds the numbers the table names, `[<P>]`
on rows 4, 5 and 7. `url` is filled for `conflict` and `merge-project-pr` (`projectPr.url`).

| # | When | next / why | issues | url |
|---|------|------------|-------|-----|
| 1 | the parent is `CLOSED` | `done` / `closed` | `[]` | null |
| 2 | the parent is `merged` and open | `user` / `cleanup` | `[]` | null |
| 3 | `baseExists` is false and an entry of `waitsOn` is `OPEN` and not `merged` | `user` / `waits` | `[]` | null |
| 4 | `parent.lint.reasons` holds the code `decisions-contradictory` | `user` / `contradictory` | `[<P>]` | null |
| 5 | `parent.lint.reasons` holds the code `decisions-open` | `user` / `decisions` | `[<P>]` | null |
| 6 | no sub-issue | `split` / `file` | `[]` | null |
| 7 | `parent.decisions.overturned` is above 0 | `doctor` / `decision-changed` | `[<P>]` | null |
| 8 | `baseExists` is false and an entry of `waitsOn` is `CLOSED` and not `merged` | `doctor` / `waits-closed` | `[]` | null |
| 9 | an open issue has a merged pull request | `issue` / `close-merged` | every such number, smallest first | null |
| 10 | every sub-issue is closed and the roadmap task is due | `doctor` / `roadmap-task` | `[]` | null |
| 11 | every sub-issue is closed: `projectPr` is null / its `mergeable` is `CONFLICTING` / otherwise | `project-pr` / `open`, `project-pr` / `conflict`, `user` / `merge-project-pr` | `[]` | null, `projectPr.url`, `projectPr.url` |
| 12 | `runOrder` holds an issue that is `workable` | `issue` / `workable` | every issue of `runOrder` that is `workable`, in `runOrder` order | null |
| 13 | `stopAt` is null: `orderCheck.ok` is false, or `order` names no open issue | `doctor` / `order` | `[]` | null |
| 14 | otherwise, `stopAt` by its `why`: `blocker`, `stub`, `not-ready`, `blocked` / `contradictory`, `decisions` | `doctor` / that `why`, `user` / that `why` | `[stopAt.number]` | null |

Rows 4, 5 and 7 read the parent's `## Decisions` with or without sub-issues, so a person who changes a ticked box on
the parent stops the project at the next `--next`, up to the merge of its pull request (row 2). A box ticked over a
`(by model)` one (`format.md`, **Decisions**) reads `doctor` / `decision-changed`, a box unticked with none ticked
reads `user` / `decisions`, and a second box ticked reads `user` / `contradictory`.

**The roadmap task is due** when `parent.roadmap` is set, no sub-issue in any state lists `path` in its `designPaths`,
and `onBase` is true (`format.md`, **The roadmap task**). Row 10 reads it before row 11 reads `projectPr`. A roadmap
task closed as not planned, or two sub-issues that list the file, count as filed, so the project goes on to its pull
request.

Row 12 leaves out an issue of `runOrder` that waits on another open one, so no issue it names waits on another, and
the issue step runs them side by side (`pj-auto`'s `steps/issue.md`). Rows 3 and 8 take a project that waits before row 12, so row 14 never meets `waits`. `--next` does not run `--check`.
A `detail` stop of the issue step leaves the `blocker` label, and a `decision` stop leaves an open decision and no
`ready`, so `stopAt.why` sends the project to the doctor or to the user. A `blocking` stop leaves `ready` on the
stopped issue and blocks it by an open stub labelled `blocker`, so its `stopAt.why` is `blocked` and it reads `doctor`
/ `blocked`. A `round cap` stop changes no label, so the issue reads `issue` / `workable` and the next issue step redoes it.

`fingerprint` is the sha256 of the parent's `updatedAt`, `state` and `labels`, each issue's `number`, `state`, `updatedAt` and
`labels`, each issue's pull request `number` and `state`, and `projectPr` as the whole object. A step that changes
the project changes it, and `pj-auto`'s drive reads it to tell
that a step made no progress.

## Is the body still current?

A body is drawn against the code of its day. `--check` asks whether it still holds at the tip of the base branch, or
at the tip of `origin/<from>` while the base branch does not exist yet, since that is where it will be cut from.
The doctor step's review asks it to keep the bodies true to the code, and the issue step's detail pass asks it before
an issue runs.

- **Premises.** Every `changed` and `deleted` path exists, and no `added` path does. Every name in the `has:` of a
  `changed` entry is still found in its file, and one that is not fails with `symbol not found`. Three modes. `full`: every blocker in the transitive `blockedBy` is closed, and the
  files are read at the ref as they are. `early`: some of those blockers are open (the `excusers`), and the check
  reads their file lists and bodies too. A path an excuser lists as `added` counts as existing, and one it lists as
  `deleted` counts as gone. A name in `has:` missing at the ref counts as present when it is named in the body of an
  excuser that lists the file as `added` or `changed`. Two failures come from a contradiction with an excuser's file list: `added, but an open
  blocker adds it too`, and `changed, but an open blocker deletes it` (or `deleted`). `none`: nothing is checked,
  while the project has no `baseExists` and a project in `waitsOn` is not `merged`, while an open blocker is outside
  the project, or while an open issue in the transitive `blockedBy` is a stub, because there is no body to read.
  A `changed` entry on the parent's roadmap path also needs the entry of the `Roadmap:` line to stand in that file at
  the ref, and fails with `roadmap entry not found` otherwise. Under mode `none` nothing is checked.
- **Breakage.** An issue that declares a check under `### Left broken` needs a closer in the project, or every
  `--check` of the project fails. The rule is in `format.md`, **Declared breakage**.
