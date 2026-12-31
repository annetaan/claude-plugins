# Review files

> `$FLOW` in this file is the directory it is in, `<skills>/workflow`, written out as an absolute path in a command.

The review rounds run through Markdown files under `<WORKDIR>/review/`. The review seats, `flow.sh round` and the
implementation session each write their own files. The directory is the whole conversation of the review, in order, and
it stays next to the work report. The seats' probes sit beside it, under `<WORKDIR>/seats/` (see **A probe**), and so do the drafts `flow.sh verify` writes and the
judgement files, `<scope>-round-<r>-judgement.md`, under `<WORKDIR>/drafts/` (see **A draft**
and **A review round**).

**`$FLOW/scripts/flow.sh --help` gives the shape of every file below that a session writes, and what each
subcommand prints and where it stops.** `flow.sh lint` and `flow.sh round` name each fault with the fix that says what
to write. This file holds what takes judgement.

## Names

`<scope>` is `task-<k>`, task `<k>` of `<WORKDIR>/plan.md`, or `merge`, a merge that resolves conflicts.

| File | Written by |
| --- | --- |
| `<scope>-round-<r>-<seat>.md` | a seat, what it found in round `r` |
| `<scope>-round-<r>.md` | `flow.sh round`, round `r`, from the draft and the judgement |
| `<scope>-round-<r>-reply.md` | the implementation session, its answer to that round |
| `<scope>-evidence.md` | the implementation session, what it ran before the first review |
| `<scope>-round-<r>-evidence.md` | the implementation session, a full pass after fixes to round `r` |

The `merge` files here belong to the current merge alone. Before `worktree.sh sync` starts another merge in the same
run, it moves those of the merge before it, with `<WORKDIR>/merge.md` and the drafts, to `<WORKDIR>/merges/<n>/`, `<n>`
from 1, under the same names, so the rounds of the next merge count from 1.

Keep these names, and `log.md` for the work report. Claude Code refuses a Write from a sub-agent when the name of the
`.md` file starts with `report`, `summary`, `findings` or `analysis`, in upper or lower case, and no setting turns that
off.

## An evidence file

- Every entry of `## Acceptance criteria` carries the criterion and its label as the design wrote it, and the after-run. A `- before:` line holds the run before the code changed, when the implementation session ran one, and never stands in for the after-run. `not run:` is for a missing environment only.
- `## Flows` holds every flow the design names and the flows of each reader in the design's `### Shared state`.
- `## Reproduced first` is for a bug fix only. `saw:` holds three lines at most.
- `## Mentions` judges each path and name in the `mentions.json` of `flow.sh mentions`, as the lint's fix says.
- The newest evidence file of a scope is the one for the latest round. The seats read it first, and `log.md` reads only that one of each scope. The evidence of a task holds every criterion of its detail, and the evidence of the last task of `<WORKDIR>/plan.md` also every acceptance criterion and every flow of `<WORKDIR>/design.md`, because only its tree is the whole change. The evidence of a merge holds every criterion of `<WORKDIR>/merge.md`.

## A probe

A probe is how a seat runs code. It is a directory `<WORKDIR>/seats/<seat>/<name>/` that holds:

- `run.sh`, which runs from the root of the seat's worktree: the run's working tree at a snapshot, with the probe's `tree/` copied over it
- `tree/`, when the probe needs files: a failing test, a fixture, each at its repository path

`run.sh` exits non-zero exactly while the failure it proves shows, and 0 once the failure is gone. `flow.sh verify` sorts the findings by that exit alone, so a probe that only prints what it found exits 0 and its finding is dropped. `flow.sh run <WT> <seat> <probe dir>` runs it on a clean snapshot of `<WT>` as it is at that moment, and a probe that installs dependencies once serves every later run of that seat.

## A seat file

A seat writes this file under `<WORKDIR>/review/`, once per round. It holds what the seat proved by a run, and no verdict.

- `Command:` is the `flow.sh run` line the seat ran, with real paths. `flow.sh verify` runs it again word for word for the main session, and the implementation session runs it after a fix. `Printed:` is the exit and the decisive lines, three lines at most. `Required:` is what the design or its criteria require.
- A search that is a finding is a probe too: its `run.sh` holds the search, followed by `test $? -eq 1`, so that the probe exits 1 while the search finds something.
- `## Not run` holds each `not run:` entry of the evidence file that the seat could not run either, with the reason.

## A draft

`flow.sh verify <WT> <scope>` writes `<WORKDIR>/drafts/<scope>-round-<r>.md` for the round `flow.sh status <WT>` prints, and overwrites a draft that is already there. The main session judges from it:

