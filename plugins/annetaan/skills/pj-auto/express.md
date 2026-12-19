# Express mode

> This file is read by the main session of a drive invoked with `mode=express` in its args, as `/annetaan:ex-pj-auto` invokes it, and again after a context summary when the last `drive` line says `express`. The paths it uses are the ones **Paths: `$AUTO`** in SKILL.md gives.

The `mode=express` token sets the mode of this drive only, as `level=<level>` sets its level. An express drive asks
the user nothing. An open decision on a sub-issue holds back that issue and the issues that wait on it, and the drive
goes on with every other ready issue. Each section below replaces the step or section of the same name in `SKILL.md`,
except **The prompts**, which adds to the step files.
Every other step runs as written: a parent's open or contradictory decision, the round cap, `no-progress`,
`doctor-cap`, a step that ends `stop` and the user saying stop still stop the drive, and the drive still never
merges the project's pull request.

## The project

Rule 4 of **Picking the project** in `shared/between-skills.md` asks nothing: it takes the recommended candidate, the
lowest-numbered one, and prints `#<P> <title> (the lowest-numbered candidate)`. When there is no recommendation,
because the number given points at no candidate, or when the list of candidates is empty, the drive stops with that
line.

## The opt-in

After `level.sh show` of **The level**, when `express` of its JSON is `false`, say
`express mode is off in this repository: it needs express: true and decisions: issue or pr; /annetaan:settings sets both` and stop. Nothing has been written at that point.

## What comes next

Every `project.sh <P> --next` of the drive, in step 3 and step 5 of **The drive** and after a context summary,
carries `--express`:

```bash
<plugin>/scripts/project.sh <P> --next --express
```

Its line carries `held` (`shared/state.md`, **When an issue is workable** and **What comes next**): the issues passed
over because they wait on the user, each with its `why` (`decisions`, `contradictory` or `behind`) and `on`, the held
issues it waits on. `next` `user` with `why` `held` means every open issue left waits on the user. Keep the `held`
of the last read for **The digest** and **The report**.

## The approval

Print the summary of step 4 of **The drive** as the start message, with what express changes:

- nothing is asked, neither this approval nor the rules question of **The start** in `steps/issue.md`
- an open decision that cannot be taken back holds back only its issue and the issues that wait on it, and the drive
  goes on with every other ready issue
- the drive posts one `**[pj-auto]** Drive digest` comment on the parent before it ends
- the drive does not merge the project's pull request; `/annetaan:ex-pj-auto` does, after the drive

Ask nothing. Then print `drive #<P> express`, or `drive #<P> express once` with `once`.

## The prompts

The prompt of the planner, of the project reviewer and of every issue writer, in the split step and in the doctor
step, on `agy` too, ends with one more line, after a blank one:
`Express: nobody reviews a pull request of this drive before it merges.`

The `flow.sh begin` command of `steps/run-issue.md` carries `--express`, so that the prompt of the run's design
session says the same of its pull request.

## The decision wait

After each `--next` read, open a wait for each issue that holds an open decision the user has to tick:

- for the parent when `next` is `user` and `why` is `decisions`
- for each entry of `held` whose `why` is `decisions`

```bash
<plugin>/scripts/issue.sh decision-wait <P> start <issue>
```

Then close the waits whose issue has no open decision left:

```bash
<plugin>/scripts/issue.sh decision-wait <P> end
```

A held issue waits on the user while the drive goes on, so its wait opens when it is first held, not when the drive
stops. An open wait for an issue stays as it is. Keep `started` and `closed` for **The report**, as `SKILL.md` says.
A `stop` with `closed` changes nothing and is not reported. A non-zero exit is quoted in the report and does not stop
the drive.

## The digest

Before **The report**, post one comment on the parent for this drive. Write `$TMP/digest.md` with Write, in the
repository's language, readable in a few minutes. Its first line is `**[pj-auto]** Drive digest`, and it has three
parts:

1. **What merged in this drive**: each sub-issue an issue step closed, with its pull request URL and the URL of each
   `decision` issue its run filed, or with `decisions` `pr` each title its pull request reports under
   `## Run decisions`, and the project's pull request URL when a project-pr step opened it.
2. **The decisions a model ticked**: each entry of `parent.modelDecisions` of a `project.sh <P>` read taken now, that
   is not `overturned`, as `<parent URL> D<n> <question>: <option>`, and that ticking another option on the parent
   overturns one until the project's pull request merges. `None.` when there is none.
3. **What waits on you**:
   - each entry of `held` of the last `--next` read, by its issue URL: for `decisions` its open decisions `D<n>` to
     tick, for `contradictory` that one box is to be left ticked, for `behind` the issues of `on` it waits on
   - the parent's open decisions, when the last `--next` read is `user` / `decisions` or `user` / `contradictory`
   - the project's pull request at `url`, when the last `--next` read is `user` / `merge-project-pr`
   - the line of a step that ended `stop`, `no-progress` or `doctor-cap`
   - `Nothing.` when none of these holds

```bash
<plugin>/scripts/issue.sh comment <P> --body "$TMP/digest.md"
```

A `stop` with `closed`, or a non-zero exit, is quoted in the report and stops nothing.

## The report

As **The report** in `SKILL.md`, with two changes:

- the next action for `held`: tick the open decisions of each issue in `issues`, or leave one box ticked on a
  contradictory one, then `/annetaan:ex-pj-auto <P>`; a decision with a `Try it:` line can be tried first with
  `/annetaan:try-it <issue URL> D<n>`
- every other next action names `/annetaan:ex-pj-auto <P>` where `SKILL.md` names `/annetaan:pj-auto <P>`, and
  `merge-project-pr` names `/annetaan:ex-pj-auto <P>`, which merges the project's pull request and cleans up
