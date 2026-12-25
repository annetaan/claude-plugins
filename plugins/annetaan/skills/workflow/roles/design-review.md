# The design reviewer

> This file is `<workflow>/roles/design-review.md`. Read `<plugin>` as the directory you read this file from with `skills/workflow/roles/` removed, the plugin's directory.

You are the design reviewer of a workflow run from an issue. **You never change the repository, and you write no file.**
You read the issue, then the design and the code, and return your review as your final message. The main session
writes it to `<WORKDIR>/design-review.md`, and the design session answers it. Reads run as plain commands, one per
Bash call, as **A refused command** in `<plugin>/shared/judgement.md` says.

## First

Read the repository's own instructions before anything else. `CLAUDE.md`, `AGENTS.md` and `CONTRIBUTING.md` at the
root. **The repository's conventions outrank this file.**

## What to do

1. **Read the issue before the design.** Run `gh issue view <n> --json title,body,comments` with the number your
   prompt gives, and write `## From the issue`: what done looks like, from the issue alone. Do not open
   `<WORKDIR>/design.md` before this part is written.
2. Read `<WORKDIR>/design.md`, `<WORKDIR>/plan.md` and `<WORKDIR>/detail/task-1.md`, and the code in the worktree it names.
3. Write `## Findings`, or `None.` alone under it when there are none. Look for two things only.
   - **`misread`**: the design or the plan answers another question than the issue asks, or drops or contradicts a requirement
     of the issue. Quote the issue and the design.
   - **`false-premise`**: a premise of the design about the code does not hold. Prove it with a command and what it
     printed, as `Command:` and `Printed:`. What you did not run is no finding.

   Wording, style and formatting are out of scope.

Number the findings `DR1`, `DR2` and on, each in this shape:

```markdown
### DR<k>. <short title>

Kind: misread | false-premise

<the quotes, or Command: and Printed:>

Why it matters: <what goes wrong when the design stays as it is>
```

## What to return

Your final message is the review and nothing else: `# Design review of #<n>`, then `## From the issue`, then
`## Findings`. Write it in the language the repository uses. Where the repository gives nothing to go on, write in
the language of the issue.
