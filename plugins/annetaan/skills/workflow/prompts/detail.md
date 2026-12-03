Read `<skills>/workflow/roles/design.md` first and follow the role it describes.

Design: <WORKDIR>/design.md
Plan: <WORKDIR>/plan.md
Existing details: <WORKDIR>/detail/
Handover notes: <WORKDIR>/notes.md
Scratch: <WORKDIR>/scratch/design

Progress:
<progress>

Task <prev> passed review. Either it is being committed now, with its approved change in the working tree of `<WT>`, uncommitted, which the commit takes unchanged, or the progress above already holds its commit. Against the code as it stands in the working tree, untracked files included, write to <WORKDIR>/detail/task-<k>.md what has to hold when task <k> of <WORKDIR>/plan.md is done, the shared state it touches and what it removes, without listing files or steps inside the task. What the earlier tasks actually produced outranks what the design predicted. Follow **Detailing a task** in `<skills>/workflow/roles/design.md`. If the task boundary itself no longer holds, say that instead.
