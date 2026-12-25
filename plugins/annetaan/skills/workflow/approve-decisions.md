# Approving the decisions of a review round

> This file is read by the main session of a run in mode `ask`, at step 3 of **Review** in `loop.md`, when a round holds a new finding titled `Decision:`. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

`decisions: ask` in the repository's settings means that nothing files a run's decisions as issues: the user approves each one before the pull request. Each seat raises a decision the change makes that the design does not settle as a finding titled `Decision: <what was decided>`, whose probe fails while the decision stands, so `flow.sh verify` puts it under `## New findings`.

1. **Ask the user**, not the intent, about each new finding titled `Decision:`. Findings of two seats with one root cause are one question. Ask as **A question to the user** in `SKILL.md` says, with `AskUserQuestion`, **four questions at most per call**, in as many calls as it takes. Each question carries the seat's `Required:` and what its `Printed:` shows, and two options:
   - `Approve`: the decision stays in the change
   - `Reject`: the change takes it out

   An answer under Other is a rejection, with the user's words.
2. **Approved**: a `## Drop` line, `R<r>.<n>: approved by the user: <the finding's title without Decision: >`. The title goes into the reason because the round file keeps no title of a dropped finding, and a later seat and the work report read the round file alone.
3. **Rejected**: a `## Keep` entry, `Required: the user rejected <title>`, followed by `: <the user's words>` when there are any, and `Breaks: a decision the user rejected stays in the change`. The round is `changes-requested`, **Respond** in `loop.md` runs, and the implementation session takes the decision out. Its probe then exits 0, and the next `flow.sh verify` marks it `resolved`.

Then go on with step 3 of **Review** in `loop.md` for the other findings.
