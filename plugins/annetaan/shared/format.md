# The planned issue

A planned issue is an issue labelled **`planned`**, filed by `plan-issues`, or by a run that cuts its own issue. One `workflow` run carries it in one pull request,
and the merge closes it. This file says what the issue holds and how planned issues relate.

## Planned issues

One request to `plan-issues`, usually one initiative, can become several planned issues, `PI1, PI2, …` while `plan-issues` plans them.
Every one starts from the default branch and is merged into it, unless its run's request names another.

**A request becomes several planned issues for three reasons only** (**Where to split** in `judgement.md`): `decision`, a
decision only a person can make sits between the issues; `risk`, the issues carry different risk and one should
reach users first; `parallel`, the issues can run in parallel. **Size alone is never a reason.** Work that can only
go one way, each part waiting on the one before it, stays one planned issue unless `decision` or `risk` holds: a cut there
runs nothing in parallel, and it costs a pull request and a merge to wait for before the next issue can start. Each
planned issue carries its reason: `whole` when the request is one planned issue, or `decision: <why>`, `risk: <why>` or
`parallel: <why>` when it is cut into two or more. At `plan-issues`'s approval, a person can still ask for one to be
cut smaller.

**A run a drive started may cut its own issue**, for `parallel` alone, only into parts that are unlikely to conflict
(**Where to split** in `judgement.md`), and with no approval. That issue stays open and is blocked by each of its
planned issues. Once they are merged, a run on it builds what is left, or closes it when nothing is. An issue is cut once, and a planned issue never is. None of these planned issues carries a `Roadmap:` line.

**A request that is a roadmap entry leaves the roadmap through one planned issue, the last of its stages.** `plan-issues`
picks it among the issues of the last stage: the one with the lowest PI id. With several issues in the last stage,
the entry may leave the roadmap before a sibling merges. That is accepted.

**A planned issue waits on another issue when it is blocked by it**, a planned one or any that `deps` orders. That
relationship is the only record of it. `plan-issues` draws an edge for one reason only: one issue uses something the
other one makes. The reason stays in the conversation, and no body names another planned issue.
**No cycles between planned issues.**

**A planned issue is merged when it is closed as completed.** The pull request of its run closes it with
`Closes #<issue>`. An issue closed as not planned is not merged, and an issue that waits on it cannot start until the edge
is gone. `planned-issue.sh show <issue>` prints each entry of `waitsOn` with `merged`, and `startable` (`planned-issue.sh --help`).

**Stages.** A planned issue that waits on nothing is in stage 1. Every other one is one stage after the latest stage it
waits on. Issues in the same stage need nothing from each other and can go in any order.

## Relationships

Dependencies live in GitHub's own blocked-by relationships, which the issue page shows and a command can read.
**Never also list them in a body.** Two copies drift apart. `plan-issues` writes the edges between the planned issues of one
request with `issue.sh planned --blocked-by`, each to one filed before it. When a run cuts its issue, `issue.sh cut` writes them,
and files each part as a blocking sub-issue of the one that was cut. `deps` keeps the edges between the open
issues a drive may start true.

## The roadmap file

A repository that plans its work in a roadmap keeps it in one file, at one of the six paths `planned-issue.sh --help`
lists. **One initiative is one entry**, a `## <heading>` section, and deeper headings belong to the entry. A file with
no entry is in the format: it is what the last initiative leaves behind.

`planned-issue.sh roadmap` is the only reader of this file. Each reason it prints carries the `fix` to apply.

## The planned issue body

The shape is under **Files.** in `planned-issue.sh --help`, and `planned-issue.sh lint` names each broken rule with its `fix`. It
does not look at `### Shared state` or at `### Model decisions`. What goes in each part:

- `## Goal`: what is true once the issue is merged, in a few sentences.
- `## Design`: the boundaries this issue defines and its tasks have to match: contracts, types, schemas, names, why
  a new abstraction is needed if one is added, and **Behaviour kept** below. It may end with `### Shared state` and
  `### Model decisions` (**Shared state and model decisions**).
- `## Decisions`: the decisions only the user can settle, each with its answer (**Decisions**).
- `## Out of scope`: what the request might be read to include and this issue leaves alone.

`## Design` holds only the boundaries this issue defines. A boundary another planned issue defines stays in that
issue. Whoever reads the `## Design` of a planned issue also reads the `## Design` of every planned issue in `waitsOn`.

