# The state of a project

This file holds how `project.sh` reads a project, and how it judges when a project is merged, when an issue is ready
and when it is workable, and whether a body still holds against the code. `pj-auto`'s project reviewer reads it first,
its steps the sections they name. The issues and their bodies are in `format.md`, and what the skills
agree on between them is in `between-skills.md`, both next to this file.

## Reading a project

`project.sh` is `<plugin>/scripts/project.sh`. **It is the only parser of a sub-issue body, of a parent body and its
`From:` and `Roadmap:` lines, of a pull request's head and of the roadmap file.** Every skill and the issue writer go
through it, and it writes nothing to GitHub. Pass `-R <owner/repo>` to read a repository other than the current one.
`project.sh --help` gives every mode, what each prints and where each dies, and the meaning of every field of
`project.sh <P>`; read it there rather than guess a field from its name. A link comes from a `url` field, never from
one put together by hand. `--order-body` is written by `issue.sh order`, guarded by `--since` (`between-skills.md`,
**Writing to GitHub**), and `--design` is redirected into a file (`between-skills.md`, **Commands**).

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
decision, every issue in its `blockedBy` is `CLOSED`, and its project has `baseExists`, or every entry of `waitsOn`
is `merged`. It does not look at the issue's `state`: a reader checks `state` first. An issue that carries both
`ready` and `blocker` is workable. `--check` is no part of it.

`runOrder`, `stopAt`, `waiting` and `held` on the parent come from one walk of the run order:

1. The open issues whose `pr` is `MERGED` go first, in their `order` position, then the ones `order` does not name,
   by number. They count as taken.
2. When `orderCheck.ok` is false or `order` is empty, the walk ends there: `runOrder` is those issues, `stopAt` is
   null and `waiting` and `held` are empty.
3. Otherwise it walks `order` from the top. It passes over a closed issue and one already taken, and takes each other
   issue while it is workable, counting an issue in its `blockedBy` that was taken as closed. At the first issue that
   is not, `stopAt` is its number and `why`, and the walk stops. Nothing after the stop is taken, because the order
   is the user's (`format.md`, **The run order**).
4. `waiting` is the open issues `order` names after `stopAt`, in `order` position, leaving out the ones taken in
   step 1. It is empty when `stopAt` is null.

**With `--express`** (`project.sh <P> --express`, `project.sh <P> --next --express`), step 3 changes for an issue that
waits on the user. Its `on` is the numbers of its `blockedBy` that are open and already held. An issue whose `why`
is `contradictory` or `decisions`, or whose `on` is not empty, is no stop: it goes into `held` as
`{"number","why","on"}`, `why` its own `contradictory` or `decisions`, or `behind` otherwise, and the walk goes on.
So an open decision holds back its own issue and every issue that waits on it, directly or through other held
issues, and the walk still takes every other workable issue in the user's order and stops at any other `why`. Without
`--express`, `held` is empty.

`why` is the first of these that applies:

| why | when |
|-----|------|
| `blocker` | the issue carries the `blocker` label |
| `stub` | it is a stub |
| `contradictory` | it has a contradictory decision |
| `decisions` | it has an open decision |
| `not-ready` | it does not carry `ready` |
| `blocked` | an issue in its `blockedBy` is neither `CLOSED` nor taken |
| `waits` | `baseExists` is false and an entry of `waitsOn` is not `merged` |

## What comes next

`project.sh <P> --next` prints one line, read from the same view as `project.sh <P>`, and writes nothing to GitHub:

```
{"next": "split" | "doctor" | "issue" | "project-pr" | "user" | "done", "why": "<code>", "issues": [<n>, ...],
 "url": <string> or null, "fingerprint": "<sha256 hex>", "held": [{"number", "why", "on"}, ...]}
```

`held` is `parent.held` (**When an issue is workable**), `[]` without `--express`.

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
| 13 | `stopAt` is null, and `held` is empty or `orderCheck.missing` is not empty: `orderCheck.ok` is false, or `order` names no open issue it can take | `doctor` / `order` | `[]` | null |
| 13a | `stopAt` is null and `held` is not empty | `user` / `held` | the numbers of `held` whose `why` is `decisions` or `contradictory`, in walk order | null |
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
Row 13a is reached only with `--express`, because without it the walk stops at the first issue it would hold, and
row 14's `user` branch only without it. Rows 4 and 5 hold the whole project in both modes: every sub-issue is drawn
from the parent's `## Design`, which the parent's decisions bear on.
A `detail` stop of the issue step leaves the `blocker` label, and a `decision` stop leaves an open decision and no
`ready`, so `stopAt.why` sends the project to the doctor or to the user, or, with `--express`, the decision's issue
goes into `held`. A `blocking` stop leaves `ready` on the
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
  while the project has no `baseExists` and an entry of `waitsOn` is not `merged`, while an open blocker is outside
  the project, or while an open issue in the transitive `blockedBy` is a stub, because there is no body to read.
  A `changed` entry on the parent's roadmap path also needs the entry of the `Roadmap:` line to stand in that file at
  the ref, and fails with `roadmap entry not found` otherwise. Under mode `none` nothing is checked.
- **Breakage.** An issue that declares a check under `### Left broken` needs a closer in the project, or every
  `--check` of the project fails. The rule is in `format.md`, **Declared breakage**.
