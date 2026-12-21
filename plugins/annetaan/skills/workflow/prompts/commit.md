Read `<skills>/workflow/roles/work.md` first and follow the role it describes.

<if notes>
Handover notes: <WORKDIR>/notes.md
<end>

<if task>
<if approved>
Task <k> of the plan in <WORKDIR>/plan.md passed review.
<end>
<if capped>
Task <k> of the plan in <WORKDIR>/plan.md did not pass review: the run left review without approve, and <WORKDIR>/not-approved.md lists what it left open and the tasks it did not start. Commit it as it stands all the same, for a draft pull request, and say in the message that review did not approve it.
<end>
Follow **Committing** in `<skills>/workflow/roles/work.md`. Turn it into **one commit**, in the style this repository already uses. Check that `git status --porcelain` is empty afterwards and report back.
<if standalone>
The subject is the name of task <k> in <WORKDIR>/plan.md.
<end>
<if issue>
The subject names the issue's title, which the first line of <WORKDIR>/design.md holds after `# Issue #<n>: `.
<end>
<end>
<if merge>
The merge passed review. Run `git add -A`, then `git commit --no-edit`, which records the merge with both parents and the message git prepared. Check that `git status --porcelain` prints nothing and that `git rev-parse --verify --quiet MERGE_HEAD` fails, and report back.
<end>
<if notes>

End the report with **notes for the next issue, five lines at most**: the commands that run the tests and the type checks, the conventions you kept and the traps you hit. No explanation of the code.
<end>