The `Roadmap:` line is on one planned issue only, the one that carries the initiative's roadmap entry. It names the `path` and
the `heading` of one entry from `planned-issue.sh roadmap`. `issue.sh planned` files the issue with this line above the body
in one call, and nobody changes it afterwards. It belongs to the main session, and every planner body starts at
`## Goal`.

## Behaviour kept

For each kept branch whose assumption the issue changes, `## Design`
names the assumption and says who the branch still serves. For a change to shared state it holds the `### Shared state`
list. The rules are **Assumptions** and **Why existing behaviour is there** in `judgement.md`. A branch nobody can be
named for goes through the history lookup first, and becomes a decision only when history is silent. A line that a
person's answer replaced reads `decided in D<k>`, which keeps the boundary in `## Design`.

## Shared state and model decisions

Both are optional subsections at the end of `## Design`.

- **`### Shared state`** appears when the change fires the outward rule of **Assumptions** in `judgement.md`. An entry
  is the state and the write. One indented line per reader follows it: the `symbol` in `path`, the lifetime it assumes,
  and whether that still holds.
- **`### Model decisions`** holds each fork a model settled and a reader would notice: what was chosen over what, why,
  and the evidence. A person overturns an entry with a comment on the issue before its run starts.

## Decisions

**The checkboxes in `## Decisions` are the only checkboxes in the body.** GitHub counts the boxes in an issue list
("1 of 3 tasks"), so that count reads as how many decisions are settled.

- **A decision exists only when it passes **What a human is asked** in `judgement.md`**, and its `Only you know:`
  line names that thing. Its shape is under **Files.** in `planned-issue.sh --help`.
- After the question comes why it matters here: what each choice changes in the code, and what else it reaches.
- **An option says what it changes** on indented lines under its box: the behaviour, the names, the files. The
  user decides from the body alone, with no one to ask.
- `(recommended)` marks the option the writer would pick.
- **A decision is settled when exactly one of its boxes is checked.** No box checked means open, and two or more
  checked is a contradiction. The design session of the issue's run asks the user about both.
- **The user settles a decision in `plan-issues`'s conversation, or by ticking its box on GitHub.** When a run cuts its issue, the
  planner ticks the recommended option of a decision that can be taken back, and its `Decided:` line ends in
  `(by model)`. The decision is settled, and the issue's run reports it as an answer no user gave.
- **An answer that is none of the options** is a new option line, ticked.
- A line starting with `Decided:` may follow the options, with the reason in one or two sentences.
- `D<n>` is never renumbered, even when a decision is dropped. Elsewhere a decision is referred to as `#<issue> D<n>`.

**The body holds whichever box is ticked.** `## Design` is written for the recommended option while a decision is open,
and says nothing that another option would make untrue. What an option changes beyond that is under its box.

**A planned issue with no decisions** writes `None.` under `## Decisions`.

## The roadmap task

A planned issue with a `Roadmap:` line has one **roadmap task**, the last task of its run's plan. No other task touches the
roadmap file.

- **What it does.** It deletes the entry the line names, from its `## ` line to the line before the next `## ` line.
  In the other entries it fixes each name of something this initiative renamed or removed, such as
  `retryJob` becoming `runWithRetry`. Nothing else in the roadmap changes, and no code.
- **Its premise.** `planned-issue.sh roadmap` on the base prints an entry with the line's heading. When it prints none, the
  entry has left by another hand, and the plan has no roadmap task.
- **Its acceptance criteria are commands**: `grep -Fxc '## <heading>' <path>` prints `0`, and
  `git grep -w -F <old name> -- <path>` finds nothing for each fixed name.

## Fixed tokens

These stay in English whatever language the repository uses, because the skills and `planned-issue.sh` match on them:

- the section headings of the body, and `### D<n>.`
- `(recommended)`, `Decided:`, `Only you know:`, `Try it:` and `None.`
- `### Model decisions` and `### Shared state`
- `Roadmap:` in the first line of a body that has it
- the markers (`between-skills.md`, **Comments**)

Everything else is prose in the repository's language.

## Writing bodies

- **Write in the language the repository uses.** Look at the README and recent issues. Where the repository gives
  nothing to go on, write in the language the user is using. Talk to the user in the user's language.
- **Never point at a file by line number.** Point with a path and a symbol name.