- `## Earlier findings` holds one line per finding the last round left open, run again with the `Command:` of the round file that raised it: `resolved` on exit 0, otherwise `stands`, and `stands again` when the finding stood in an earlier round. A finding whose reply is `disagree` ends with `; reply: disagree`.
- `## New findings` holds each finding of the seat files whose run exits non-zero, with the next id `R<r>.<n>`, `Found by:` its seat, and `Printed:` from the run.
- `## Dropped` gives per seat the findings that exited 0 and those whose command could not be run again, with the reason, `command` when the `Command:` is not one `flow.sh run` line. A seat the level runs with no file reads `- <seat>: no seat file` and is listed in `dropouts`.

## A review round

The main session writes the judgement file `<WORKDIR>/drafts/<scope>-round-<r>-judgement.md` with Write, `<r>` being the round `flow.sh verify` prints, unless `verify` judged a round with nothing to judge and wrote it itself. From the draft and the judgement, `flow.sh round` writes the round file and its verdict. The main session writes nothing else of the round.

- `Seats:` names the model each seat ran on. A fallback (seat `b` on opus) and a dropout (a seat that returned no report) are said here.
- A `## Keep` entry is one finding of the round. `Required:` is what the design or its criteria require, and `Breaks:` what the failure breaks in the intent. Findings with one root cause are one entry. Its first id gives the title, `Command:` and `Printed:`, and `Found by:` is the union of the seats of every id named.
- A `## Drop` entry is a finding the main session leaves out because the failure does not break the intent, with the reason. In mode `ask`, a `Decision:` finding the user approved is a `## Drop` entry too, its reason `approved by the user: <its title without Decision: >`, and one the user rejected a `## Keep` entry.
- `## Earlier` has one `stands` line for each draft line that says `stands` or `stands again`, with the reason. It has a `resolved` line only for a draft line marked `; reply: disagree`, when the disagree's reason shows that the failure does not break the intent.
- `## Not run` holds what no seat could run.

The round file numbers the kept findings `R<round>.<n>` from 1 again, and an id never changes. A finding points with a path and a symbol, never a line number.

**`approve` is written when nothing is kept, no earlier finding stands, and the evidence of the latest code change exists.** Otherwise the verdict is `changes-requested`. The latest code change before round `r` is the newest reply `<scope>-round-<j>-reply.md`, `j` below `r`, that holds a `fixed` line, because only a fix changes code. When there is one, `approve` needs `<scope>-round-<j>-evidence.md`, which the reply's own lint already asks for as `no-evidence`. When there is none, it needs the evidence written before round 1, `<scope>-evidence.md`.

## A reply

One line per finding the round left open: `fixed` with what changed, or `disagree` with the reason. A `fixed` line carries `ran:` and `saw:` of the finding's command, run after the fix, then `siblings:` and `saw:` of the search for the finding's kind elsewhere, and a reply that changed code has a new evidence file beside it. A finding with `disagree` stays open, and the main session decides in the next round against the design. The line for a `stands again` finding also carries `assumed:`, what both earlier answers took for granted.

## The decisions file

At the finish of a run with `decisions` `issue` or `pr`, seat a writes `<WORKDIR>/decisions.md`, next to `log.md` and outside `review/`, and `flow.sh decisions <WT> <m>` files one GitHub issue labelled `decision` per entry, pointing at pull request `<m>`, or under `pr` writes every entry into the body of `<m>` under `## Run decisions`, each heading one level deeper and the parts of each entry folded under its title. An entry has seven parts, from `### Background` to `### To overturn it`, and its title starts with its scope. One of the first five parts may show a figure, the line `![<alt text>](./figures/<name>.html)`, whose HTML seat a writes to `<WORKDIR>/figures/<name>.html`, and `flow.sh decisions` draws it and attaches the picture, or says in the body that it is missing. The headings are fixed and in English. The text is in the repository's language. `Area: question` is an open question the run answered itself, one entry per `Answered: ... (by model)` line of `<WORKDIR>/design.md`, which the lint counts. `### To overturn it` holds a full `/annetaan:workflow` request a human can run as it is. A run with nothing to report writes `# Decisions` followed by `None.` alone.

## The lint

Each writer lints its own file as the last step before it reports, and fixes the file until `ok` is true: the seat its seat file, seat a its `decisions.md`, the implementation session its evidence file and its reply. Each reason of `flow.sh lint <file>` carries its `code` and the `fix` to apply. A round file is final once `flow.sh round` wrote it, and every other review file once its writer has reported: nobody edits it after that, its writer included. The lint reads the file, its siblings, the sizes of the files in `figures/` for a `decisions.md`, and the work directory's `mentions.json`, and nothing else: no draft, no `run.json`, no git, no probe.

A round leaves open the ids of its `## New findings` and the earlier entries it marks `stands` or `stands again`. `missing` and `assumed` of a reply read that one list, and so does `open` of `flow.sh status`.

The lint holds what a later reader parses: ids, sections, the five-word command, and the lines a reply and an evidence entry need. What takes judgement stays with the writer and the reader: whether a finding breaks the intent, the wording of `Printed:` in a seat file and its three-line cap. The lint checks the shape of a command and not its paths, so whether a command runs is found by running it.
