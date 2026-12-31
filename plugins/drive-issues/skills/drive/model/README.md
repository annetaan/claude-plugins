# The drive coordination model

`coordination.qnt` is a [Quint](https://quint-lang.org) model of how the drives on several machines share one repository
through GitHub. Two machines (`a`, `b`, each its drive's login), one person (`p`) and two issues (`1`, `2`) are enough
to reach every path below. `bash tools/model-check.sh` searches it with Quint's random simulator. `bash tests/run.sh`,
`bash tests/run.sh commit` and `bash tests/run.sh pull-request` run that search when the branch changes a `.qnt` model,
`pnpm-lock.yaml`, `.github/actions/quint-evaluator/`, `tools/model-check.sh`, `tools/model-check.ts`,
`tests/repository/model-check.model.test.ts` or a file one of them loads, directly or through another. The search is
random, so running `bash tools/model-check.sh` by hand looks at new traces. [The replay](#the-replay) compares the model
with the code. Paths here start at the repository root. A file named once with its path goes by its name alone after
that.

## What the model covers

Each tick of a drive (`tick` in `plugins/drive-issues/skills/drive/scripts/drive.ts`) refreshes its own machine comment,
then reads the comments, then reads the issues and plans from both reads as the code does, and then makes its `gh`
calls. Each of these is a step of its own, so the other drive, the person and the machines can act between any two of
them. The protocol parts follow, with the code each step stands for. The run a drive starts is any skill that keeps
[the contract](../../../README.md#what-a-skill-must-do-for-the-drive-to-run-it), so the parts about the run name
definitions of the model instead.

- **The claim** (`claimStep` and `claimWinner` in `plugins/drive-issues/skills/drive/scripts/pure/claim.ts`, `claimOf`
  in `drive.ts`): in a takeover, announce it and check it. Then read the issue, and write nothing unless this read shows
  it open, with neither `ask` nor `doing`, and assigned to no login but its own and the dead ones it takes over from.
  For an orphan, also write nothing unless this read still shows it assigned to the login and labelled `driving`.
  Otherwise remove the dead assignees in a takeover, add itself, and nothing else, and read the issue again. When its
  login is not on the issue any more, write nothing. When another login was assigned first, because both drives read the
  issue before either assigned itself, remove itself and nothing else. When the issue carries `doing`, a person took it:
  write nothing. When it carries `ask`, because another drive returned it meanwhile, remove itself and nothing else.
  Otherwise add `driving` when that read did not show it, and start the run. When a call from the one that adds itself
  on fails (`RecoverRead`), read the issue once more and remove itself, unless this read shows the claim complete, with
  `driving`, or a person's `doing`. No read of the claim asks for the mark (`claimable`): the tick that queued the claim
  read it.
- **The mark** (`isMarked` and `placeOf` in `plugins/drive-issues/scripts/pure/issue-set.ts`): `marked` is one fact for
  the label `auto` on the issue or on its parent and for the write access of its author. An issue is in the set
  (`inSet`) when it is claimable, which is open with no `ask`, and marked. A tick starts, takes over and claims back as
  an orphan only what is in the set. A run goes on when the mark leaves its issue.
- **The deps lock** (`depsLockOf` in `plugins/drive-issues/scripts/pure/deps-dashboard.ts`, `lockTaken` and `lockKept`
  in `plugins/drive-issues/skills/deps/scripts/deps.ts`): a deps run is held by a machine, opened in a tab by that
  machine's drive or run by the person by hand under that machine's login. It takes the lock in two steps: read the
  comments, stop when a live lock shows, otherwise delete the lapsed ones and post its own; then read again, and hold
  only when the lowest live comment is its own, otherwise delete it and stop. The judge spans any number of clock steps.
  Before the run writes, it checks that its comment is still there, live and the lowest, or deletes it and stops, then
  refreshes it and writes, and the release deletes it. A comment lapses 10 minutes, two steps of the model's clock,
  after its last refresh.
- **The drive's reading of the lock and of the attempts** (`depsLocked` in `drive.ts`, `depsPhase` and
  `depsStartCounted` in `plugins/drive-issues/skills/drive/scripts/pure/pick.ts`, `triesOf` in `deps-dashboard.ts`): a
  tick reads the lock with the comments and starts neither deps nor a run while a lock is live, whoever holds it. It
  opens a deps tab with no lock of its own. A deps run that holds the lock first counts one attempt for every issue it
  has to judge, in the dashboard's body. An edit of the issue sets the count back to 0, and so does a run that writes,
  for the issues it judged. The drive keeps a count of its own in its terminal (`starts`): one start for every issue the
  tick reads as not judged, each time it starts deps, whatever that run then does. Only an edit of the issue, and a
  drive started again, set it back to 0. A drive starts deps only for an issue that both counts show fewer than
  `DEPS_TRIES` times, and otherwise goes on with the issues that are judged. The tick that closes a deps tab starts no
  other one.
- **The plugin versions** (`isStale` in `plugins/drive-issues/scripts/pure/stale.ts`, `depsStartsIn` in
  `plugins/drive-issues/skills/drive/scripts/pure/memory.ts`): each machine has the plugin version its drive runs
  (`version`) and the plugin version of the deps it starts (`depsVersion`), and each issue the version that wrote its
  record. All of them are drawn at the start. A deps run keeps the version it was started with and writes it into its
  record. Two versions read one text differently. So a drive reads an issue as not judged when its text changed since
  the last judgement or its record is of another version, and a deps run judges what is not judged in its own version,
  not in the drive's. The count in the dashboard's body is of the version that wrote it, and any other version reads it
  as 0. So is the drive's own count (`counted`).
- **The move to a newer version** (`stepOf`, `candidatesOf` and `newestKnown` in
  `plugins/drive-issues/skills/drive/scripts/pure/move.ts`, `newerCopy` and `servedBy` in `drive.ts`): a heartbeat, a
  deps lock and what the last finished deps run left each name a plugin version. A tick takes the highest of the ones it
  reads on heartbeats that are not silent, on the live lock and from the last run, of the installed version and of the
  version its drive worked in before (`label`). In the code, one that is missing, malformed or of a working tree counts
  for nothing. While the highest is above the drive's own, the tick starts nothing (`behind`) and judges its terminals
  as always. The marketplace gets a newer version (`releases`), up to `NEWEST`. A machine gets it installed
  (`installs`), by its drive's update or by the person. An update that fails changes nothing, so it is that step not
  happening. Between two ticks a drive goes on in the installed version, or in `label` when that is higher (`movesUp`).
  When a newer copy does not come up (`comesNotUp`), the copy the drive was opened with (`opened`) works, and `label`
  stays. A drive started again is opened with the installed version.
- **The issues left to others** (`dealt` in `plugins/drive-issues/skills/drive/scripts/pure/deal.ts`): a tick leaves any
  subset of the issues it could start to the other drive. Its own orphans it never leaves, and it starts them first.
  Every outcome of the order between the members, of an issue that keeps its place, of passing over a member with no
  fresh reading and of the 15 minutes is such a subset.
- **The standing of an issue** (`standingOf` in `plugins/drive-issues/skills/drive/scripts/pure/standing.ts`, `surveyOf`
  in `pick.ts`): each tick derives one standing per issue from the issue's assignees and labels, the terminals of its
  own clone, the silent machines and the announcements, and stores it nowhere. Whether a drive holds an issue is read
  from the issue alone: its login and `driving`. The `Issues:` line of a machine comment (`runElsewhereOf`) only keeps a
  run of another drive out of the list of issues that hold back others, and names it as the run an issue waits for
  (`runWaitsOf`). No start or write on an issue depends on it, and the model leaves it out. On the dashboard neither
  list counts an orphan of a drive among the issues held back (`sharedCandidatesOf`), because the other drives cannot
  tell one from a run and every drive has to render the same body. For the same reason the waits there are read as a
  drive with no login and no terminal reads the issues (`sharedSurveyOf`). The report of a drive counts its own orphans,
  and names no such issue while the drive is stopping.
- **The heartbeat and the takeover** (`heartbeatAt`, `silentMachinesOf`, `takeable` and `contestedIssuesOf` in
  `plugins/drive-issues/skills/drive/scripts/pure/dashboard.ts`, `claimStep` in `claim.ts`): each tick starts by
  refreshing its heartbeat and ends by writing it. A heartbeat older than 15 minutes, three steps, marks its machine
  dead, and every issue that carries `driving` and only dead logins can be taken over. The other drive announces the
  takeover in its own heartbeat, reads the heartbeats again, and only when the machine is still dead, and its heartbeat
  does not give the issue back, and no person took the issue, removes it from the issue and claims it. An issue whose
  return stopped halfway carries `ask`, `driving` and the login, and no terminal holds it. It starts again once the
  person removes `ask`. A drive started again claims back the issues that carry its login and `driving` (its orphans),
  except one the other heartbeat announces it takes from this login: it closes its run on it and starts none. No drive
  starts an announced issue that is assigned to nobody, because the announcing drive may still remove the login it
  named. Each side writes before it reads the other's heartbeat, so at least one of them sees the other.
- **The judging of terminals** (`outcomeOf` in `pick.ts`): finished, superseded, released, cut, asks, error, ended and
  exited, from the terminal's state and the issue's. A run whose turn ends after its issue closed is finished, whether
  the run merged or stopped with nothing merged, and one whose turn ended before that is a stop. A deps tab is judged by
  its state alone. A run on an issue that carries `doing` is superseded. Before a tick judges, it takes `driving` off
  every issue that carries both labels, and no drive starts or takes over an issue that carries `doing`.
- **The cut** (`cuts` in the model, `cutItsIssue` and `waitsForItsParts` in `pick.ts`): a run may cut its issue into
  planned issues once, while its login holds it alone, and is done then (`CutDone`). In the model this is one step,
  which marks the issue as cut and blocks it. On GitHub the mark is a sub-issue that carries `planned`: `readGithub`
  takes any open one, and `cutAtOf` one of the own login without `ask`. The drive judges such a run `cut` when it is
  done or its session exited, and releases it as it releases a closed tab, with no comment and no `ask`. No tick starts
  a blocked issue. A cut issue that is blocked holds back no files, also as an orphan or a silent machine's issue. One
  step merges all of its planned issues (`partsMerge`), and any drive can start it again from there.
- **The return, the release and the finish** (`giveBackStep` in
  `plugins/drive-issues/skills/drive/scripts/pure/give-back.ts`): the return and the release first announce the
  give-back in the drive's own heartbeat and read the heartbeats. When the other heartbeat announces it takes the issue
  from this login, the drive writes nothing on the issue and closes the tab. Otherwise it checks `claimOf`. The return
  then comments, adds `ask`, and removes itself and `driving`. One that lost the issue removes only itself. The release
  removes itself and `driving` in one edit and adds no `ask`. Each removes its terminal last, so one that failed has a
  terminal left and the next tick tries it again. When the last edit of a return failed halfway and the issue carries
  `ask` and is assigned to nobody, the next tick finishes it: once it finds the comment of this run's return, it
  announces the give-back again, reads the issue and removes the `driving` that is left. A release whose edit took only
  its login off leaves nothing to write, and the next tick removes the terminal. On an issue that carries `doing` all
  three write nothing and close the tab. The other drive takes over no issue a silent heartbeat gives back, and both
  sides write before they read, so at least one of them sees the other.
- **A `gh` call that fails** (`attempted` in `drive.ts`): the next call of a drive fails, with nothing of it applied,
  all of it applied, or only the assignee or only `driving` of an edit that changes both. What is left of that issue's
  steps is dropped, the tick goes on with the next issue, and a claim is taken back as above. A failed edit of the
  heartbeat ends the tick.
- **The run's start check** (`started` in the model): a run in a drive's tab reads its issue before it works. An open
  issue that is assigned to its login alone and carries `driving` and not `doing` is the drive's: the run writes nothing
  there and works as a driven run (`driven`). Otherwise the drive holds the issue no more. On an open issue that is
  assigned to its login alone, or to nobody and carries no `ask`, the run goes on as a person's: it assigns its login
  and adds `doing`, and its drive ends it as superseded. The model does both writes in one step. The run stops on any
  other issue.
- **The owner check and the merge** (`ownerChecked`, `merged` and `inConflict` in the model): a driven run reads its
  issue once more right before each try of the merge. It goes on only when the issue is open, assigned to its login
  alone and carries `driving` and not `doing`, and otherwise ends with nothing merged. A run that is not driven goes on
  to its merge with no read. The merge is a step of its own after the read, and closes the issue. It may put every other
  live run that touches the same file in conflict, on either machine. A merge from outside the two issues, a person's or
  that of a run on another issue, may do so to any live run. A conflict met after the read sends the run back to before
  it, so the run reads the issue again before it merges. One met earlier needs no step, because the read is still to
  come. How the run settles a conflict, and how often it tries, is the skill's own. A run that gives up stops like any
  other. A run works from the text it read at its start, so it keeps the touches of that text.
- **The touches and the pick's check** (`conflictingFiles` and `plannedFiles` in
  `plugins/drive-issues/scripts/pure/deps-graph.ts`, `pickedOf` in `pick.ts`): an issue touches a file by adding to its
  end (`Append`), in one named section (`Section`) or anywhere (`Wide`), and a record can also say that the part is not
  known (`Unknown`). Two touches of one file conflict when either is `Wide`, or when both name the same section. An
  issue holds what a run on its text changes (`touches`) and what deps says for that text (`judged`), which for some is
  `Unknown` or `Wide` while the run changes one section. A deps run that writes records what it says of each issue's
  text now, and draws no edge for a conflict. A run that works posts its design (`designs`), which names what the run
  changes (`designed`), and an edit of the issue ends it. An issue is compared by its design when it has one, and by its
  record otherwise (`plannedOf`). A tick picks its own orphans first, then the issues of a silent machine, then the free
  ones. It starts none whose files conflict with those of an issue that is worked on, of one in an earlier rank, whether
  or not that one can start now, or of one picked before it. Which one goes first inside a rank is left out. An issue
  worked on counts also when it left the set, such as one labelled `ask` that the other machine still runs, or one
  whose mark was taken off while somebody is assigned to it.

One step of the clock is 5 minutes. A drive ticks one or more times in each step, as its ticks are 2 minutes apart.

Machines crash (their runs die with them), start again, sleep and wake. Their drives move to newer plugin versions. The
person takes an issue nobody holds by hand under any login, adds `doing` to an issue a drive holds under the same login,
removes `ask`, takes the mark off an issue or puts it back, closes an issue, also one a run works on, edits an issue so
that deps has to judge it again, which may change what the issue touches, and runs deps by hand on a machine, one such
run at a time.

The promises are invariants:

- `oneDepsRun`: at most one deps run writes at a time, counting only the runs whose machine has not slept since the
  run's last check of its lock. A run's writes take no clock step unless its machine sleeps.
- `oldRunStops`: on a machine that is awake and between two ticks, no live run works on an issue whose last tick read
  it assigned to others. Two machines may run one issue for a while, and this ends the older run.
- `mergesOnlyHeld`: every merge of a driven run follows an owner check that read the issue as open and held by its login
  alone. It promises nothing about a run that is not driven, which is a person's.
- `readsAfterConflict`: no driven run merges after a conflict without reading its issue again.
- `withinSlots`: a machine never holds more runs than its slots.
- `manualRunsUntouched`: an issue nobody held that a person took up by hand is never claimed, run or released by a
  drive.
- `runEndsWhenTaken`: an issue a person took from the drive of the same login keeps `doing`, and no run works on it on a
  machine whose drive has ticked in a later step.
- `takerStaysAssigned`: the person of the line above stays assigned, whichever drive acts on the issue, unless they took
  it between a drive's last read and the edit that takes their login off.
- `returnedToPeople`: an issue a drive returned carries `ask`, and neither `doing`, `driving` nor that drive's login.
- `noWriteOnLostIssue`: a drive writes nothing on an issue another login won.
- `noConflictingRunsWhenCurrent`: while no issue waits for deps to judge it again, no two runs on different issues
  touch files in a way that conflicts, unless one of the issues is in `raced`, opened beside a conflicting issue that
  was not under way when its tick read the issues, or in `moved`, edited while a drive claimed or ran it, or the two
  are a pair in `guessed`, opened side by side from a tick that read for either one a design, or with none a record, that is
  not what its run changes. Like the other promises about runs, it counts only machines whose drive has ticked since they woke.
- `noDepsLoop`: the drives that read the count in the dashboard's body, those of the version of the deps they start,
  together try one text of an issue fewer than 4 times while that count goes on: `DEPS_TRIES`, plus one for a second
  drive whose deps tab was already open. Counted are the runs started because of that text. Runs a person starts by
  hand are not counted here, and `depsStartsBounded` bounds the drives of another version.
- `depsStartsBounded`: no drive starts deps more than `DEPS_TRIES` times for one text because of that text alone.
  When a drive starts deps, its own count is below `DEPS_TRIES` for at least one issue it reads as not judged. The
  count of the others may pass the limit, because each start counts for all of them. The bound is per plugin version of
  the drive: a drive that moved reads another text in the same words, and counts from 0.
- `oldStartsNothing`: a tick that read of a newer plugin version than its drive's starts neither deps nor a run. It is
  about what the tick read: a newer version may appear between its read and its start.
- `neverLower`: no drive starts anything in a plugin version below one it worked in before.
- `startsOnlyMarked`: a drive assigns itself to an issue only from a tick that read the issue as marked. The mark may
  leave between that read and the start.
- `movesKeepRuns`: a move, and a newer copy that does not come up, changes no terminal of the machine.
- `cutOnce`: an issue is cut at most once.
- `cutNotAsked`: no run that cut its issue is returned with a comment and `ask`.

The paths are observations, so a model that drifts away from one fails the check: `claimLost` (a claim lost and taken
back), `claimByHand` (a claim dropped because a person took the issue), `claimSkipped` and `takeoverByHand` (a claim and
a takeover dropped before any write on the issue, because a person took it), `claimForestalled` and `claimGone` (a claim
dropped before any write on the issue, because another login is assigned, and because the issue is closed or carries
`ask`), `runEndedByTake` (a run ended because a person took its issue), `tookOver` (a silent machine's issue taken
over), `takeoverDropped` (an announced takeover dropped because the silent machine came back or gives the issue back),
`giveBackDropped` (a give-back dropped because the other machine announced the takeover), `yielded` (a machine back from
silence leaving an issue to the takeover under way), `orphanRestarted` (a drive started again claiming its own orphan),
`lockLapsed` (a lapsed lock taken by another run), `depsLockedOut` (a deps run stopped at its take because another run
held the lock), `depsLost` (a deps run that stopped before it wrote because its lock lapsed), `depsRetried` (a deps run
trying a text an earlier run failed on), `depsGivenUp` (a tick that goes on picking while an issue has used up its
attempts), `mismatchGivenUp` (a tick that goes on picking while only the drive's own count has given an issue up),
`driveMoved` (a drive that went on in a newer plugin version), `moveFailed` (a newer copy that did not come up),
`heldBack` (a tick that starts nothing because it knows a newer version, though deps or a run was due), `depsByHand` (a
person's deps run holding the lock while a drive starts nothing), `runSuperseded` (a run superseded on its machine),
`unmarkedRunGoesOn` (a driven run working on an issue whose mark was taken off), `unmarkedLeftAlone` (a tick that starts
nothing on its own orphan or a silent machine's issue because the issue is not marked), `returned` (a stopped run
returned), `released` (a run released by closing its tab), `cutReleased` (a run released
because it cut its issue), `cutResumed` (a claim of an issue that was cut, once its planned issues are merged),
`cutOrphaned` (a tick that meets a cut and still blocked issue as its own orphan or a silent machine's), `returnFailed`,
`releaseFailed` and `claimFailed` (a return, a release and a claim cut short by a call that failed), `returnFinished` (a
return that failed in its last edit finished by a later tick), `claimRecovered` (a claim that failed taken back),
`takeoverFailed` (a takeover that failed after the dead login was off), `claimReturned` (a claim undone because the
issue carries `ask`), `orphanGone` (an orphan left as it is because the claim's first read no longer shows it as one)
and `leftToOther` (a tick with a free slot leaving an issue it could start), `runsOverlap` (two machines running one
issue), `startedUndriven` (a run in a drive's tab that its start check made a person's), `runMerged` (a run merged),
`mergeRefused` (a run that ended at its owner check because its login no longer held the issue alone),
`mergeRefusedClosed` (a run that ended there because its issue was closed, though its login still held it alone),
`mergedInGap` (a merge of an issue that moved or was closed between the check and the merge, which no read can prevent),
`narrowRunsTogether` (two runs that touch one file without a conflict),
`mergedAfterConflict` (a run merged after it met a conflict), `conflictingRunsStale`, `conflictingRunsRaced`,
`conflictingRunsMoved` and `conflictingRunsGuessed` (the four kinds of conflicting runs below), and `designFreesWide`
(two runs side by side whose records conflict and whose changes do not, which no trace reaches when the pick ignores the
design).

Conflicting runs that are accepted: two runs on issues that conflict may work at once in four cases. No promise of the
code breaks, because such a pair costs a merge conflict, which the run settles or stops on.

- The records are stale (`conflictingRunsStale`): an issue was edited, and deps has not judged it again yet.
- Two drives picked from different reads (`conflictingRunsRaced`): the other issue was taken after the tick read the
  issues, and the claim reads only its own issue again.
- The issue moved under a claim or a run (`conflictingRunsMoved`): it was edited while a drive claimed or ran it, and
  deps has judged the new text since.
- The record did not say what the run changes (`conflictingRunsGuessed`): the text of one of the issues did not say
  which part, and its run had posted no design when the tick read the issues, so nothing held the two apart, and both
  change the same section.

### Pinned races

The code as it ships breaks some promises. Each such race is an observation the search must keep reaching, next to
the narrowed promise. A fix that closes the race makes the check fail until the observation leaves and the promise is
whole again.

No race is pinned now. `oneDepsRun` leaves out a run whose machine slept between its check and its writes by name,
under **What the model does not cover**.

### Weights and focus

Quint's simulator picks among the enabled steps at random, so `step` lists each kind of step as often as it should
happen: a drive's step twenty-four times, because one tick takes many of them, the clock eight times, a run's start and
a deps run's step six times each, a run's design (`runsDesign`) four times, a run's owner check or merge (`runsMerge`)
twice, the rest once unless the list below says otherwise. Other choices keep the search on the races:

- A machine whose heartbeat is 15 minutes old or more wakes or starts again five times as often as one whose
  heartbeat is fresh.
- A machine whose deps run holds the lock while it judges crashes twice as often as one whose does not.
- `peopleTakeDuringTakeover`, listed twice, lets a person take an issue from their own drive while another drive
  announces its takeover.
- A tick leaves a random subset of the issues to the other drive one time in `LEAVE_ODDS`, and otherwise leaves none.
- `drives` ticks a drive once per step of the clock, or again when a terminal has news. `drivesEarly`, listed once,
  ticks it again in the same step without news.
- `peopleEdit`, listed once, edits an issue so that deps judges it again one time in `EDIT_ODDS` that it is picked, and
  writes nothing otherwise.
- `peopleMark`, listed once, takes the mark off an issue one time in `UNMARK_ODDS` that it is picked, and puts a missing
  one back each time, so that most issues stay marked.
- `peopleClose`, listed once, closes an issue one time in `CLOSE_ODDS` that it is picked. No step opens an issue
  again.
- What an issue touches, and what deps says of it, is drawn from `TOUCH_ROLLS` rolls, at the start and at every
  edit. One roll of the 13 is `Wide`. In three others the run changes one section, and deps says `Unknown` in two of
  them and `Wide` in one.
- A merge puts the other runs on its file in conflict one time in two.
- `runsCut`, listed once, lets a run that works cut its issue, and `partsEnd`, listed once, merges the planned issues of
  one issue.
- `callsFail`, listed once, makes the next `gh` call of one drive fail.
- `othersMerge`, listed once, is a merge from outside that meets any run about to merge.
- The plugin versions are drawn from two one time in `VERSION_ODDS`, and are all the same otherwise.
- `drivesMove`, listed six times, moves a drive that can move, so that few ticks are held back. `versionsChange`, listed
  once, releases a newer version, installs the newest one on a machine, or lets a newer copy not come up. A release and
  a copy that does not come up each happen one time in `VERSION_STEP_ODDS` that they are picked, and write nothing
  otherwise. An install has no odds.
- At most one machine is down (crashed or asleep) at a time.
- A person takes at most one issue by hand per trace, and edits one issue at a time.

## What the model does not cover

- How a drive moves: `claude plugin list` and `claude plugin update`, the settings of auto updates, `up` of
  `plugins/drive-issues/skills/drive/scripts/drive.sh`, the 10 minutes between two tries, working trees, and the version
  a drive writes as needed. An update inside a tick is a step between ticks. `tests/drive-issues/drive-move.test.ts`,
  `tests/drive-issues/plugin-copy.test.ts` and `tests/drive-issues/drive.slow.test.ts` check them.
- The stop of a drive (`drive.sh stop`): the label that asks for it, the last tick and the stop taken back. To the other
  drives a stopping drive is one that starts nothing, as the model's `behind` is.
  `tests/drive-issues/drive.slow.test.ts`, `tests/drive-issues/drive-pick.test.ts`,
  `tests/drive-issues/drive-report.test.ts` and `tests/drive-issues/drive-coordination.test.ts` check it.
- The skills (`skills` in the settings file). The model has one skill, which every machine has. So it leaves out the
  labels that map an issue to its skill, an issue judged again because it lacks one, one handed back with `ask` because
  it carries several, what a machine lacks and says so in its comment, and both ways an orphan leaves without a run:
  released when its skill is not installed on its machine, and handed back when its labels are ambiguous. Both ways
  announce the give-back, read the comments and read the issue before they write, in the order of the model's release.
  In the model an issue is judged again only when its text changed. `tests/drive-issues/drive-pick.test.ts`,
  `tests/drive-issues/drive-deal.test.ts`, `tests/drive-issues/drive-coordination.test.ts`,
  `tests/drive-issues/drive-report.test.ts` and `tests/drive-issues/drive.slow.test.ts` check them.
- The dashboard bodies' content and rendering, which the drive edits with no lock, deps's own judging,
  `plugins/drive-issues/scripts/room.sh` and the usage windows, and Herdr.app.
- The Ready comments on the `queue-dashboard` issue (`plugins/drive-issues/skills/drive/scripts/pure/queue.ts`), which
  every drive writes with no lock. They change only which issue goes first. Two drives that post one at the same time
  leave two, and the next tick of either keeps the oldest. A drive that reads an issue between another drive's claim and
  its undoing ends the wait, which then starts again. `tests/drive-issues/drive-pick.test.ts`,
  `tests/drive-issues/drive-coordination.test.ts` and `tests/drive-issues/drive.slow.test.ts` check them.
- A run that stops at its start check on an issue it may take as a person's. For the drive it is a stop like that on any
  other issue.
- The order of the writes of a cut. A cut that stops halfway is a stop for the drive, like that of any other run.
- The planned issues themselves. The model knows only whether one of them still blocks the issue. That they start while
  the issue waits, and that a sub-issue older than a run's terminal is not that run's cut, is checked by
  `tests/drive-issues/drive-pick.test.ts`.
- The order between the members: the weekly spare, the age of a reading and the 15 minutes.
  `tests/drive-issues/drive-deal.test.ts` checks them.
- A third drive, which may take over an issue while a stopped machine still announces it.
  `tests/drive-issues/drive-pick.test.ts` checks that an announcement binds only the login it names.
- The cleaning after a lost run (`plugins/drive-issues/skills/drive/scripts/let-go.ts`), which goes by the pull requests
  of the lost run, and the label repair of a run that goes on
  (`plugins/drive-issues/skills/drive/scripts/pure/label-repair.ts`), which only a read that lags behind writes makes
  necessary. `tests/drive-issues/drive.slow.test.ts` and `tests/drive-issues/drive-let-go.test.ts` check them.
- A `gh` call of deps that fails. Two deps runs deleting the same lapsed lock comment get a 404 from GitHub, which
  `plugins/drive-issues/skills/deps/scripts/deps.sh` takes as deleted.
- The judge's one retry, a second call of the judge under the same lock, after which the run checks the lock again as
  after the first.
- A deps run that judges only some of its issues. The others keep their record and their count, which is the state
  an edit of one issue and a run that lost its lock leave.
- A deps run whose machine sleeps between its check of the lock and its writes. Its lock lapses while it sleeps,
  another run takes it, and both write. GitHub has no conditional write. `oneDepsRun` leaves such a run out by name.
- GitHub reads that lag behind writes: every read in the model sees every earlier write. A trial copy of the model let one kind of read at a time return GitHub as it stood a few writes earlier in the same step of the clock, as a whole earlier state. Where every read shows the earlier writes of its own process, a drive's tick, a run or a deps run, the comments of the `drive-dashboard` and `deps-dashboard` issues and a run's start check broke nothing. `claimOf` broke `takerStaysAssigned` the way the take of a person who adds `doing` below does, over a window longer by the lag. Where a read can also miss the writes of its own process, the heartbeats broke `noWriteOnLostIssue` and `returnedToPeople`, and the issues read broke `returnedToPeople` too. `oldRunStops` and `mergesOnlyHeld` held with every one of these reads late, its own writes missed or not: a late issues read only keeps the older run for a tick longer, and a late owner check can still let it merge, as in `mergedInGap`. GitHub documents neither the lag nor whether a read shows its reader's own writes. An orphan is claimed only after a fresh read of the issue shows the hold, so a late issues read alone writes nothing on an issue that is no orphan any more. #537 holds the trial and its replays.
- A drive that hangs while its runs keep working, which no comment on GitHub can tell from a dead machine.
- The window between a machine waking and its drive's first tick, which no protocol on GitHub can close. The
  promises about runs count only machines whose drive has ticked since they woke.
- A person who only assigns an issue to themselves, with no `doing`, while a drive claims it under the same login. It
  looks the same as the claim.
- A person who adds `doing` between a drive's last read of the issue and the edit that takes their login off: the
  release, the return or an undone claim of their own drive, or the takeover of another one. That is a few seconds, or
  longer when the machine sleeps in between. They lose the assignee and `doing` stays, so no drive starts the issue.
  After a takeover the other drive's login stays assigned, because its claim then reads the same as a take under that
  login. GitHub has no conditional edit. The model allows this take and `takerStaysAssigned` excepts it by name; the
  observation `takerUnassignedInGap` shows that it happens.
- A person who labels an issue nobody holds `doing` without assigning it, in the seconds between a claim's first read
  and its assignment. The drive starts nothing, but its login stays assigned.
- More than one file, a directory that covers a path, the files of `settled-files`, and the needs between
  issues. `tests/drive-issues/deps-graph.test.ts` checks them.
- The order inside a rank of the pick: the issue that unlocks the most first, then the fewest conflicts, the one issue
  that waited longest, once that is 12 hours, before the others, the place it keeps behind a drive's run, and the slot
  that an issue whose claim failed leaves to the next one. The model's two issues are drawn alike, so which goes first
  changes no promise, and a kept place only starts less. `tests/drive-issues/drive-pick.test.ts` checks them.
- The order between the ranks of the pick, and the rule that the tick closing a deps tab starts no other. The
  model follows both, and no promise breaks without them. `tests/drive-issues/drive-pick.test.ts` checks them.

## The replay

`bash tools/drive-replay.sh` lets Quint write traces of the model, gives the state before each decision to the
function that makes it in the code, and fails when the answers differ. It replays 50 traces from a pinned seed, and one
trace for each rare path, from a seed pinned for the definition that names it. `tools/drive-replay.ts` holds the
seeds. Each such definition is an observation but `orphanTakeover` (a drive taking a dead login off its own orphan and
starting it again). That one is a `val`, because some searches of `tools/model-check.sh` never reach it, and an
observation would fail them.

It compares, from the same comments and issues:

- What a tick decides before its first call, which the model keeps as the `survey` of the tick: the holder and the lapsed
  comments of the deps lock (`depsLockOf`), the silent machines and the contested issues (`silentMachinesOf`,
  `takeable`, `contestedIssuesOf`), and the outcome of each terminal, the standing of each open issue, the free slots,
  the deps phase, the issues to judge again and the ones taken by hand (`surveyOf` in `pick.ts`). The deps phase and the
  issues to judge again come from the drive's plugin version, the version of each record and of each count in the
  dashboard's body, and the drive's own count.
- Whether the tick is held back for a newer plugin version (`newestKnown` and `stepOf` in `move.ts`), from the versions
  on the heartbeats, the lock and the last run, the installed one and `label`, and that `plan` in `pick.ts` then starts
  nothing. `REQUIRED` asks for a tick held back while something is due.
- What the tick queues from it: what happens to each terminal (`wayOf`) and how each claim starts (`claimStep`).
- What each read inside a claim or a give-back leads to (`claimStep`, `claimWinner` and `giveBackStep`).

`tools/drive-replay-state.ts` holds the only translation from the model's state to the code's types. Heartbeats,
locks and the drive's own count go through the text the code writes and parses. A failure prints the seed, the step, the machine, the decision,
its input, the model's answer, the code's answer, and a `Replay:` line. Run as printed, it replays that one trace and
exits 1 while the two still differ. `--seed=<0x...>` with any other seed replays a new trace.

The replay also fails, with the name, when no trace reaches one of the answers `REQUIRED` in
`tools/drive-replay-decisions.ts` lists. Give the batch another seed, or aim a trace at that answer. When a change to
the model moves a rare path to another trace, the replay searches on and prints the seed it found, to pin instead.

`bash tests/run.sh`, before a push, and `bash tests/run.sh pull-request`, in CI, run it when the branch changes a `.qnt`
model, `pnpm-lock.yaml`, `.github/actions/quint-evaluator/`, `tools/drive-replay.sh`, `tools/drive-replay.ts` or a file
that one loads, directly or through another. The pre-commit hook never runs it.

It leaves out:

- The pick and its order beyond that, the touches, a run's start check and owner check, and deps's own steps.
- What a `gh` call writes, and the order of the calls.
- The return comment a return tries again. The code finds the comment of its first try and writes no second one, and
  the model repeats the step, because a second comment changes nothing any promise reads.
- Inputs no trace gives: two live locks in one read, because the model's `Take` reads and posts in one step, several
  assign events of one login, logins in other letter cases, and a run that works again after it asked.

## Running it

`bash tools/model-check.sh` searches every tracked `.qnt` model, and `bash tools/model-check.sh <model.qnt>` one
model. A search fails when an invariant breaks, when an observation is never reached, or when a model declares no
invariant or no observation. A broken invariant also prints a `Replay:` line, the same script with `--seed=` and
the model's path. Run as printed, it replays that one trace state by state and exits 1 while it still breaks.

Before the search, the check parses the model and fails when a guard reads a roll, a `nondet` drawn from a range such as
`1.to(4)`. Quint draws a roll from a small range again when a guard refuses it, until the step applies, so its odds do
not hold. Let the roll decide what the step writes instead. A replay with `--seed=` skips this check.

The first search downloads Quint's Rust evaluator from GitHub into `~/.quint`, or into `QUINT_HOME` when it is set.
CI fetches it beforehand with the workflow run's token (`.github/actions/quint-evaluator`), because Quint's own
download sends no token.
