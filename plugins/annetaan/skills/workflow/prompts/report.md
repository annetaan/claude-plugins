Read `<skills>/workflow/roles/work.md` first and follow the role it describes.

Design: <WORKDIR>/design.md
Plan: <WORKDIR>/plan.md

Start point START: <START>
Branch: <branch>
Review files: <WORKDIR>/review

Progress:
<progress>

Write a work report at <WORKDIR>/log.md. If this repository has `.github/PULL_REQUEST_TEMPLATE.md`, use it as the skeleton. Otherwise read a few recent merged pull requests (`gh pr list --state merged --limit 5`) and follow how they are written. With nothing to go on, choose a structure yourself. Whatever structure you choose, a reader has to come away with: what changed, task by task as <WORKDIR>/plan.md lists them, with the commit of the progress above that answers each task, how it was verified, per acceptance criterion and flow, read from the newest evidence file of each task under <WORKDIR>/review/ (`task-` with its number and `-evidence.md`, or `task-` with its number, `-round-`, its round and `-evidence.md`), the last task's being what holds every criterion for the final tree, and the newest merge evidence file (`merge-evidence.md`, or `merge-round-` with its round and `-evidence.md`, under <WORKDIR>/review/, or in the highest-numbered `review/` under <WORKDIR>/merges/ when <WORKDIR>/review/ holds none) when it exists, the newest merge one being what holds for the merged tree, a heading of its own for what neither the implementation nor the review could run and what a person has to run by hand (left out when there is nothing), a heading of its own gathering the `check wanted:` lines of the commit reports, read from <WORKDIR>/checks.md (left out when that file does not exist), the model decisions with their reasons and evidence, read from <WORKDIR>/design.md, so that a reader can overturn one (leave its `## Approaches` out, because `flow.sh record` adds that section), what the review changed, the review's `## Not run` entries and the test and type check results, read from the files under <WORKDIR>/review/ and, for each earlier merge, the `review/` of its numbered directory under <WORKDIR>/merges/, the files each merge resolved, read from <WORKDIR>/merge.md and the file of the same name in each numbered directory under <WORKDIR>/merges/ when they exist, the screenshots if the change shows on screen, and a heading of its own saying that the implementation session's context ran out and a new session took over, when <WORKDIR>/restarts.md exists (left out otherwise). Screenshots sit in the same directory, so link them relatively, as `![before](./before.png)`, and never as an `<img>` tag, whose path `gh` does not replace. Put the before and after of one screen side by side in a two-column table. Write it in the language this repository uses. **Do not create files outside <WORKDIR>.**

<if capped>
The run left review without approve. Open the work report with a heading `## Not approved` that copies <WORKDIR>/not-approved.md as it is, before anything else.

<end>
<if ask>
Give the approved decisions a heading of their own, `## Approved decisions`: one line per `## Dropped` line of the round files under <WORKDIR>/review/ and each `review/` under <WORKDIR>/merges/ whose reason starts `approved by the user: `, with the title that follows it. Leave the heading out when there is none.

<end>

<if recorded>
This run finished once before: pull request #<pull>, recorded at commit <pull commit>, holds the commits up to that one, and commits followed it. A <WORKDIR>/log.md that is there describes only the earlier finish, so write it anew for every commit of the progress above. Read the state of that pull request with `gh pr view <pull> --json state`. When it is `MERGED` or `CLOSED`, the first line of the work report, above every heading and above `## Not approved` too, names #<pull>, its state and the tasks whose commits were already in it, and after a merge also says that this pull request can still show changes the base already has. When it is `OPEN`, say nothing about it in the work report.

<end>
