# The merge task

> The paths this file uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

A merge that stopped on conflicts runs through `loop.md` with review rounds, and its commit is the merge commit. An
entry's file starts it and gives the values under **What the caller has settled**.

## What the caller has settled

- `<WT>`, where the merge is in progress: HEAD is `<M>`, the commit the merge started from, `MERGE_HEAD` is the tip
  of `<incoming>`, and the conflicted files hold conflict markers
- `<incoming>`, the ref coming in, such as `origin/main`, and `<into>`, the branch it comes into
- the conflicted files
- `<intent>`: what the `<into>` side is for, in words the sessions can check a resolution against, and where the
  sessions read it
- `<WORKDIR>`

## The design

Run the two commands, then write `<WORKDIR>/merge.md` with Write, before the first prompt.

```bash
git log --oneline <M>..MERGE_HEAD
```

```bash
git diff --name-only --diff-filter=U
```

`<WORKDIR>/merge.md` holds two headings:

- **The design**: "Merge `<incoming>` into `<into>`. Resolve every conflict so that both sides hold: what
  `<incoming>` brings, as it is, and `<intent>` on top of it. Change nothing beyond the resolution and what the build
  and the tests need on the merged code." As acceptance criteria, two bullets labelled as `flow.sh lint` requires of
  `merge-evidence.md`: `- changes: ` no conflict marker is left, `git diff --name-only --diff-filter=U` prints
  nothing, and `- keeps: ` the repository's test and type check commands, each named, exit 0.
- **The conflicts**: the conflicted files, and the lines the `git log` above printed.

## The rounds

**Implement** in `loop.md`, **Review** in `loop.md`, **Respond** in `loop.md` and **Commit** in
`loop.md` run as written, five rounds, with the live implementation session and review seats, or new ones when the
entry has none. The scope is `merge` in every command:

- `flow.sh prompt <WT> work merge` in **Implement**
- `flow.sh seats <WT> merge`, `flow.sh verify <WT> merge` and `flow.sh round <WT> merge <judgement file>` in
  **Review**, and `flow.sh prompt <WT> again merge` from round 2 on
- the `respond` and `commit` prompts that `flow.sh round` writes in **Respond** and **Commit**

After the commit, check it yourself with `$FLOW/scripts/flow.sh status <WT>`: `merging` is false, and the first line
of `progress` is the merge commit. Print `merge done: <short SHA>`.

The implementation session and the seats stay alive for the caller. The round cap and the user saying stop end in **Stopping** below.

## Reports from the implementation session

- **`Unplanned:` with `later`**: keep it for the caller. The merge goes on.
- **`Unplanned:` with `blocking`**, and **`Diverged:`**: stop as below.

## Stopping

The round cap, a `blocking` or `Diverged:` report, or the user saying stop.

- **No merge commit yet**, while `git rev-parse --verify --quiet MERGE_HEAD` still succeeds: leave the working tree
  as it is, push nothing, send nothing more to the sessions in flight, and return `stopped`.
- **The merge commit exists**: return `finished`.

## What it hands back

- **`finished`**: the SHA of the merge commit and the `later` reports.
- **`stopped`**: the reason (`round cap`, `blocking`, `diverged` or `user`), the points still open or the text of the
  report, and that the merge stays in progress in `<WT>`.
