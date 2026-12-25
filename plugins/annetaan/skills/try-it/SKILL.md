---
name: try-it
description: Builds one small thing per option of a question about how something looks or feels, such as an HTML page with the draft screen or a command to run, so the user can try each option before choosing. Takes a question workflow or plan-issues hands over in the conversation and ends with the user's pick, or a decision of a planned issue on GitHub, `/annetaan:try-it <issue number or URL> D<n>`, and ends by naming the box to tick there. Writes nothing to GitHub and nothing into the repository. Use it only when the user names this skill or invokes /annetaan:try-it, or when workflow or plan-issues hands it a question whose `Try it before deciding` the user picked, because it spawns one builder agent per option.
---

# try-it

Lets a person try the options of a question before choosing one. One builder agent per option builds the smallest
thing that shows that option, a page that opens from a file or a command to run, and you show the person where each
one is. **You build nothing yourself**, and nothing built here is committed or becomes the implementation.

## Paths: `$TRY`

**`$TRY` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. `<plugin>` is `$TRY/../..`, the
plugin's directory. Neither is a shell variable: replace each with the real absolute path, with the `..` collapsed, also
in each builder's prompt.

**Language**: talk to the user in the user's language.

**A path or a command you give the user stands bare on a line of its own**, with nothing touching either end, so that a
terminal opens the path in one click.

**A URL you give the user stands between spaces**, as **Issues in a report** in `<plugin>/shared/between-skills.md`
says.

## The question

The args say where the question comes from.

- **`<dir>`**, from workflow or plan-issues, after the user picked `Try it before deciding`: `<dir>/question.md` holds
  the question as its writer gave it. Read it.
- **`<issue number or URL> D<n>`**, from the user: run `mktemp -d` once. `<dir>` below is the directory it printed.
  Read the issue:

  ```bash
  gh issue view <issue number or URL> --json body,url,number
  ```

  Write the `### D<n>.` block of the body, from its heading to the next heading, as it stands to `<dir>/question.md`.
  No `### D<n>.` block in the body stops the skill: say so. A decision with no `Try it:` line is still built: the line
  is a hint for the builders, not a gate. `<n>` below is the issue's `number`.

The options are the question's options in the order it gives them, `<k>` from 1.

## Build

Start one `annetaan:try-it-builder` per option, all in one message. The prompt:

```
Read $TRY/roles/build.md first and follow the role it describes.
Question: <dir>/question.md
Option: <k>
Directory: <dir>/<k>
```

Each builder answers with one `Try: <absolute path to open, or a command to run>` line and one line on what it shows.
A builder that fails, or answers without a `Try:` line, is named with its reason, and the rest are shown.

## Show

Show every option, in order:

```
<k>. <option>
<the builder's line on what it shows>
<the path or the command, bare on a line of its own>
```

## End

- **`<dir>` entry**: ask the question with one `AskUserQuestion`, its options as the question gives them, the
  `(recommended)` one marked. Then print `Picked: <answer>`, an answer under Other passed on as the user wrote it.
  The calling flow goes on from that line.
- **Issue entry**: ask nothing. Print the issue's `url`, say that the user ticks the box of the option they want
  under the decision's heading there, and that `/annetaan:workflow #<n>` goes on from the tick. Write nothing to GitHub.

## Rules

- Never write to GitHub, and never change the repository. The builders write only under `<dir>/<k>`.
- Never commit what the builders made. It stays under `<dir>`: the run's ignored work report in workflow, the run's
  temporary directory in plan-issues, the `mktemp -d` directory in the issue entry.
- Open nothing in a browser yourself. The user opens what they want to try.
