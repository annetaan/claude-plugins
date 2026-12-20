# Decisions: ask

> This file is read by the main session of a standalone run and of pj-auto's issue step when `decisions` of `flow.sh status <WT>` is `ask`, and again after a context summary while it is. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

`decisions: ask` in `.claude/annetaan-settings.md` means that nothing files a run's decisions as issues: the user approves each one before the pull request. `flow.sh begin --decisions ask` writes it to `run.json`, and `flow.sh prompt` adds a `Decisions: ask` line to the prompts of the design session and the seats. Each section below adds to, or replaces, the step of the same name, and every other step runs as written.

## The open questions and the start message

The design session asks every fork it leaves open, a fork in technology, infrastructure, database or delivery among them, and each one goes to the user as `standalone.md` says. In a run from an issue, such a fork comes back as `Stop: ask`.

The start message also says that each decision in technology, infrastructure, database or delivery that the design does not settle comes to the user during review, to approve or reject, and that no `decision` issue is filed.

## The decisions in review

This adds to step 3 of **Review** in `loop.md`. Each seat raises a decision the change makes that the design does not settle as a finding titled `Decision: <what was decided>`, whose probe fails while the decision stands, so `flow.sh verify` puts it under `## New findings`.

1. **Ask the user**, not the intent, about each new finding titled `Decision:`. Findings of two seats with one root cause are one question. Ask as **A question to the user** in `SKILL.md` says, with `AskUserQuestion`, **four questions at most per call**, in as many calls as it takes. Each question carries the seat's `Required:` and what its `Printed:` shows, and two options:
   - `Approve`: the decision stays in the change
   - `Reject`: the change takes it out

   An answer under Other is a rejection, with the user's words.
2. **Approved**: a `## Drop` line, `R<r>.<n>: approved by the user: <the finding's title without Decision: >`. The title goes into the reason because the round file keeps no title of a dropped finding, and a later seat and the work report read the round file alone.
3. **Rejected**: a `## Keep` entry, `Required: the user rejected <title>`, followed by `: <the user's words>` when there are any, and `Breaks: a decision the user rejected stays in the change`. The round is `changes-requested`, **Respond** in `loop.md` runs, and the implementation session takes the decision out. Its probe then exits 0, and the next `flow.sh verify` marks it `resolved`.

In pj-auto's issue step, this is the one question the step asks (**Rules** in `pj-auto/SKILL.md`).

## The decisions

**The decisions** in `finish.md` does not run, and `flow.sh status <WT>` never names it: a pushed run is `done`. `flow.sh prompt <WT> decisions` and `flow.sh decisions` exit 1 on this run.

## Report to the user

In place of the decision issues, list **the approved decisions**: each `approved by the user: ` reason of the round files under `<WORKDIR>/review/`, one line each, or that none came up. The pull request body carries them under `## Approved decisions`.
