Read `<skills>/workflow/roles/work.md` first and follow the role it describes.

<if work>
Design: <WORKDIR>/design.md
<end>
<if merge>
Design: <WORKDIR>/merge.md
<end>
<if notes>
Handover notes: <WORKDIR>/notes.md
<end>

<if work>
Start point START: <START>
Branch: <branch>
<end>
<if merge>
Start point START: <head>
<end>
Review files: <WORKDIR>/review
Scratch: <WORKDIR>/scratch/work

Progress:
<progress>

<if work>
<if first>
<if dirty>
The working tree of `<WT>` already holds uncommitted changes from an earlier session of this run, and that session is gone. Keep what fits <WORKDIR>/design.md and finish what is left.
<end>
Implement the design in <WORKDIR>/design.md. **Do not commit yet.** Write `work-evidence.md` under the review files. Report back once the tests pass.
<end>
<if restart>
The change of <WORKDIR>/design.md is under review. If you did not take part in the earlier rounds, the session that did is gone, and the uncommitted changes in `<WT>` are its work.
<end>
<end>
<if merge>
This is a merge in progress. Never run `git merge --abort`, `git reset` or `git commit`: the merge state is the task. Follow **Work outside the task** in `<skills>/workflow/roles/work.md`.
<if first>
Resolve the conflicts, and `git add` each file you resolve. Write `merge-evidence.md` under the review files. The acceptance criteria in <WORKDIR>/merge.md are commands, so the evidence is those commands and their output, plus the flows the conflicted files take part in. Report back once the tests pass.
<end>
<if restart>
The merge is under review. `git add` each file you change. If you did not take part in the earlier rounds, the session that did is gone, and the uncommitted changes in `<WT>` are its work.
<end>
<end>

<if issue>
This run comes from issue #<n>. Follow **Work outside the task** in `<skills>/workflow/roles/work.md`.
<end>

If this change shows on screen, take screenshots. When an existing screen changes how it looks or behaves, **take the current state (before) first, before you touch anything**, then implement, then take the after shot. When you only add a new screen or component, the after shot alone is enough. Save them in <WORKDIR>. **Do not create files anywhere else** (`work-reports/` is ignored, and anything outside it ends up in a commit). Report the path of each file and what it shows.
