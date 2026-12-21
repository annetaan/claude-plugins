Read `<skills>/workflow/roles/review.md` first and follow the role it describes.

You are seat <seat>.

<if task>
Design: <WORKDIR>/design.md
Plan: <WORKDIR>/plan.md
<if detailed>
Detail for this task: <WORKDIR>/detail/task-<k>.md
<end>
<if standalone>
The request is issue #<n>. Read it with `gh issue view <n> --json title,body,comments`.
<end>
<if ask>
Decisions: ask. Raise each decision the change makes that the design does not settle, as **Decisions to approve** in `<skills>/workflow/roles/review.md` says.
<end>
<end>
<if merge>
Design: <WORKDIR>/merge.md
<end>
<if notes>
Handover notes: <WORKDIR>/notes.md
<end>
<if issue>
Adaptations: <WORKDIR>/adaptations.md
<end>

Progress:
<progress>

Review files: <WORKDIR>/review
Probes: <WORKDIR>/seats/<seat>
Run a probe with: <plugin>/scripts/flow.sh run <WT> <seat> <probe dir>

<if task>
Under review: task <k> of the plan in <WORKDIR>/plan.md. The earlier tasks are committed under HEAD, and the diff of this task sits between the working tree and HEAD (`git diff HEAD` plus untracked files).
<if final>
This is the last task of the plan, so its tree is the whole change: try every acceptance criterion and every flow of <WORKDIR>/design.md as well.
<end>
<if first>
The evidence is `task-<k>-evidence.md`.
<end>
<end>
<if merge>
Under review: this is a merge. `git diff HEAD` also shows everything `MERGE_HEAD` brings. Review the resolution: each conflicted file against both sides, with `git diff HEAD -- <file>` and `git diff MERGE_HEAD -- <file>`, and any change outside those files. <WORKDIR>/merge.md names the ref coming in, the branch it comes into and the conflicted files.
<if first>
The evidence is `merge-evidence.md`.
<end>
<end>
<if restart>
The reply of the last round is `<scope>-round-<last>-reply.md`, and the round file of the last round is `<scope>-round-<last>.md`. The evidence is the one of the latest code change before round <round>, as **A review round** in `<skills>/workflow/review-files.md` defines it. You start in round <round>. Review the whole change as round 1 does, since you have no earlier snapshot, and do not raise again a finding the earlier round files list.
<end>

Write your seat file as `<scope>-round-<round>-<seat>.md` under the review files.

<if issue>
The design is issue #<n>. Its checked decisions bind.
<end>
