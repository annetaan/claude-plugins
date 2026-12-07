# The merge task

A merge that stopped on conflicts runs through `loop.md` with review rounds, and its commit is the merge commit. An
entry's file starts it and gives the values under **What the caller has settled**. There is no design session, no
approval and no question.

## What the caller has settled

- `<WT>`, where the merge is in progress: HEAD is `<M>`, the commit the merge started from, `MERGE_HEAD` is the tip
  of `<incoming>`, and the conflicted files hold conflict markers
- `<incoming>`, the ref coming in, such as `origin/main`, and `<into>`, the branch it comes into
- the conflicted files
- `<intent>`: what the `<into>` side is for, in words the sessions can check a resolution against, and where the
  sessions read it
- `<WORKDIR>`, whose `<WORKDIR>/notes.md` holds the handover notes in a sync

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
`loop.md` run as written, with the live implementation session and review seats, or new ones when the
entry has none, five rounds, and
every prompt written with the scope `merge`: `flow.sh prompt <WT> work merge`, `flow.sh seats <WT> merge`,
`again merge`, and the `respond` and `commit` prompts `flow.sh round` writes. They differ from the change's in these.

- Every prompt names `Design: <WORKDIR>/merge.md` in place of `<WORKDIR>/design.md`.
- The `work` prompt gives HEAD, `<M>`, as the start point and no branch, says that the merge is in progress, that each
  resolved file is added with `git add`, that `git merge --abort`, `git reset` and `git commit` are never run, and asks
  for `merge-evidence.md`: the commands of the acceptance criteria above and their output, plus the flows the
  conflicted files take part in.
- The `seat` prompt has each seat review the resolution, each conflicted file against both sides with
  `git diff HEAD -- <file>` and `git diff MERGE_HEAD -- <file>`, and any change outside those files.
- `<scope>` of **Review** in `loop.md` is `merge`. The round files are `merge-round-<r>.md`, each written by `flow.sh round` from the draft `drafts/merge-round-<r>.md` that `flow.sh verify` writes and the judgement, the replies `merge-round-<r>-reply.md`, and the evidence of a reply that changed code `merge-round-<r>-evidence.md`.
- **The commit**, in **Commit** in `loop.md`, is the `commit merge` prompt: `git add -A`, then `git commit --no-edit`, which
  records the merge with both parents and the message git prepared, then the checks that `git status --porcelain`
  prints nothing and that `MERGE_HEAD` is gone, with the handover notes in a sync.

Check it yourself with `<plugin>/scripts/flow.sh status <WT>`: `merging` is false, and the first line of `progress`
is the merge commit. Print `merge done: <short SHA>`.

After the commit, the implementation session and the seats stay alive for the caller. The round cap and the user saying stop end in **Stopping** below.

## Reports from the implementation session

- **`Unplanned:` with `later`**: keep it for the caller. The merge goes on.
- **`Unplanned:` with `blocking`**, and **`Diverged:`**: stop as below.

## Stopping

The round cap, a `blocking` or `Diverged:` report, or the user saying stop.

- **No merge commit yet**, while `git rev-parse --verify --quiet MERGE_HEAD` still succeeds: leave the working tree
  as it is, push nothing, send nothing more to the sessions in flight, and return `stopped`.
- **The merge commit exists**: return `finished`, with `stop requested: yes` when the user said stop.

## What it hands back

- **`finished`**: the SHA of the merge commit, the handover lines, the `later` reports, and `stop requested`.
- **`stopped`**: the reason (`round cap`, `blocking`, `diverged` or `user`), the points still open or the text of the
  report, and that the merge stays in progress in `<WT>`.
