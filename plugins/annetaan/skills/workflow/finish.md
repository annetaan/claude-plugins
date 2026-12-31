# The work report and the pull request

> The paths this file uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

## The work report

**A session that worked on the code writes the work report, in every mode. Do not write it yourself.**

First write the request:

```bash
$FLOW/scripts/flow.sh prompt <WT> report
```

`SendMessage` its line to the live implementation session. When no session is left, start
`annetaan:workflow-worker` with the line (**The prompts** in `SKILL.md`).

Then write the diff, the head, `## Approaches`, the `Phase:` lines and the `Level:` line:

```bash
$FLOW/scripts/flow.sh record <WT>
```

It reads the `run.json` that `flow.sh begin` wrote. It drops the diff next to `log.md` as `<WORKDIR>/changes.diff`, `git diff origin/<base>...HEAD`, so the report and the review files can be read against it: the three dots take the diff from where the branch meets `origin/<base>`, which is what the pull request shows. It writes the head at the top of `log.md`, in place of any head already there: `Closes #<issue>`, the issue **The issue** in `from-issue.md` filed or took. In a run from an issue it copies `## Approaches` of `<WORKDIR>/design.md` in after the report, in place of one already there, so that a reviewer sees the comparison or the `No fork:` line. It closes the `finish` phase in `run.json`, then appends one `Phase: <name> <start>..<end>` line per closed phase of `run.json` and one `Level:` line, with what `begin` stored, the runner `design-session` stored last (`none` without one) and the review counts, to the end, in place of any such lines already there, so the pull request body carries them all. On a `stop` with `no-approaches`, ask the design session for the section through **Sending to the design session** in `SKILL.md`, and run `flow.sh record` once more. Any other `stop` (`no-log`, `no-review`), or a second `no-approaches`, is a failed step of the finish: quote `message` and go to the entry's ending, as for a failed push.

Then open the pull request.

**A run finishes again when commits follow its finish.** `next` of `flow.sh status <WT>` is `push` then, and the steps of this file run once more over the whole branch: the report is written anew, and **The pull request** and **The decisions** say what differs.

## The pull request

```bash
git push -u origin <branch>
```

**With `pullRequest` of `flow.sh status <WT>` set**, an earlier finish opened a pull request. Read it before any `gh pr create`, and keep its number for the entry's ending:

```bash
gh pr view <pullRequest.number> --json state,headRefOid
```

- **`state` is `OPEN`, or `headRefOid` is `HEAD` of `<WT>`**: rewrite its body, and open nothing. The title, the assignee and the draft state stay as they are.

  ```bash
  gh pr edit <pullRequest.number> --body-file <WORKDIR>/log.md
  ```

  With screenshots, run it from `<WORKDIR>` with `--body-file log.md` and the same `--attach` flags as `gh pr create` below.
- **Otherwise** it was merged or closed without these commits: open a new pull request from the same branch with `gh pr create` below, as in a first finish. The push has put the branch back on origin when it was gone.
- **The read or the edit fails**: quote the error and go to the entry's ending, as for a failed push. Record nothing, so that `next` stays `pull-request`.

**When the change shows on screen, the screenshots go into the pull request.** Which ones depends on the change.

- **A new piece of UI** (a screen or component that did not exist): one shot of the finished state. There is nothing to compare against, so no before shot.
- **A change visible on an existing screen**: **before and after, both of them.** One on its own leaves a reviewer unable to tell what moved.
- **A change that never reaches a screen** (internals, CI, documentation): none.

Use the shots the implementation session took while it worked. If they are missing, `SendMessage` the session that wrote the report and have it take them before the pull request goes up. **Do not start the app and take them yourself.**

Without screenshots:

```bash
gh pr create --base <base> --title "..." --body-file <WORKDIR>/log.md --assignee @me
```

With them, from `<WORKDIR>`:

```bash
cd <WORKDIR>
```

```bash
gh pr create --base <base> --title "..." --body-file log.md --assignee @me \
  --attach './before.png#Before: the list has no filter bar' \
  --attach './after.png#After: a filter bar sits above the list'
```

- **`--assignee @me` makes the person running the run the assignee of the run's pull request**, with or without screenshots.
- **`--attach` needs gh 2.99.0 or later**, which **The start check** in `worktree.md` has confirmed, and it works on GitHub.com and GitHub Enterprise Cloud.
- **Run it from `<WORKDIR>` and pass the same relative paths the report uses.** gh replaces a path the body already references with the uploaded URL, and appends the attachment when it finds no reference. `./before.png` in the body and an absolute path on the flag do not match, so the images land at the bottom in the wrong order.
- Alt text follows the path after `#`. Left out, the filename becomes the alt text. Write what the picture shows.
- Videos attach the same way and render as a player, without alt text. Use one to show a sequence of interactions.
- Fifty files per command. A failed upload still creates the pull request and only sets a non-zero exit code. **Check the exit code and read the body back.** Reattach what fell out with `gh pr edit <number> --attach`.
- **Give every portrait shot, taller than it is wide, a width of 300px**, because at full width a phone screen fills the page. After the upload, since gh replaces no `src` of an `<img>`, write the body that `gh pr view <number> --json body --jq .body` prints to `<WORKDIR>/body.md`, with each portrait `![<alt>](<uploaded URL>)` turned into `<img width="300" alt="<alt>" src="<uploaded URL>">` and nothing else changed, and run `gh pr edit <number> --body-file <WORKDIR>/body.md`.
- A screenshot still missing from the body after `gh pr edit <number> --attach` goes into **Report to the user** in `from-issue.md`, with its path.

When the push fails, quote the error and go to the entry's ending, as the entry's file says. The branch and its commits stay in `<WT>`.

After `gh pr create`, whatever its exit code, because a failed upload still creates the pull request, or after the `gh pr edit` of an earlier one, look it up and record its number and `HEAD`:

```bash
$FLOW/scripts/flow.sh pull-request <WT>
```

- **`ok`**: `number` is `<m>`. When `gh pr create` exited non-zero, take the reattach step above. Then go to **The decisions**, and carry `url` into the entry's ending.
- **`no-pull-request`**: quote `message` and the error of `gh pr create`, and go to the entry's ending, as for a failed push.
- **`gh`**: run it once more. On a second `gh`, when `gh pr create` exited 0, quote `message` and carry on as on `ok` with the URL it printed, whose last part is `<m>`. When it exited non-zero, end as on `no-pull-request`.

## The decisions

It runs when `decisions` of `flow.sh status <WT>` is not null. In mode `ask` it is null, because the user approved or rejected the decisions during review: `flow.sh prompt <WT> decisions` and `flow.sh decisions` exit 1, and the entry's ending follows the pull request. It runs once the pull request exists, with `<m>` as its number. Seat a reads the whole change and names the design decisions in technology, infrastructure, database or delivery that the run made on its own, leaving out one that applies once and has no lasting effect, and each open question it answered, and `flow.sh decisions` files each one as an issue labelled `decision`, or under `pr` writes each one in full into the pull request body under `## Run decisions` and files no issue. **Nothing here holds the pull request back or counts as a failed step of the finish.** A non-zero exit of `flow.sh decisions` is quoted for the entry's ending like a stop, and does not stop the run, because the pull request already exists.

Seat a of the review is still alive, at every level, and this is its last turn of the finish.

1. **Ask seat a.** Write its prompt:

   ```bash
   $FLOW/scripts/flow.sh prompt <WT> decisions
   ```

   `SendMessage` its line to seat a. When no seat a is left, start `annetaan:workflow-reviewer`, as seat a, with the line (**The prompts** in `SKILL.md`). When the seat returns and `<WORKDIR>/decisions.md` does not exist, send the same line once more.

   When an earlier finish left a `<WORKDIR>/decisions.md`, seat a rewrites it for the whole run and keeps the title of each entry that still stands, so step 2 files only the new ones. Its report names each entry it took out because a later commit took the decision back. Keep those titles for the entry's ending: `flow.sh decisions` closes nothing, so under `issue` the issue of such an entry is still open.
2. **Deliver them.** Give this Bash call a `timeout` of 600000, the longest there is, because it draws the figures and uploads them.

   ```bash
   $FLOW/scripts/flow.sh decisions <WT> <m>
   ```

   - **`ok`**: keep `filed` under `issue`, or `reported`, the entries the body now carries, under `pr`, for the entry's ending. Each holds `missing`, the figures its text stands without, each with its `figure` and `why`. **A missing figure is no failed step**: the decision is filed, and nothing is run again for it. An empty `filed` or `reported` means the run made no decision to report.
   - **`malformed`**: `SendMessage` the seat one line that forwards `message` and names `<WORKDIR>/decisions.md`, and run step 2 once more when it reports. With no seat a left, take step 1 again instead, then step 2: this delivery has filed nothing yet, because the lint runs before any `gh` call.
   - **`malformed` a second time, `no-decisions`, `gh` or `no-run`**: keep `message` for the entry's ending, and go on.

Whatever step 2 printed, an auto run goes on to `auto.md`, and any other run to the entry's ending.
