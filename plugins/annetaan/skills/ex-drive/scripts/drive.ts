import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { mainWorktree } from "../../../scripts/clone.ts";
import {
  environment,
  run,
  saidBy,
  type RunOptions,
  type RunResult,
} from "../../../scripts/command.ts";
import {
  bodyEdited,
  commentDeleted,
  commentEdited,
  commentPosted,
  commentsOf,
  keptDashboard,
  labelEnsured,
  lowestOpenDashboard,
  type DashboardSpec,
} from "../../../scripts/dashboards.ts";
import { LABELS } from "../../../scripts/issue.ts";
import {
  DEPS_DASHBOARD_LABEL,
  DRIVE_DASHBOARD_LABEL,
  QUEUE_DASHBOARD_LABEL,
  originDefault,
  readGithub,
  repo,
  runOk,
  settingsAt,
  type Issue,
} from "../../../scripts/open-issues.ts";
import { levelOf } from "../../../scripts/level.ts";
import type { DriveRuns } from "../../../scripts/pure/level-file.ts";
import {
  installedCopy,
  ownVersion,
  updated,
  UPDATE_LIMIT_MS,
  type Installed,
} from "../../../scripts/plugin-copy.ts";
import { macSleep } from "../../../scripts/pmset.ts";
import { pause } from "../../../scripts/clock.ts";
import {
  CUT_COMMENT,
  DRIVE_HEARTBEAT_PREFIX,
  DRIVE_MARKER,
} from "../../../scripts/pure/comment-markers.ts";
import {
  DEPS_LOCK_TTL_MS,
  DEPS_TRIES,
  depsLockOf,
  lastRunOf,
  triesOf,
  type DepsLock,
} from "../../../scripts/pure/deps-dashboard.ts";
import { ROLE_LABEL, roleOf, type CoreDetail } from "../../../scripts/pure/drive-terminal.ts";
import { runDecisionTitles } from "../../../scripts/pure/decisions-file.ts";
import { field, isObject, parseJson } from "../../../scripts/pure/pr-checks.ts";
import { parseOrderSettings } from "../../../scripts/pure/order-settings.ts";
import { SETTINGS_PATH } from "../../../scripts/pure/settings-file.ts";
import {
  KEEP_DEFAULT,
  keepOf,
  type RoomLine,
  type WindowLine,
} from "../../../scripts/pure/room.ts";
import { IMPOSSIBLE_FILE, parseImpossibleFile } from "../../../scripts/pure/impossible.ts";
import { parseRecord } from "../../../scripts/pure/run-record.ts";
import { countOf } from "../../../scripts/pure/text.ts";
import { versionOf, versionText, type PluginVersion } from "../../../scripts/pure/version.ts";
import { ended, entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";
import {
  childRun,
  CLONE_LABEL,
  DEFAULT_RUNS,
  DRIVE_TAB,
  driveLabels,
  driveTerminalOf,
  HELD_LABEL,
  heldLineOf,
  KEEP_LABEL,
  keepLabelOf,
  localIsoOf,
  remoteName,
  lookFits,
  RUNS_LABEL,
  serveArgv,
  SHOWN_LABEL,
  shownOf,
  spaceOf,
  topicOf,
  ANSWERED_LABEL,
  FAILING_GAP_MS,
  FAILING_LABEL,
  FAILING_LIMIT_MS,
  failingOf,
  failingStep,
  turnOf,
  DEPS_STARTS_LABEL,
  depsStartsLine,
  depsStartsOf,
  movesLine,
  movesOf,
  MOVES_LABEL,
  PLUGIN_LABEL,
  STOP_LABEL,
  stopStateOf,
  UNSTARTED_LABEL,
  unstartedLine,
  unstartedOf,
  WINDOW_SILENT,
  windowSilent,
  POLL_SECONDS,
  WAIT_TURN_SECONDS,
  WAIT_CEILING_SECONDS,
  waitStep,
  type HcAnswer,
  type HeldLine,
  type WaitAnswer,
  type WokeBy,
  type AppSpace,
  type DriveTerminal,
} from "./pure/herdr.ts";
import {
  assignedTo,
  byHand,
  claimStep,
  claimWinner,
  holds,
  sameLogin,
  type Claim,
  type ClaimAction,
  type ClaimAt,
  type ClaimEnd,
  type ClaimNext,
  type Move,
  type TimelineAssignEvent,
} from "./pure/claim.ts";
import {
  contestedIssuesOf,
  heartbeatAt,
  HEARTBEAT_STALE_MS,
  machinesOf,
  MERGED_WINDOW_MS,
  othersOf,
  parseHeartbeats,
  renderDashboardBody,
  renderHeartbeat,
  runElsewhereOf,
  silentMachinesOf,
  snapshotOf,
  takeable,
  waitsForOf,
  type Announcement,
  type MachineHeartbeat,
  type Stop,
} from "./pure/dashboard.ts";
import {
  dealt,
  needsReading,
  PASSED_LIMIT_MS,
  READING_FRESH_MS,
  type Deal,
  type Weekly,
} from "./pure/deal.ts";
import {
  candidatesOf,
  comeFailed,
  isAbove,
  MOVE_RETRY_MS,
  newestKnown,
  seenIn,
  stepOf,
  whyOf,
  type Copy,
  type Labelled,
  type Moves,
  type Step,
} from "./pure/move.ts";
import {
  candidatesOf as startableIssuesOf,
  cleanupWaits,
  cutAtOf,
  holdingOf,
  holdWaits,
  LONG_WAIT_MS,
  plan,
  readinessOf,
  roundOf,
  sharedCandidatesOf,
  stillUnstarted,
  depsStartCounted,
  waitsOf,
  type CleanupTarget,
  type IssueEnd,
  type TickState,
} from "./pure/pick.ts";
import {
  queueChanges,
  queueOf,
  queueRowsOf,
  QUEUE_POSTS_PER_ROUND,
  readyComment,
  readySinceOf,
  renderQueueBody,
} from "./pure/queue.ts";
import {
  giveBackStep,
  wayOf,
  type ClosingAction,
  type GiveBackAction,
  type GiveBackAt,
  type GiveBackEnd,
  type GiveBackKind,
  type GiveBackNext,
  type Run,
} from "./pure/give-back.ts";
import { askOfLostReturn, type LabelEvent } from "./pure/label-repair.ts";
import { letGoOf, letGoStep } from "./pure/let-go.ts";
import { takenFrom } from "./pure/standing.ts";
import { addLetGo, cleanLetGo, dropLetGo, readLetGo } from "./let-go.ts";
import {
  renderReturnComment,
  RETURNED_PREFIX,
  returnContextOf,
  returnedSince,
  type ReturnOutcome,
} from "./pure/return-comment.ts";
import {
  hasEvents,
  localTimeOf,
  reportKeyOf,
  reportText,
  startText,
  STOP_MEANINGS,
  stopMessage,
  stopText,
  type Decision,
  type Digest,
  type FailedItem,
  type FailedStep,
  type FailingReport,
  type Going,
  type GoodReport,
  type LetGoNews,
  type Listing,
  type Merged,
  type Report,
  type Returned,
  type RoundEvents,
  type Started,
  type StopReason,
  type Subcommand,
  type Telling,
  type Versions,
} from "./pure/report.ts";

const UP_LIMIT_MS = 60_000;

const USAGE = `usage: drive.sh start [runs=<n>] [keep=<n>]   open the drive of this clone in the tab ex-drive of this Herdr.app space
       drive.sh stop                          ask the drive of this clone to end once its runs are done, from any session of the clone
       drive.sh serve                         run rounds until the drive has something to say, run only by the drive session in its own terminal
       drive.sh up                            say that this copy of the plugin comes up in the drive's terminal, run by the serve of an older copy

Each prints one JSON object and exits 0. Exit 1 is a usage error, or with start, stop or up an unexpected failure, with
"drive: <message>" on stderr. Every object of start, stop and serve but {"status":"stop"} is {"status","report"}: report is the
finished report in English lines, empty when there is nothing to say. Text from GitHub or from another tool stands in
it as a JSON string literal.

start   {"status":"started"|"restarted","report"}: the drive session runs in a new tab, with Remote Control.
        restarted: a drive terminal of this clone was there but its Claude Code had ended, so it was ended first.
        Either way the ended run and ex-deps terminals of this clone are removed first, so the new drive takes
        their issues over from their assignee and driving. Each removed run is first noted in annetaan-let-go.json,
        so a round cleans up after it when another machine took its issue meanwhile.
        The two arguments come in any order, each at most once.
        runs is how many runs go at once. Without runs=<n> it is drive-runs, a whole number from 1 in the front
        matter of ${SETTINGS_PATH} on origin's default branch, and ${DEFAULT_RUNS} without that line. A drive-runs that
        cannot be read stops with settings before anything is ended or opened, with runs=<n> too. Only a new drive
        reads it: a live one keeps its runs, whatever the file says.
        keep is the whole percent, 0 to 100, of the 7-day usage window that room.sh check leaves unused before the
        drive starts anything, ${KEEP_DEFAULT} without keep=<n>. It always leaves 20% of the 5-hour one. On a plan with
        no 5-hour limit the 7-day window alone decides. runs and keep live in the drive terminal's labels
        ${RUNS_LABEL} and ${KEEP_LABEL}. The label ${PLUGIN_LABEL} names the plugin directory
        the drive works from.
        {"status":"running","report"}: a live drive of this clone runs; runs=<n> and keep=<n> set its runs and keep,
        and keep=<n> also removes ${HELD_LABEL}, so its next round reads the usage at the new keep.
        When that drive is stopping, start takes the stop back by removing ${STOP_LABEL}, and report says so.
        When the drive ended meanwhile, start opens a new one beside the old tab.
        report also says how to keep this Mac awake, from the minutes of sleep under AC Power in pmset -g custom
        and the power source in pmset -g batt; without pmset the drive starts all the same.
stop    Takes no argument, needs neither Herdr.app nor GitHub nor the settings, and writes one label.
        {"status":"none","report"}: no live drive of this clone runs. It writes nothing.
        {"status":"stopping","report"}: the live drive carries ${STOP_LABEL}=asked now, or did already. The drive
        starts neither a run nor ex-deps from then on, and ends once its runs and its ex-deps are done. report names
        what it waits for, says that the drive sees the stop at its next look, within about ${POLL_SECONDS / 60} minutes, or that
        someone has to say anything in its tab when its session works on nothing, and that start takes the stop back.
serve   First it looks which copy of the plugin works. The session keeps the copy it was opened with, so that copy runs
        the serve of a newer one and prints its answer unchanged. The copies are the installed one, which claude plugin
        list names, the one ${PLUGIN_LABEL} names while its directory exists, and its own, the
        highest plugin version first. None below its own version or below the one in that label is asked. A newer one
        has to answer up within ${UP_LIMIT_MS / 1000} seconds first. When its up fails, the next copy is asked in the same call. When its
        serve ends with no JSON object, the call returns failing with an empty report, and the next call asks the next
        copy. ${MOVES_LABEL} keeps, as JSON, which copy failed when and why, and it is asked
        again ${MOVE_RETRY_MS / 60_000} minutes later. With no newer copy that comes up, its own copy works.
        The runs, their tabs and the labels runs and keep stay as they are in a move. The first round of the newer
        version that does not fail tells the move and writes ${PLUGIN_LABEL}.
        Then it runs rounds and returns once there is something to say. It runs a round at once when the turn herdr-core
        counts for the terminal is not the one in the label ${ANSWERED_LABEL}: the session was started
        or got a message since the last report. Otherwise it looks first, and so before every later round: it waits
        ${POLL_SECONDS} seconds, or until a run or ex-deps terminal of this clone ended a turn, blocked, erred or exited, a
        message came to its session, or the until of ${HELD_LABEL} came, at once when it is already past. It waits as the
        drive, and looks again every ${WAIT_TURN_SECONDS} seconds while no run of the drive lives.
        {"status":"message","report":""}: a message ended the wait. serve runs no round, so that the session reads the
        message first, and removes ${ANSWERED_LABEL}, so that the next call runs a round at once.
        It returns the report of a round
        - asked for by a new turn or a message before it: told in full
        - after news of a run or the held time of reason usage, when the round did not fail
        - that started, closed, returned, released after a cut, superseded or cleaned up after a run
        - that did not fail and states something else than ${SHOWN_LABEL} says
        - that found a newer copy to move to: its events alone when nobody asked, so that the next call moves
        and otherwise looks again. Before ${WAIT_CEILING_SECONDS} seconds have passed it returns the last round's status
        with an empty report.
        ${SHOWN_LABEL} is the sha256 of what the last told report of a round that did not fail stated:
        the status, the plugin version the drive needs and why it does not run it, the issues left, the held reason,
        keep and the until of usage, or the digest without its time, or what a stopping drive waits for, the issues told
        as holding back others, each with its labels, its assignees and what it holds back, and which step failed on
        which issue, without the error.
        A report nobody asked for that states what the label says tells only its events, and is empty with none.
        Without the label a report is told in full with the dashboard issue; otherwise a full report names the
        dashboard only with a digest.
        {"status":"failing","report"}: the round failed: gh, the network, origin's settings or any other step that is not
        one issue's failed, or Herdr.app's window did not answer herdr-app ls, which printed {"error": "${WINDOW_SILENT}"}.
        The next round is the retry, ${POLL_SECONDS} seconds later, whatever the until of ${HELD_LABEL} says.
        The round edits the time of its heartbeat before it reads the settings, so while GitHub answers no other
        drive takes over its issues, and its runs go on. The label ${FAILING_LABEL} keeps, as JSON, since when
        the rounds fail, the last failed one and the first error. The first round that succeeds removes it, and so
        does every stop of serve but not-drive. A round that began more than ${FAILING_GAP_MS / 60_000} minutes after the last failed
        one starts a new streak. Once the rounds have failed for ${FAILING_LIMIT_MS / 60_000} minutes, serve stops failing, and its
        message also tells the events of that last round. A failed round is told only when someone asked, with since
        when, the first error and when the drive stops, or when it has events, with these alone. One that was asked
        for removes ${SHOWN_LABEL}.
        A step of one issue that fails does not fail the round: taking driving off, the label repair, closing a tab, the
        return, the release, the cleaning after a lost run, the claim and a comment that keeps a wait. The round goes
        on with the next issue, and the next round tries the failed one again, for as long as it fails. The terminal
        of a return or a release that failed stays until then, and while a tab could not be closed no run starts on
        its issue. Every report told in full, failing ones too, names each such issue with what the drive
        could not do and the error.
        Any other error of herdr-app, and any of hc, stops herdr at once.
        A round keeps one open issue labelled ${DRIVE_DASHBOARD_LABEL} as the dashboard of every drive of the repository: it
        reopens the lowest closed one or creates one when none is open, and closes every open one but the lowest.
        Each drive keeps one heartbeat comment there with its plugin version and the issues it runs, which the other
        drives read too, and edits its time first in every round, before it reads the settings, the comments and then
        the issues it decides from, and the rest at the end of the round. The section ## Drives of the dashboard lists the plugin
        version of each heartbeat, such as 0.162.0, "0.162.0 (working tree)" for a drive that does not run from an
        installed copy, or unknown for a heartbeat without one, with ", silent" once the heartbeat is untouched for
        ${HEARTBEAT_STALE_MS / 60_000} minutes. A drive that is stopping writes "Stop: stopping, waits for #<n>, ex-deps" into its heartbeat, or
        "waits for nothing", and "Stop: stopped" in its last round. The section shows the same after the version, and a
        stopped drive is not also called silent.
        The section ## Holding back others lists each open issue that no drive runs and whose changes are likely to
        conflict with those of an issue that could otherwise start, the one that holds back the most first, with its
        labels, its assignees, how many issues it holds back and which. No drive moves such an issue by itself: it is
        labelled doing, assigned by hand, or labelled driving and assigned while ask, decision or an excluded label keeps
        every drive off it. An issue in the Issues: line of a heartbeat that is not silent is run by that drive and not
        listed. The section counts no orphan of a drive among the issues held back, because the other
        drives cannot tell one from a run, and every drive has to render the same body.
        A drive starts nothing on an old plugin version, neither ex-deps nor a run. Each round takes the highest
        released version of the heartbeats that are not silent, the live lock of ex-deps, the line Last run: of its
        dashboard, the installed copy and the label ${PLUGIN_LABEL}. A version that is missing,
        malformed or of a working tree counts for nothing, and no drive moves to a lower one. While that version is above
        the drive's own, the round starts nothing, offers the other members no free slot and reads no usage. It judges,
        closes and returns runs as always. When the newer copy is installed here, the next call of serve moves to it.
        When it is not, and auto updates of the marketplace are on in Claude Code, the round runs
        claude plugin update for the installed entry, with a limit of ${UPDATE_LIMIT_MS / 60_000} minutes. An update that fails is tried again
        ${MOVE_RETRY_MS / 60_000} minutes later, and ${MOVES_LABEL} keeps it. With auto updates off, or from a
        working tree, the round updates nothing. ${MOVES_LABEL} also keeps the newer version claude plugin
        list named last, which counts as the installed one while the list cannot be read. A drive held back that way writes "Needs: <version>: <why>" into its
        heartbeat, its line under ## Drives says so, and its report tells it once, with what the user can do.
        Who holds an issue
        is read from the issue alone, its assignee and driving. One labelled driving whose assignees all have a
        heartbeat untouched for ${HEARTBEAT_STALE_MS / 60_000} minutes is taken over by another login; one assigned to the drive's login and
        labelled driving that no drive terminal holds is an orphan, and the drive takes it over itself, once a fresh
        read of the issue still shows it open, assigned to it and labelled driving, with no ask and not taken by a
        person. Otherwise it writes nothing on it. An issue labelled doing is a person's: no
        drive takes it over, starts it or goes on running it. Each round takes driving off every open issue that
        carries both. A takeover from another login first writes "Taking over: #<n> from <login>" into the drive's
        own heartbeat, reads the comments again, and is dropped with nothing written on the issue when the other
        heartbeat was edited or gives the issue back meanwhile. Before the drive gives an issue back, it writes
        "Giving back: #<n>" into its own heartbeat and reads the comments again. When another heartbeat
        announces by then that it takes the issue from this login, the drive writes nothing on the issue and closes the
        tab. No drive takes over an issue that a silent heartbeat gives back. An issue another heartbeat announces
        it takes from this login is not this drive's to run: it closes a live run on it, starts none and writes
        nothing on it. No drive starts an announced issue that is assigned to nobody. The drive reads the lock of ex-deps on the lowest open issue labelled
        ${DEPS_DASHBOARD_LABEL} and holds none: while that lock is live, whoever holds it, the drive starts nothing,
        neither ex-deps nor a run. ex-deps takes and releases the lock itself, and the lock lapses
        ${DEPS_LOCK_TTL_MS / 60_000} minutes after its last refresh. Otherwise ex-deps starts when an issue's present text is
        not judged and was tried fewer than ${DEPS_TRIES} times by both of two counts, but never in the round that closes an
        ex-deps terminal. One count is ## Stale in the body of that issue, which ex-deps writes. The other is the
        drive's own, for a text the drive reads as not judged and ex-deps does not, as two plugin versions can:
        ${DEPS_STARTS_LABEL} keeps, as JSON, the drive's plugin version and for each issue the start of its
        text's fingerprint and how often this drive started ex-deps while it read that text as not judged. The drive
        writes it right before each start. A count ends when the text changes, the issue is closed, the drive's version
        is another one or the drive is started again in a new terminal, and not when the drive reads the text as judged.
        The drive edits the dashboard's body whenever it differs from what it
        renders, with no lock. A run starts only after the
        drive's login won the claim on its issue. The drive reads the issue again, and drops the claim or the takeover
        with nothing written on it when, since the round read it, the issue was closed, labelled ask or doing, or
        assigned to a login that is neither the drive's nor a silent one it takes over from. Then it takes
        the silent login off in a takeover, assigns the issue to its own and reads the issue once more. When
        another login's assigned event is the earliest, or the issue carries ask by then, because another drive
        returned it meanwhile, it takes its login off. When its login is not on the issue any more, or a person took
        the issue and labelled it doing, it writes nothing more and starts nothing. Otherwise it adds driving
        and starts the run. When a call fails from the assignment on, the drive reads the issue once more and takes its
        login off, unless that read shows the issue labelled driving and won by its login, or taken by a person. An
        issue whose claim failed keeps no slot: ${UNSTARTED_LABEL} keeps, as JSON, each one whose last claim
        failed, with its error, until it is tried again or can start no more. A round plans one more start for each of
        them that can start, and stops starting once its free slots are filled. Until then they stay in the report,
        also while no slot is free. A run that stopped is returned on its issue: the drive announces the give-back, reads the
        issue, posts a comment that starts ${RETURNED_PREFIX} when it still holds the issue and wrote none since the
        run's terminal was created, adds the label ask, takes its login and driving off and
        removes the tab. A return that failed after its login was already off the issue is finished in the next
        round, which takes driving off, removes the tab and tells it as handed back, while the issue carries ask and
        is still assigned to nobody. When a person took the issue and labelled it doing by then, it writes nothing on the
        issue and removes the tab. A run whose tab was closed is released: the drive announces the give-back, reads the
        issue, takes its login and driving off in one edit while it still holds it, and then removes the terminal. A run
        that cut its issue into planned issues is released the same way once it ended, asked, erred or exited, and
        nothing else is written on the issue: it cut it when the comment ${CUT_COMMENT} on the issue says complete and
        the drive's login wrote it no earlier than the run's terminal was created. The planned issues block the
        issue, so it starts again only once none of them is open. A release that failed after its login was off the
        issue is finished in the next round, which removes the terminal and tells the run as one that cut its issue.
        An issue labelled ask and driving that is assigned to the drive's login and that no drive terminal holds is
        a return that stopped halfway: it starts again once ask is removed.
        When a run goes on whose issue lacks driving or carries ask, the drive reads the issue again and, while it
        still holds it, adds driving back, and removes ask when another login added it right after its own comment
        that starts **[ex-drive]** Returned:. An ask anyone else added stays.
        A run whose tab the drive closes because its issue was lost is noted in annetaan-let-go.json in the clone's
        git directory. Each later round reads that issue again. Once a login with a heartbeat holds it, closed or
        labelled driving, the drive cleans up what the run left: it closes the run's open pull requests, deletes
        its branches on origin and here, and removes its worktrees after moving their work reports to the main
        clone. It leaves the default branch and a branch whose commit on origin is not the run's. When a
        person took the issue, or it is this login's again, it deletes nothing and drops the note. Otherwise the
        note waits. A step that fails is tried again in every round. A run's worktrees are those whose
        annetaan-run.json, which the worktree's creation writes into its git directory, names the run's terminal.
        Issues go to the member with the most weekly usage to spare. The drive starts ex-deps and its own orphans
        whatever is left. Every other issue that can start is dealt out, first the ones begun (a silent machine's
        issues), then the new ones. Within each of these, and within the drive's own orphans, the issue that the most
        open issues wait for, directly or through others, goes first. Equal ones go by the fewest others that
        can start now and are likely to conflict with them, counted again after each one taken, then by number.
        An issue starts only when its files are likely to conflict neither with those of an issue worked on now,
        in the set or outside it, nor with those of one that comes before it: the drive's own orphans, then the
        begun ones, whether or not they can start, then the new ones picked in this round. An orphan or a begun issue
        that was cut and that an open issue still blocks holds back none: its planned issues touch the same files and
        have to be merged first. An issue's files are
        those of its design comment while its title and body are the ones the design was posted for, and those of
        its ex-deps record otherwise. A file the record names with no part conflicts only with a wide change. A
        design starts no issue ex-deps has not judged.
        An issue waits from the time a drive could first start it and did not until a run starts on it or it can start
        no more, whatever stops the drives meanwhile: the usage, an old plugin version, a running ex-deps, no free slot or a likely conflict.
        The wait is one comment, **[ex-drive]** Ready: #<n>, on one open issue labelled ${QUEUE_DASHBOARD_LABEL},
        which the drive keeps as it keeps the dashboard, and it starts when GitHub created the comment. Each round
        reads these comments before it reads the issues. After its claims it posts a comment for each issue that waits
        and has none, at most ${QUEUE_POSTS_PER_ROUND} in a round and the lowest numbers first, deletes those of the
        issues that wait no more and keeps the oldest of several on one issue. A comment stays while the drive cannot
        tell: ex-deps has not judged the issue's present text, its claim was tried and no run started, its lost run's
        tab could not be closed, or another heartbeat announces it. The body of that issue lists the waits, the
        longest first and as many as fit into it, and the dashboard counts all of them in its line Ready, not started.
        The dashboard, too, cuts a list that is too long and says how many lines it left out. In each round one issue
        at most, the one of the begun and the new ones that waited longest, and at least ${LONG_WAIT_MS / 3_600_000}
        hours, goes before the others of its group. While only a drive's run or an issue picked before it is in its
        way, it keeps its place: no issue of its group that is likely to conflict with it starts. One behind a
        person's work or an issue labelled ask is passed over, and the next longest wait takes the place.
        The member with the most spare takes as many as its free slots, then the next one, equal spares by login. A
        member's spare is (100 - keep - the percent of the 7-day window used) divided by the hours from its reading
        to the window's reset, at least 1, in percent per hour. The members are this drive and every other one
        whose heartbeat is not silent and shows a free slot and a reading at most ${READING_FRESH_MS / 60_000} minutes
        old. Each drive writes the percent used, the reset, its keep and the time it read them into its heartbeat, and
        every drive computes the spare from them. A member whose reading is missing or older is dealt nothing until it
        writes a new one, and holds nobody back.
        It reads the usage in every round that could start something, except while it is held and its last reading is
        younger than ${READING_FRESH_MS / 60_000} minutes, and while ex-deps runs on any machine also when the
        reading is missing or older than ${READING_FRESH_MS / 60_000} minutes, with a free slot and no held time ahead. An
        issue this drive first left ${PASSED_LIMIT_MS / 60_000} minutes ago or more starts here whatever the order says.
        {"status":"going","report"}: a terminal still works, or a run started now.
        {"status":"waiting","report"}: nothing of this drive works, it had room and started nothing, and it left
        an issue to another member.
        {"status":"held","report"}: something could start, but room.sh check --keep <keep> said wait, so nothing
        started; runs going go on. The report gives room.sh's time to look again as a local time, and why: the
        windows of usage, the 5-hour one only on a plan with a 5-hour limit, or a usage that could not be read.
        The drive terminal's label ${HELD_LABEL} keeps room.sh's line as JSON with readAt, the time of the
        reading. While its until is ahead, a round reads the usage again only once readAt is
        ${READING_FRESH_MS / 60_000} minutes old, and reports the kept line until then. Every round that is not held
        removes the label.
        {"status":"stopping","report"}: ${STOP_LABEL} is asked. The round reads it after the give-backs and the
        cleaning, and once more before each start, and starts nothing more once it is there; a claim under way is
        finished. A stopping round offers no free slot, reads no usage, runs no claude plugin update and leaves
        ${MOVES_LABEL} as it is. serve still moves to a newer copy that is installed. Everything else goes on:
        closing, returning, releasing, the labels, the cleaning, the waits and the dashboards. The report names what the
        drive waits for, a terminal whose closing, return or release failed among them. A round that began with no run
        and no ex-deps terminal, ended ones included, is the last one. After it serve reads the label again. Still
        asked, it sets the label to stopped, removes ${ROLE_LABEL} and stops with stopped, the last round's report in
        its message. From then on every serve in that terminal stops with stopped at once, and start opens a new drive.
        When the stop was taken back meanwhile, it returns idle with the events of the round alone, and the next call
        runs a round at once. A failed round never ends the drive this way.
        {"status":"idle","report"}: nothing works and nothing can start. The report carries the digest of the
        last 24 hours: the pull requests merged into the default branch, with the issues each closes and the
        titles of its ## Run decisions section, the open issues labelled decision created since then, and what
        waits on the user.
        A run that reports done after its issue closed is finished, unless the issue is assigned to other logins
        by then: the drive lost that one.
        Each report names the runs started, the runs that finished, the runs that stopped and were returned on
        their issue, the runs that cut their issue into planned issues, and the runs whose issue another
        login holds now, whose issue a person took and labelled doing, or whose issue another login announced it
        takes from this one, each killed and removed.
        A run whose tab was closed counts with the last when its give-back met such an announcement or a person's
        take, and a run that stopped also when its issue was lost or closed before its return: the drive takes its
        login off when it is still there, unless a person took the issue. Nothing else is written on their
        issues, but driving comes off an issue a person took. An ex-deps terminal finished once its turn is over,
        done or idle, and is never counted with the last. A report also names each lost run the drive cleaned up
        after, with the pull requests, branches and worktrees it removed, and a cleaning that failed, once per error.
        A report told in full, of any status but stopping and failing, names the issues that hold back others as
        ## Holding back others does, with the drive's own orphans counted among those held back, while a slot is free
        after the round's starts. It says for each what to do, or which other login it waits on. "Nothing waits on you."
        stands in a digest only when it lists no wait and the report names no such issue.
        What waits on the user in a digest: issues of the set whose present text ex-deps tried ${DEPS_TRIES} times
        and did not judge, left out of the pick until they are edited or the user runs ex-deps; those this drive started
        ex-deps ${DEPS_TRIES} times or more for and still reads as not judged, with the plugin version of the drive and the one
        in the line Last run: of ex-deps's dashboard, left out until the drive reads them as judged; an open ask, decision or
        excluded issue and the issues it holds back; an issue no drive terminal holds, with its pull requests: one
        labelled doing that is unassigned or assigned to the drive's login, one assigned to that login without driving,
        by hand or as a claim cut short leaves it, or one that another
        heartbeat announces, taken from this login or assigned to nobody; and a merged target cleanup.sh list
        still holds.
up      {"status":"up","version"}: this copy runs, in a terminal of a drive, with this plugin version. It takes no
        argument, changes nothing and prints no stop: anywhere else it exits 1.
Between versions: a session keeps the SKILL.md it was opened with, and its serve starts the one of a newer version. So
every later version keeps these as they are: the subcommands serve and up with no argument, one JSON object on stdout
with status and report or message, and the labels ${CLONE_LABEL}, ${RUNS_LABEL},
${KEEP_LABEL}, ${PLUGIN_LABEL} and ${STOP_LABEL} of the drive's terminal.
Stops: {"status":"stop","reason","message"}, message saying what the stop means and what to do, with reason
${Object.entries(STOP_MEANINGS)
  .map(([reason, meaning]) => `  ${reason.padEnd(13)} ${meaning}`)
  .join("\n")}
`;

class Halt extends Error {
  readonly reason: StopReason;
  readonly detail: string;
  readonly events: string;

  constructor(reason: StopReason, detail: string, events = "") {
    super(detail);
    this.reason = reason;
    this.detail = detail;
    this.events = events;
  }
}

const halt = (reason: StopReason, detail: string): never => {
  throw new Halt(reason, detail);
};

const parsed = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Failure(`${what} did not print JSON: ${text.trim()}`);
  }
};

const answerOf = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return halt("herdr", `${what} did not print JSON: ${text.trim()}`);
  }
};

const appResult = <T>(
  args: readonly string[],
): { readonly ok: T } | { readonly failed: string } => {
  const result = run(["herdr-app", ...args]);
  if (result.code !== 0) {
    return {
      failed: result.stdout.trim() === "" ? result.stderr.trim() : result.stdout.trim(),
    };
  }
  return { ok: answerOf(result.stdout, `herdr-app ${args.join(" ")}`) as T };
};

const app = <T>(args: readonly string[]): T => {
  const result = appResult<T>(args);
  return "failed" in result ? halt("herdr", result.failed) : result.ok;
};

type CoreError = { readonly kind: string; readonly message: string };

const coreResult = <T>(
  args: readonly [string, ...string[]],
  options: RunOptions = {},
): { readonly ok: T } | { readonly error: CoreError } => {
  const what = `hc ${args.join(" ")}`;
  const [command, ...rest] = args;
  const result = run(["hc", command, "--json", ...rest], options);
  if (result.code !== 0) {
    const error = field(answerOf(result.stderr, what), "error") as CoreError | undefined;
    return error === undefined
      ? halt("herdr", `${what} failed: ${result.stderr.trim()}`)
      : { error };
  }
  return { ok: answerOf(result.stdout, what) as T };
};

const core = <T>(args: readonly [string, ...string[]], options: RunOptions = {}): T => {
  const result = coreResult<T>(args, options);
  return "error" in result ? halt("herdr", result.error.message) : result.ok;
};

const asTerminal = (address: string): RunOptions => ({
  env: environment({ HC_TERMINAL_ID: address }),
});

type Listed = {
  readonly address: string;
  readonly agent?: string | null;
  readonly state?: string;
};

const listed = (
  labels: readonly string[],
  all: boolean,
  options: RunOptions = {},
): readonly Listed[] =>
  core<{ readonly terminals: readonly Listed[] }>(
    ["ls", ...(all ? ["--all"] : []), ...labels.flatMap((label) => ["--label", label])],
    options,
  ).terminals;

type Spaces = { readonly spaces: readonly AppSpace[] };

const spaces = (): readonly AppSpace[] => app<Spaces>(["ls"]).spaces;

const plugin = resolve(import.meta.dirname, "../../..");

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

type Express =
  | { readonly on: boolean; readonly driveRuns: DriveRuns }
  | { readonly unread: string };

const expressOf = (main: string): Express => {
  try {
    const shown = levelOf(main, null);
    return shown.ref === null
      ? { unread: shown.warning }
      : { on: shown.express, driveRuns: shown.driveRuns };
  } catch (error) {
    return { unread: messageOf(error) };
  }
};

const askedOf = (
  words: readonly string[],
): { readonly runs: number | null; readonly keep: number | null } => {
  const valuesOf = (name: string): readonly string[] =>
    words.flatMap((word) => (word.startsWith(`${name}=`) ? [word.slice(name.length + 1)] : []));
  const runs = valuesOf("runs").map((text) => countOf(text));
  const keep = valuesOf("keep").map((text) => keepOf(text));
  if (
    runs.length > 1 ||
    keep.length > 1 ||
    runs.length + keep.length !== words.length ||
    runs.includes(null) ||
    keep.includes(null)
  ) {
    throw new UsageError(
      "give runs=<n>, a whole number from 1, and keep=<n>, a whole percent from 0 to 100, each at most once",
    );
  }
  return { runs: runs[0] ?? null, keep: keep[0] ?? null };
};

const letGo = (main: string, terminal: DriveTerminal): void => {
  const entry = letGoOf(terminal);
  if (entry !== null) {
    addLetGo(main, entry);
  }
};

const driveTerminalsOf = (main: string): readonly Listed[] =>
  listed([`${ROLE_LABEL}=drive`, `${CLONE_LABEL}=${main}`], false);

const liveIn = (drives: readonly Listed[]): Listed | undefined =>
  drives.find((drive) => drive.agent === "claude-code");

const childrenOf = (main: string, driveAddress: string): readonly DriveTerminal[] =>
  listed([`${CLONE_LABEL}=${main}`], true)
    .filter((found) => found.address !== driveAddress)
    .flatMap((found) => driveTerminalOf(core<CoreDetail>(["get", found.address])) ?? []);

const runningReport = (
  { address }: Listed,
  asked: ReturnType<typeof askedOf>,
  all: readonly AppSpace[],
): string | null => {
  const isDrive = (detail: CoreDetail): boolean => roleOf(detail) === "drive";
  const before = core<CoreDetail>(["get", address]);
  if (!isDrive(before)) {
    return null;
  }
  const tookBack = stopStateOf(before) === "asked";
  const relabels = [
    ...(asked.runs === null ? [] : [`${RUNS_LABEL}=${asked.runs}`]),
    ...(asked.keep === null ? [] : [`${KEEP_LABEL}=${asked.keep}`, `${HELD_LABEL}=`]),
    ...(tookBack ? [`${STOP_LABEL}=`] : []),
  ];
  if (relabels.length > 0) {
    core(["label", address, ...relabels]);
  }
  const detail = core<CoreDetail>(["get", address]);
  if (!isDrive(detail)) {
    core(["label", address, `${STOP_LABEL}=stopped`]);
    return null;
  }
  return startText(
    {
      status: "running",
      terminal: address,
      space: spaceOf(all, address)?.name ?? null,
      runs: countOf(detail.labels?.[RUNS_LABEL]) ?? DEFAULT_RUNS,
      keep: keepLabelOf(detail),
      tookBack,
    },
    macSleep(),
  );
};

const start = (args: readonly string[]): string => {
  const asked = askedOf(args);
  const self = process.env["HC_TERMINAL_ID"];
  if (self === undefined || self === "") {
    return halt("not-in-herdr", "HC_TERMINAL_ID is not set");
  }
  const all = spaces();
  const space = spaceOf(all, self);
  if (space === undefined) {
    return halt("not-in-herdr", `terminal ${self} is in no space of Herdr.app`);
  }
  const main = mainWorktree();
  if (main === null) {
    return halt("not-a-clone", "");
  }
  const express = expressOf(main);
  if ("unread" in express) {
    throw new Failure(express.unread);
  }
  if (!express.on) {
    return halt("express-off", "");
  }
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    return halt("gh-auth", (auth.stderr.trim() || auth.stdout.trim()).split("\n")[0] ?? "");
  }
  const drives = driveTerminalsOf(main);
  const live = liveIn(drives);
  const report = live === undefined ? null : runningReport(live, asked, all);
  if (report !== null) {
    return statusLine({ status: "running", report });
  }
  const { driveRuns } = express;
  if (driveRuns.problem !== null) {
    return halt("settings", driveRuns.problem);
  }
  const dead = drives.find((drive) => drive !== live);
  if (dead !== undefined) {
    core(["kill", dead.address]);
  }
  for (const ended of [
    ...listed([`${ROLE_LABEL}=run`, `${CLONE_LABEL}=${main}`], true),
    ...listed([`${ROLE_LABEL}=deps`, `${CLONE_LABEL}=${main}`], true),
  ].filter((found) => found.state !== "live")) {
    const terminal = driveTerminalOf(core<CoreDetail>(["get", ended.address]));
    if (terminal !== null) {
      letGo(main, terminal);
    }
    core(["rm", ended.address]);
  }
  const runs = asked.runs ?? driveRuns.runs ?? DEFAULT_RUNS;
  const keep = asked.keep ?? KEEP_DEFAULT;
  const { terminal } = app<{ readonly terminal: string }>([
    "do",
    "tab.new",
    JSON.stringify({
      space: space.id,
      name: DRIVE_TAB,
      folder: main,
      argv: serveArgv(space.name, plugin, join(import.meta.dirname, "drive.sh")),
      focus: false,
    }),
  ]);
  core(["label", terminal, ...driveLabels(main, runs, keep, plugin)]);
  const status = dead === undefined ? "started" : "restarted";
  return statusLine({
    status,
    report: startText(
      {
        status,
        terminal,
        tab: DRIVE_TAB,
        session: remoteName(space.name, DRIVE_TAB),
        runs,
        keep,
      },
      macSleep(),
    ),
  });
};

const stopDrive = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("stop takes no argument");
  }
  const main = mainWorktree();
  if (main === null) {
    return halt("not-a-clone", "");
  }
  const live = liveIn(driveTerminalsOf(main));
  const detail = live === undefined ? null : core<CoreDetail>(["get", live.address]);
  if (detail === null || roleOf(detail) !== "drive") {
    return statusLine({ status: "none", report: stopText({ status: "none" }) });
  }
  if (stopStateOf(detail) !== "asked") {
    core(["label", detail.address, `${STOP_LABEL}=asked`]);
  }
  return statusLine({
    status: "stopping",
    report: stopText({
      status: "stopping",
      waitsFor: waitsForOf(childrenOf(main, detail.address)),
      looks: detail.status?.state === "working",
    }),
  });
};

type EndNode = {
  readonly number: number;
  readonly url: string;
  readonly state: string;
  readonly closedAt: string | null;
  readonly assignees: { readonly nodes: readonly { readonly login: string }[] };
  readonly labels: { readonly nodes: readonly { readonly name: string }[] };
  readonly comments: {
    readonly nodes: readonly {
      readonly author: { readonly login: string } | null;
      readonly body: string;
      readonly createdAt: string;
    }[];
  };
  readonly closedByPullRequestsReferences: {
    readonly nodes: readonly {
      readonly url: string;
      readonly isDraft: boolean;
      readonly state: string;
    }[];
  };
};

const onlyMissing = (stdout: string): boolean => {
  const errors = field(parseJson(stdout), "errors");
  return (
    Array.isArray(errors) &&
    errors.length > 0 &&
    errors.every((error) => field(error, "type") === "NOT_FOUND")
  );
};

const readEnds = (
  full: string,
  login: string,
  numbers: readonly number[],
): ReadonlyMap<number, IssueEnd> => {
  if (numbers.length === 0) {
    return new Map();
  }
  const fields = numbers.map(
    (n) =>
      `i${n}: issue(number: ${n}) { number url state closedAt assignees(first: 20) { nodes { login } } labels(first: 100) { nodes { name } } comments(last: 100) { nodes { author { login } body createdAt } } closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { url isDraft state } } }`,
  );
  const slash = full.indexOf("/");
  const result = run([
    "gh",
    "api",
    "graphql",
    "-f",
    `query=query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${fields.join(" ")}}}`,
    "-f",
    `owner=${full.slice(0, slash)}`,
    "-f",
    `name=${full.slice(slash + 1)}`,
  ]);
  if (result.code !== 0 && !onlyMissing(result.stdout)) {
    throw new Failure(`gh api graphql: ${result.stderr.trim()}`);
  }
  const got = parsed(result.stdout, "gh api graphql") as {
    readonly data?: { readonly repository?: Readonly<Record<string, EndNode | null>> };
  };
  return new Map(
    Object.values(got.data?.repository ?? {}).flatMap((node) =>
      node === null
        ? []
        : [
            [
              node.number,
              {
                number: node.number,
                url: node.url,
                open: node.state === "OPEN",
                closedAtMs: node.closedAt === null ? null : Date.parse(node.closedAt),
                prs: node.closedByPullRequestsReferences.nodes.map((pr) => ({
                  url: pr.url,
                  draft: pr.isDraft,
                  state: pr.state,
                })),
                assignees: node.assignees.nodes.map((assignee) => assignee.login),
                labels: node.labels.nodes.map((label) => label.name),
                cutAtMs: cutAtOf(
                  node.comments.nodes.map(({ author, body, createdAt }) => ({
                    login: author?.login ?? null,
                    body,
                    createdAtMs: Date.parse(createdAt),
                  })),
                  login,
                ),
              },
            ] as const,
          ],
    ),
  );
};

type Ref = { readonly url: string };

const mergedSince = (branch: string, since: string): readonly Merged[] =>
  (
    parsed(
      runOk([
        "gh",
        "pr",
        "list",
        "--state",
        "merged",
        "--base",
        branch,
        "--search",
        `merged:>=${since}`,
        "--limit",
        "100",
        "--json",
        "number,title,url,closingIssuesReferences,body",
      ]),
      "gh pr list",
    ) as readonly {
      readonly number: number;
      readonly title: string;
      readonly url: string;
      readonly closingIssuesReferences: readonly Ref[];
      readonly body: string;
    }[]
  ).map((pr) => ({
    number: pr.number,
    title: pr.title,
    url: pr.url,
    closes: pr.closingIssuesReferences.map((issue) => issue.url),
    decisions: runDecisionTitles(pr.body),
  }));

const decisionsSince = (since: string): readonly Decision[] =>
  parsed(
    runOk([
      "gh",
      "issue",
      "list",
      "--state",
      "open",
      "--label",
      "decision",
      "--search",
      `created:>=${since}`,
      "--limit",
      "100",
      "--json",
      "number,title,url",
    ]),
    "gh issue list",
  ) as readonly Decision[];

const cleanupTargets = (main: string): readonly CleanupTarget[] => {
  const result = run([join(plugin, "scripts/cleanup.sh"), "list"], { cwd: main });
  if (result.code !== 0) {
    throw new Failure(`cleanup.sh list failed: ${result.stderr.trim()}`);
  }
  return (
    (parsed(result.stdout, "cleanup.sh list") as { readonly targets?: readonly CleanupTarget[] })
      .targets ?? []
  );
};

const roomCheck = (keep: number): RoomLine =>
  parsed(
    runOk([join(plugin, "scripts/room.sh"), "check", "--keep", String(keep)]),
    "room.sh check",
  ) as RoomLine;

const weeklyOf = (sevenDay: WindowLine, keep: number, readAtMs: number): Weekly => ({
  usedPercent: sevenDay.usedPercent,
  resetsAtMs: Date.parse(sevenDay.resetsAt),
  keep,
  readAtMs,
});

const gh = (args: readonly string[]): string => runOk(["gh", ...args]);

const lines = <T>(text: string, what: string): readonly T[] =>
  text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => parsed(line, what) as T);

const DRIVE_DASHBOARD: DashboardSpec = {
  label: DRIVE_DASHBOARD_LABEL,
  title: "ex-drive dashboard",
  color: "C5DEF5",
  description: "Live status dashboard for ex-drive.",
  marker: DRIVE_MARKER,
  body: renderDashboardBody({
    working: [],
    holding: [],
    waits: [],
    merged: [],
    queue: null,
    machines: [],
  }),
};

const QUEUE_DASHBOARD: DashboardSpec = {
  label: QUEUE_DASHBOARD_LABEL,
  title: "ex-drive queue dashboard",
  color: "C5DEF5",
  description: "The issues ex-drive could start and has not started.",
  marker: DRIVE_MARKER,
  body: renderQueueBody([]),
};

const depsLockNow = (full: string, now: number): DepsLock | null => {
  const n = lowestOpenDashboard(full, DEPS_DASHBOARD_LABEL);
  return n === null ? null : depsLockOf(commentsOf(full, n), now).holder;
};

const depsDashboardBody = (issues: readonly Issue[]): string =>
  issues
    .filter((issue) => issue.labels.includes(DEPS_DASHBOARD_LABEL))
    .toSorted((a, b) => a.number - b.number)[0]?.body ?? "";

type OwnComment = { readonly id: number; readonly body: string };

const machineRefreshed = (
  full: string,
  n: number,
  login: string,
  version: PluginVersion,
  now: number,
): OwnComment => {
  const updatedAtIso = new Date(now).toISOString();
  const [own, ...extra] = commentsOf(full, n)
    .filter(
      (comment) =>
        comment.body.startsWith(DRIVE_HEARTBEAT_PREFIX) && sameLogin(comment.login, login),
    )
    .toSorted((a, b) => a.id - b.id);
  for (const { id } of extra) {
    commentDeleted(full, id);
  }
  if (own === undefined) {
    const body = renderHeartbeat({
      login,
      version,
      needs: null,
      stop: null,
      runs: 0,
      free: 0,
      heldUntil: null,
      weekly: null,
      going: [],
      passed: new Map(),
      updatedAtIso,
    });
    return { id: commentPosted(full, n, body), body };
  }
  const body = heartbeatAt(own.body, updatedAtIso, null);
  commentEdited(full, own.id, body);
  return { id: own.id, body };
};

const claimOf = (full: string, n: number): Claim => {
  const raw = parsed(gh(["api", `repos/${full}/issues/${n}`]), "gh api issue") as {
    readonly state: string;
    readonly labels: readonly { readonly name: string }[];
    readonly assignees: readonly { readonly login: string }[];
  };
  const assignees = raw.assignees.map((assignee) => assignee.login);
  const events: readonly TimelineAssignEvent[] =
    assignees.length > 1
      ? lines<{ readonly id: number; readonly created_at: string; readonly login: string }>(
          gh([
            "api",
            "--paginate",
            `repos/${full}/issues/${n}/timeline`,
            "--jq",
            '.[] | select(.event == "assigned") | {id, created_at, login: .assignee.login}',
          ]),
          "gh api timeline",
        ).map((event) => ({
          id: event.id,
          createdAtMs: Date.parse(event.created_at),
          assignee: event.login,
        }))
      : [];
  return {
    open: raw.state === "open",
    labels: raw.labels.map((label) => label.name),
    assignees,
    winner: claimWinner(assignees, events),
  };
};

const labelEventsOf = (full: string, n: number): readonly LabelEvent[] =>
  lines<LabelEvent>(
    gh([
      "api",
      "--paginate",
      `repos/${full}/issues/${n}/timeline`,
      "--jq",
      '.[] | select(.event | IN("labeled", "unlabeled", "assigned", "unassigned", "commented")) | {event, actor: .actor.login, label: .label.name, body}',
    ]),
    "gh api timeline",
  );

const labelsRepaired = (full: string, login: string, n: number): void => {
  const claim = claimOf(full, n);
  if (!holds(claim, login) || byHand(claim.labels)) {
    return;
  }
  if (!claim.labels.includes("driving")) {
    labelEnsured("driving", ...LABELS.driving);
    gh(["issue", "edit", String(n), "--add-label", "driving"]);
  }
  if (claim.labels.includes("ask") && askOfLostReturn(labelEventsOf(full, n), login)) {
    gh(["issue", "edit", String(n), "--remove-label", "ask"]);
  }
};

type Announcer = {
  readonly dashboard: number;
  readonly own: OwnComment;
  readonly now: number;
};

type Place = { readonly full: string; readonly login: string; readonly announcer: Announcer };

const announced = ({ full, announcer }: Place, announcement: Announcement): void => {
  const { own, now } = announcer;
  commentEdited(full, own.id, heartbeatAt(own.body, new Date(now).toISOString(), announcement));
};

const heartbeatsNow = ({ full, announcer }: Place): readonly MachineHeartbeat[] =>
  parseHeartbeats(commentsOf(full, announcer.dashboard), announcer.now, HEARTBEAT_STALE_MS);

const walked = <Next, Action, End>(
  first: Next,
  stepFor: (next: Next) => Move<Next, Action, End>,
  act: (action: Action) => void,
): End => {
  let move = stepFor(first);
  for (;;) {
    for (const action of move.actions) {
      act(action);
    }
    if ("end" in move) {
      return move.end;
    }
    move = stepFor(move.next);
  }
};

const claimTried = (
  place: Place,
  issue: Issue,
  silent: ReadonlyMap<string, number | null>,
  orphan: boolean,
): ClaimEnd => {
  const { full, login } = place;
  const n = String(issue.number);
  const readAt = (next: ClaimNext): ClaimAt => {
    switch (next.step) {
      case "Claim":
        return next;
      case "TakeoverCheck": {
        const silentNow = silentMachinesOf(heartbeatsNow(place), login);
        return { ...next, takeable: next.gone.every((a) => takeable(silentNow, issue.number, a)) };
      }
      case "ClaimRead":
        return { ...next, claim: claimOf(full, issue.number) };
      case "ClaimCheck":
      case "RecoverRead":
        return { step: next.step, claim: claimOf(full, issue.number) };
    }
  };
  let adding = false;
  const act = (action: ClaimAction): void => {
    switch (action.do) {
      case "TakeoverAnnounce":
        announced(place, { kind: "taking-over", issue: issue.number, from: action.from });
        return;
      case "ClaimRemoveDead":
        gh(["issue", "edit", n, "--remove-assignee", action.logins.join(",")]);
        return;
      case "ClaimAdd":
        adding = true;
        gh(["issue", "edit", n, "--add-assignee", login]);
        return;
      case "ClaimUndo":
      case "RecoverUndo":
        gh(["issue", "edit", n, "--remove-assignee", login]);
        return;
      case "ClaimDriving":
        labelEnsured("driving", ...LABELS.driving);
        gh(["issue", "edit", n, "--add-label", "driving"]);
        return;
    }
  };
  const walk = (first: ClaimNext): ClaimEnd =>
    walked(first, (next) => claimStep(readAt(next), login), act);
  try {
    return walk({
      step: "Claim",
      gone: issue.assignees.filter((a) => takeable(silent, issue.number, a)),
      orphan,
    });
  } catch (error) {
    if (adding) {
      try {
        walk({ step: "RecoverRead" });
      } catch (again) {
        throw new Failure(
          `${messageOf(error)}; taking the claim back failed too: ${messageOf(again)}`,
        );
      }
    }
    throw error;
  }
};

const removed = (terminal: DriveTerminal): void => {
  if (terminal.live) {
    core(["kill", terminal.terminal]);
  }
  core(["rm", terminal.terminal]);
};

const closing = (main: string, terminal: DriveTerminal, action: ClosingAction): void => {
  if (action.do === "LetGo") {
    letGo(main, terminal);
  } else {
    removed(terminal);
  }
};

const gaveBack = (
  place: Place,
  main: string,
  run: Run,
  kind: GiveBackKind,
  body: string,
  askEnsured: () => void,
): GiveBackEnd => {
  const { full, login } = place;
  const n = String(run.issue);
  const readAt = (next: GiveBackNext): GiveBackAt => {
    switch (next.step) {
      case "GiveBack":
        return next;
      case "GiveBackCheck":
        return {
          ...next,
          contested: takenFrom(contestedIssuesOf(heartbeatsNow(place), login), run.issue, login),
        };
      case "FinishRead":
      case "ReturnComment":
        return {
          step: next.step,
          commented: returnedSince(commentsOf(full, run.issue), login, run.createdMs),
        };
      case "ReleaseClaim":
      case "ReturnClaim":
      case "FinishClaim":
        return { step: next.step, claim: claimOf(full, run.issue) };
    }
  };
  const act = (action: GiveBackAction): void => {
    switch (action.do) {
      case "LetGo":
      case "Removed":
        closing(main, run, { do: action.do });
        return;
      case "GiveBackAnnounce":
        announced(place, { kind: "giving-back", issue: run.issue });
        return;
      case "ReleaseEdit":
      case "ReturnRelease":
        gh(["issue", "edit", n, "--remove-assignee", login, "--remove-label", "driving"]);
        return;
      case "ReturnUnassign":
        gh(["issue", "edit", n, "--remove-assignee", login]);
        return;
      case "AskEnsured":
        askEnsured();
        return;
      case "ReturnComment":
        commentPosted(full, run.issue, body);
        return;
      case "ReturnAsk":
        gh(["issue", "edit", n, "--add-label", "ask"]);
        return;
      case "FinishEdit":
        gh(["issue", "edit", n, "--remove-label", "driving"]);
        return;
    }
  };
  return walked<GiveBackNext, GiveBackAction, GiveBackEnd>(
    { step: "GiveBack", kind },
    (next) => giveBackStep(readAt(next), login),
    act,
  );
};

const textAt = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, "utf8") : null;

const dirsIn = (dir: string): readonly string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((found) => found.isDirectory())
        .map((found) => join(dir, found.name))
    : [];

const workdirOf = (main: string, n: number, sinceMs: number): string | null =>
  dirsIn(join(main, ".claude/worktrees"))
    .flatMap((worktree) => dirsIn(join(worktree, "work-reports")))
    .flatMap((dir) => {
      const path = join(dir, "run.json");
      if (!existsSync(path)) {
        return [];
      }
      const mtime = statSync(path).mtimeMs;
      const record = parseRecord(readFileSync(path, "utf8"));
      return mtime >= sinceMs && record !== null && record.issue === n ? [{ dir, mtime }] : [];
    })
    .toSorted((a, b) => b.mtime - a.mtime)[0]?.dir ?? null;

const returnBody = (
  main: string,
  terminal: Run,
  outcome: ReturnOutcome,
  end: IssueEnd | undefined,
): string => {
  const workdir = workdirOf(main, terminal.issue, terminal.createdMs);
  const report = workdir === null ? null : `work-reports/${basename(workdir)}`;
  const entry =
    report === null
      ? undefined
      : parseImpossibleFile(textAt(join(main, IMPOSSIBLE_FILE)) ?? "").find(
          (found) => found.report === report,
        );
  return renderReturnComment(
    returnContextOf(outcome, terminal, {
      prs: end?.prs ?? [],
      designMd: workdir === null ? null : textAt(join(workdir, "design.md")),
      questionsMd: workdir === null ? null : textAt(join(workdir, "questions.md")),
      notApproved: workdir === null ? null : textAt(join(workdir, "not-approved.md")),
      impossible: entry === undefined ? null : { reason: entry.reason, check: entry.check },
    }),
  );
};

type Drive = { readonly own: CoreDetail; readonly main: string };

const selfOf = (): string => {
  const self = process.env["HC_TERMINAL_ID"];
  return self === undefined || self === "" ? halt("not-drive", "HC_TERMINAL_ID is not set") : self;
};

const driveOf = (self: string, options: RunOptions = {}): Drive => {
  const own = core<CoreDetail>(["get", self], options);
  const main = own.labels?.[CLONE_LABEL];
  if (roleOf(own) !== "drive" && stopStateOf(own) === "stopped") {
    return halt("stopped", "");
  }
  return roleOf(own) !== "drive" || main === undefined
    ? halt("not-drive", `terminal ${self} is not the drive terminal of a clone`)
    : { own, main };
};

const heldLineFrom = (
  room: RoomLine & { readonly status: "wait" },
  until: string,
  readAt: string,
): HeldLine =>
  room.reason === "usage"
    ? {
        reason: "usage",
        keep: room.keep,
        until,
        readAt,
        fiveHour: room.fiveHour,
        sevenDay: room.sevenDay,
      }
    : { reason: "unread", keep: room.keep, until, readAt };

const localIsoAt = (ms: number): string => localIsoOf(ms, -new Date(ms).getTimezoneOffset());

const labelledOf = (own: CoreDetail): Labelled | null => {
  const dir = own.labels?.[PLUGIN_LABEL] ?? "";
  const version = basename(dir);
  return versionOf(version) === null ? null : { version, dir, there: existsSync(dir) };
};

type Stepped = { readonly step: Step; readonly moves: Moves };

const updatedTo = (
  to: string,
  main: string,
  copy: Installed & { readonly kind: "installed" },
  moves: Moves,
  stepFor: (installed: Installed, moves: Moves) => Step,
): Stepped => {
  const { error } = updated(copy, main);
  const now = installedCopy(plugin, main);
  const why =
    error ??
    (now.kind === "installed" && isAbove(to, now.version)
      ? `the marketplace offers ${now.version}`
      : null);
  const kept = seenIn(
    now,
    ownVersion(plugin).version,
    why === null ? moves : { ...moves, update: { to, why: whyOf(why), atMs: Date.now() } },
  );
  return { step: stepFor(now, kept), moves: kept };
};

const stopAsked = (self: string): boolean =>
  stopStateOf(core<CoreDetail>(["get", self], nobody())) === "asked";

type FailedRound = {
  readonly status: "failed";
  readonly error: string;
  readonly events: RoundEvents;
  readonly failed: readonly FailedItem[];
};

const tick = (self: string, { own, main }: Drive): GoodReport | FailedRound => {
  const closed: Listing[] = [];
  const superseded: Listing[] = [];
  const cut: Listing[] = [];
  const returned: Returned[] = [];
  const cleaned: LetGoNews[] = [];
  const started: Started[] = [];
  const failed: FailedItem[] = [];
  try {
    const runs = countOf(own.labels?.[RUNS_LABEL]) ?? DEFAULT_RUNS;
    const express = expressOf(main);
    if ("on" in express && !express.on) {
      return halt("express-off", "");
    }
    const looked = appResult<Spaces>(["ls"]);
    if ("failed" in looked && !windowSilent(looked.failed)) {
      return halt("herdr", looked.failed);
    }
    const all = "ok" in looked ? looked.ok.spaces : [];
    const space = spaceOf(all, self);
    if ("ok" in looked && space === undefined) {
      return halt("herdr", `the drive terminal ${self} is in no space of Herdr.app`);
    }
    const full = repo();
    const login = gh(["api", "user", "--jq", ".login"]).trim();
    const now = Date.now();
    const dashboard = keptDashboard(full, DRIVE_DASHBOARD);
    const version = ownVersion(plugin);
    const machine = machineRefreshed(full, dashboard.number, login, version, now);
    if ("unread" in express) {
      throw new Failure(express.unread);
    }
    if (space === undefined) {
      throw new Failure(`herdr-app ls: ${WINDOW_SILENT}`);
    }
    const origin = originDefault(main);
    const settings = parseOrderSettings(settingsAt(main, origin.sha));
    if ("problems" in settings) {
      return halt("settings", settings.problems.join("; "));
    }
    const letGoes = readLetGo(main);
    const comments = commentsOf(full, dashboard.number);
    const lock = depsLockNow(full, now);
    const heartbeats = parseHeartbeats(comments, now, HEARTBEAT_STALE_MS);
    const heartbeat = heartbeats.find((hb) => hb.commentId === machine.id);
    const contested = contestedIssuesOf(heartbeats, login);
    const queueDashboard = keptDashboard(full, QUEUE_DASHBOARD);
    const entries = queueOf(commentsOf(full, queueDashboard.number));
    const github = readGithub(full, settings.excludeLabels);
    const terminals = childrenOf(main, self);
    const taken = github.issues
      .filter(
        (issue) =>
          issue.inSet &&
          (byHand(issue.labels) ||
            contested.has(issue.number) ||
            assignedTo(issue.assignees, login)),
      )
      .map((issue) => issue.number);
    const ends = readEnds(full, login, [
      ...new Set([
        ...terminals.flatMap((t) => (t.issue === null ? [] : [t.issue])),
        ...taken,
        ...letGoes.map((entry) => entry.issue),
      ]),
    ]);
    const depsBody = depsDashboardBody(github.issues);
    const lastRun = lastRunOf(depsBody);
    const known = newestKnown(heartbeats, lock, lastRun);
    const labelled = labelledOf(own);
    const stepFor = (copy: Installed, moves: Moves): Step =>
      stepOf(version, labelled, copy, known, moves, Date.now());
    const installed = installedCopy(plugin, main);
    const keptMoves = seenIn(installed, version.version, movesOf(own));
    const due = stepFor(installed, keptMoves);
    const state: TickState = {
      runs,
      terminals,
      ends,
      shown: shownOf(all),
      issues: github.issues,
      tries: triesOf(depsBody),
      depsStarts: depsStartsOf(own, version),
      version,
      depsVersion: lastRun?.version ?? null,
      behind: due.kind !== "current",
      stopping: false,
      login,
      silent: silentMachinesOf(heartbeats, login),
      depsLocked: lock !== null,
      others: othersOf(heartbeats, login),
      passed: heartbeat?.passed ?? new Map(),
      contested,
      settledFiles: settings.settledFiles,
      readySince: readySinceOf(entries),
      unstarted: unstartedOf(own),
      unclosed: new Set(),
      nowMs: now,
    };
    const round = roundOf(state);
    const urlOf = (issue: number | null): string | null =>
      issue === null
        ? null
        : (ends.get(issue)?.url ??
          github.issues.find((found) => found.number === issue)?.url ??
          null);
    const listing = (terminal: DriveTerminal): Listing => ({
      kind: terminal.kind,
      issue: terminal.issue,
      url: urlOf(terminal.issue),
      terminal: terminal.terminal,
    });
    const attempted = (step: FailedStep, issue: number | null, item: () => void): boolean => {
      try {
        item();
        return true;
      } catch (error) {
        if (error instanceof Halt) {
          throw error;
        }
        failed.push({ step, issue, url: urlOf(issue), error: messageOf(error) });
        return false;
      }
    };
    const place: Place = {
      full,
      login,
      announcer: { dashboard: dashboard.number, own: machine, now },
    };
    let askExists = github.askExists;
    const askEnsured = (): void => {
      if (!askExists) {
        labelEnsured("ask", ...LABELS.ask);
        askExists = true;
      }
    };
    for (const n of round.takenByHand) {
      attempted("unmark", n, () => {
        gh(["issue", "edit", String(n), "--remove-label", "driving"]);
      });
    }
    const toldAs = { closed, superseded, cut };
    const unfinished: DriveTerminal[] = [];
    for (const judged of round.judged) {
      const { terminal } = judged;
      const n = terminal.issue;
      const end = n === null ? undefined : ends.get(n);
      const way = wayOf(judged, end, state.shown);
      if (way.to === "goes-on") {
        if (
          n !== null &&
          end !== undefined &&
          (!end.labels.includes("driving") || end.labels.includes("ask"))
        ) {
          attempted("labels", n, () => {
            labelsRepaired(full, login, n);
          });
        }
      } else if (way.to === "close") {
        const done = attempted("close", n, () => {
          for (const action of way.actions) {
            closing(main, terminal, action);
          }
          if (way.told !== null) {
            toldAs[way.told].push(listing(terminal));
          }
        });
        if (!done) {
          unfinished.push(terminal);
        }
      } else {
        const done = attempted(way.kind === "Release" ? "release" : "return", n, () => {
          const body = way.kind === "Return" ? returnBody(main, way.run, way.outcome, end) : "";
          const ended = gaveBack(place, main, way.run, way.kind, body, askEnsured);
          const told = ended === "unreturned" && way.kind === "Finish" ? way.unreturned : ended;
          if (told === "superseded") {
            superseded.push(listing(terminal));
          } else if (told === "returned" && way.kind !== "Release") {
            returned.push({ ...listing(terminal), outcome: way.outcome });
          } else if (told === "released" && way.kind === "Release" && way.told === "cut") {
            cut.push(listing(terminal));
          }
        });
        if (!done) {
          unfinished.push(terminal);
        }
      }
    }
    const machines = new Set(heartbeats.map((hb) => hb.login.toLowerCase()));
    for (const entry of letGoes) {
      const step = letGoStep(entry, ends.get(entry.issue), login, machines, contested);
      attempted("cleanup", entry.issue, () => {
        if (step === "drop") {
          dropLetGo(main, entry);
        } else if (step === "clean") {
          const news = cleanLetGo(main, entry, origin.branch, urlOf(entry.issue));
          if (news !== null) {
            cleaned.push(news);
          }
        }
      });
    }
    const stopping = stopAsked(self);
    const handled: TickState = {
      ...state,
      stopping,
      unclosed: new Set(
        failed.flatMap(({ step, issue }) => (step === "close" && issue !== null ? [issue] : [])),
      ),
    };
    const planned = plan(handled);
    const goingJudged = planned.round.judged.filter((j) => j.outcome === "going");
    const goingOf = (terminal: DriveTerminal): Going => ({
      ...listing(terminal),
      status: terminal.status ?? "none",
    });
    const going = goingJudged.map(({ terminal }) => goingOf(terminal));
    const waitedFor = [...going, ...unfinished.map(goingOf)];
    const stop: Stop | null = !stopping
      ? null
      : terminals.length === 0
        ? { kind: "stopped" }
        : { kind: "stopping", waitsFor: waitsForOf(waitedFor) };
    const offered = handled.behind || stopping ? 0 : planned.round.free;
    const keptWeekly = heartbeat?.weekly ?? null;
    const keptHeldUntil =
      !stopping &&
      heartbeat !== undefined &&
      heartbeat.heldUntil !== null &&
      Date.parse(heartbeat.heldUntil) > now
        ? heartbeat.heldUntil
        : null;
    const canStart = planned.starts.length > 0 || planned.shared.length > 0;
    const labelHeld = heldLineOf(own);
    const keptHeld =
      !stopping &&
      labelHeld !== null &&
      Date.parse(labelHeld.until) > now &&
      now - Date.parse(labelHeld.readAt) < READING_FRESH_MS
        ? labelHeld
        : null;
    const reads = canStart
      ? keptHeld === null
      : needsReading(offered, planned.round.deps, keptWeekly, keptHeldUntil, now);
    const room = reads ? roomCheck(keepLabelOf(own)) : null;
    const readAtMs = Date.now();
    const weekly =
      room !== null && "sevenDay" in room
        ? weeklyOf(room.sevenDay, room.keep, readAtMs)
        : keptWeekly;
    const waitUntil =
      room !== null && room.status === "wait" ? localIsoAt(Date.parse(room.until)) : null;
    const held: HeldLine | null = !canStart
      ? null
      : room === null
        ? keptHeld
        : room.status === "wait" && waitUntil !== null
          ? heldLineFrom(room, waitUntil, new Date(readAtMs).toISOString())
          : null;
    const deal: Deal =
      room !== null && room.status === "room"
        ? dealt(
            planned.shared,
            {
              login,
              free: planned.slots - planned.starts.length,
              weekly: weeklyOf(room.sevenDay, room.keep, readAtMs),
            },
            state.others,
            planned.passed,
            now,
          )
        : { starts: [], left: [], passed: planned.passed };
    const tried = new Set<number>();
    if (held !== null) {
      if (held !== keptHeld) {
        core(["label", self, `${HELD_LABEL}=${JSON.stringify(held)}`]);
      }
    } else {
      if (own.labels?.[HELD_LABEL] !== undefined) {
        core(["label", self, `${HELD_LABEL}=`]);
      }
      for (const s of [...planned.starts, ...deal.starts]) {
        if (started.length >= planned.round.free || stopAsked(self)) {
          break;
        }
        const run = (): void => {
          started.push({
            ...s,
            terminal: core<{ readonly address: string }>(
              childRun(main, space, s, process.env["PATH"] ?? "", randomUUID()),
            ).address,
            session: remoteName(space.name, topicOf(s)),
          });
        };
        if (s.kind === "deps") {
          const counted = depsStartsLine(depsStartCounted(handled, planned.round), version);
          core(["label", self, `${DEPS_STARTS_LABEL}=${counted}`]);
          run();
          continue;
        }
        tried.add(s.issue);
        const issue = github.issues.find((found) => found.number === s.issue);
        if (issue === undefined) {
          continue;
        }
        attempted("claim", s.issue, () => {
          const orphan = planned.round.standings.get(s.issue) === "orphan";
          if (claimTried(place, issue, state.silent, orphan) === "started") {
            run();
          }
        });
      }
    }
    const claimsFailed = failed.filter(({ step }) => step === "claim");
    const unstarted = stillUnstarted(handled, planned, tried);
    const unstartedText = unstartedLine(
      new Map([
        ...unstarted,
        ...claimsFailed.flatMap(({ issue, error }) =>
          issue === null ? [] : [[issue, error] as const],
        ),
      ]),
    );
    if (unstartedText !== (own.labels?.[UNSTARTED_LABEL] ?? "")) {
      core(["label", self, `${UNSTARTED_LABEL}=${unstartedText}`]);
    }
    failed.push(
      ...[...unstarted].map(([issue, error]): FailedItem => ({
        step: "claim",
        issue,
        url: urlOf(issue),
        error,
      })),
    );
    const startedRuns = started.flatMap((s) => (s.kind === "deps" ? [] : [s.issue]));
    const readiness = readinessOf(handled, planned.round, tried, new Set(startedRuns));
    const { posts, deletes } = queueChanges(entries, readiness);
    for (const { issue, commentId } of deletes) {
      attempted("queue", issue, () => {
        commentDeleted(full, commentId);
      });
    }
    let posted = false;
    for (const issue of posts) {
      attempted("queue", issue, () => {
        commentPosted(full, queueDashboard.number, readyComment(issue));
        posted = true;
      });
    }
    const rows = queueRowsOf(
      posted ? queueOf(commentsOf(full, queueDashboard.number)) : entries,
      readiness,
      handled.issues,
    );
    const queueBody = renderQueueBody(rows);
    if (queueBody !== queueDashboard.body) {
      bodyEdited(full, queueDashboard.number, queueBody);
    }
    const { step, moves }: Stepped =
      due.kind === "update" && !stopping && installed.kind === "installed"
        ? updatedTo(due.to, main, installed, keptMoves, stepFor)
        : { step: due, moves: keptMoves };
    const movesText = step.kind === "current" ? "" : movesLine(moves);
    if (!stopping && movesText !== (own.labels?.[MOVES_LABEL] ?? "")) {
      core(["label", self, `${MOVES_LABEL}=${movesText}`]);
    }
    const needs = !stopping && step.kind === "held" ? { version: step.needs, why: step.why } : null;
    const versions: Versions = {
      version: versionText(version),
      needs,
      movesTo: !stopping && step.kind === "move" ? step.to : null,
      moved:
        labelled !== null && isAbove(version.version, labelled.version)
          ? { from: labelled.version, to: version.version }
          : null,
    };
    const since = new Date(now - MERGED_WINDOW_MS).toISOString();
    const merged = mergedSince(origin.branch, since);
    const runElsewhere = runElsewhereOf(heartbeats, login);
    const body = renderDashboardBody(
      snapshotOf(
        github.issues.filter((issue) => !issue.dashboard),
        holdingOf(handled, planned.round, sharedCandidatesOf(handled, planned.round), runElsewhere),
        holdWaits(handled.issues),
        merged.map((pr) => ({ number: pr.number, title: pr.title, url: pr.url })),
        { count: rows.length, number: queueDashboard.number },
        machinesOf(heartbeats, { commentId: machine.id, login, version, needs, stop }),
      ),
    );
    if (body !== dashboard.body) {
      bodyEdited(full, dashboard.number, body);
    }
    const working = [...going, ...started];
    const heartbeatBody = renderHeartbeat({
      login,
      version,
      needs,
      stop,
      runs,
      free: Math.max(0, offered - startedRuns.length),
      heldUntil: room === null ? (keptHeld?.until ?? keptHeldUntil) : waitUntil,
      weekly,
      passed: deal.passed,
      going: working.map((t) => ({ kind: t.kind, issue: t.issue, url: t.url })),
      updatedAtIso: new Date(now).toISOString(),
    });
    commentEdited(full, machine.id, heartbeatBody);
    const shown = { number: dashboard.number, url: dashboard.url };
    const holding =
      stop?.kind !== "stopping" && planned.round.free > startedRuns.length
        ? holdingOf(handled, planned.round, startableIssuesOf(handled, planned.round), runElsewhere)
        : [];
    const digestNow = (): Digest => ({
      since,
      merged,
      decisions: decisionsSince(since),
      waits: [...waitsOf(handled), ...cleanupWaits(cleanupTargets(main))],
    });
    if (stop !== null) {
      const told = {
        ...versions,
        holding,
        closed,
        returned,
        superseded,
        cut,
        letGo: cleaned,
        failed,
        dashboard: shown,
      };
      return stop.kind === "stopped"
        ? { status: "stopped", ...told, digest: digestNow() }
        : { status: "stopping", ...told, going: waitedFor };
    }
    if (held !== null) {
      return {
        status: "held",
        runs,
        ...versions,
        holding,
        keep: held.keep,
        ...(held.reason === "usage"
          ? {
              reason: held.reason,
              until: held.until,
              fiveHour: held.fiveHour,
              sevenDay: held.sevenDay,
            }
          : { reason: held.reason, until: held.until }),
        closed,
        returned,
        superseded,
        cut,
        letGo: cleaned,
        failed,
        going,
        dashboard: shown,
      };
    }
    if (
      going.length === 0 &&
      started.length === 0 &&
      deal.left.length > 0 &&
      claimsFailed.length === 0
    ) {
      return {
        status: "waiting",
        runs,
        ...versions,
        holding,
        left: deal.left,
        closed,
        returned,
        superseded,
        cut,
        letGo: cleaned,
        failed,
        dashboard: shown,
      };
    }
    if (!planned.idle) {
      return {
        status: "going",
        runs,
        ...versions,
        holding,
        started,
        left: deal.left,
        closed,
        returned,
        superseded,
        cut,
        letGo: cleaned,
        failed,
        going,
        dashboard: shown,
      };
    }
    return {
      status: "idle",
      runs,
      ...versions,
      holding,
      started: [],
      closed,
      returned,
      superseded,
      cut,
      letGo: cleaned,
      failed,
      dashboard: shown,
      digest: digestNow(),
    };
  } catch (error) {
    if (error instanceof Halt) {
      throw error;
    }
    return {
      status: "failed",
      error: messageOf(error),
      events: { started, closed, returned, superseded, cut, letGo: cleaned },
      failed,
    };
  }
};

const failingReport = (
  self: string,
  own: CoreDetail,
  { error, events, failed }: FailedRound,
  beganMs: number,
): FailingReport => {
  const { status, failing } = failingStep(failingOf(own), { beganMs, endedMs: Date.now(), error });
  const sinceMs = Date.parse(failing.since);
  const report: FailingReport = {
    status: "failing",
    since: localIsoAt(sinceMs),
    stopsAt: localIsoAt(sinceMs + FAILING_LIMIT_MS),
    error: failing.error,
    ...events,
    failed,
  };
  if (status === "stop") {
    throw new Halt(
      "failing",
      `${failing.error} (since ${localTimeOf(report.since)})`,
      reportText(report, "events"),
    );
  }
  core(["label", self, `${FAILING_LABEL}=${JSON.stringify(failing)}`]);
  return report;
};

const roundReport = (self: string, drive: Drive): Report => {
  const beganMs = Date.now();
  const round = tick(self, drive);
  if (round.status === "failed") {
    return failingReport(self, drive.own, round, beganMs);
  }
  if (drive.own.labels?.[FAILING_LABEL] !== undefined) {
    core(["label", self, `${FAILING_LABEL}=`]);
  }
  return round;
};

const tellingOf = (shown: string | undefined, key: string | null, asked: boolean): Telling => {
  if (!asked && (key === null || shown === key)) {
    return "events";
  }
  return shown === undefined ? "first" : "full";
};

const toldLine = (self: string, own: CoreDetail, report: Report, asked: boolean): string => {
  const shown = own.labels?.[SHOWN_LABEL];
  const key = report.status === "failing" || report.movesTo !== null ? null : reportKeyOf(report);
  const turn = turnOf(own);
  const labels = [
    ...(own.labels?.[ANSWERED_LABEL] === turn ? [] : [`${ANSWERED_LABEL}=${turn}`]),
    ...(key !== null && key !== shown ? [`${SHOWN_LABEL}=${key}`] : []),
    ...(report.status === "failing" && asked && shown !== undefined ? [`${SHOWN_LABEL}=`] : []),
    ...(report.status !== "failing" && report.moved !== null ? [`${PLUGIN_LABEL}=${plugin}`] : []),
  ];
  if (labels.length > 0) {
    core(["label", self, ...labels]);
  }
  return statusLine({
    status: report.status,
    report: reportText(report, tellingOf(shown, key, asked)),
  });
};

const waitOn = (self: string, seconds: number): HcAnswer => {
  const result = coreResult<{ readonly reason: string; readonly children: readonly unknown[] }>(
    ["wait", "--children", "any", self, "--timeout", String(seconds)],
    asTerminal(self),
  );
  if ("error" in result) {
    return halt("herdr", result.error.message);
  }
  if (result.ok.reason === "timeout") {
    return "timeout";
  }
  if (result.ok.reason === "message") {
    return "message";
  }
  return result.ok.children.length > 0 ? "news" : "empty";
};

const nobody = (): RunOptions => ({
  env: Object.fromEntries(
    Object.entries(process.env).flatMap(([key, value]) =>
      key === "HC_TERMINAL_ID" || value === undefined ? [] : [[key, value]],
    ),
  ),
});

type Look = { readonly by: WokeBy; readonly answers: readonly WaitAnswer[] };

const look = (self: string, own: CoreDetail, heldWakes: boolean): Look => {
  const began = Date.now();
  const held = heldWakes ? heldLineOf(own) : null;
  const heldIn = held === null ? null : Date.parse(held.until) - began;
  const answers: WaitAnswer[] = [];
  for (;;) {
    const step = waitStep(answers, Date.now() - began, heldIn);
    if (step.status === "woke") {
      return { by: step.by, answers };
    }
    if (step.status === "pause") {
      pause(step.seconds * 1000);
      answers.push({ seconds: step.seconds, answer: "paused" });
    } else {
      answers.push({ seconds: step.seconds, answer: waitOn(self, step.seconds) });
    }
  }
};

const DRIVE_SCRIPT = "skills/ex-drive/scripts/drive.sh";

const upFailure = ({ dir }: Copy): string | null => {
  const result = run([join(dir, DRIVE_SCRIPT), "up"], { timeoutMs: UP_LIMIT_MS });
  return result.code === 0 && field(parseJson(result.stdout), "status") === "up"
    ? null
    : saidBy(result);
};

const comeFailedNow = (self: string, moves: Moves, to: string, why: string): Moves => {
  const failed = comeFailed(moves, {
    to,
    why: whyOf(`plugin ${to} did not come up: ${why}`),
    atMs: Date.now(),
  });
  core(["label", self, `${MOVES_LABEL}=${movesLine(failed)}`], nobody());
  return failed;
};

const newerCopy = (self: string, { own, main }: Drive): Copy | null => {
  const copies = candidatesOf(
    { version: ownVersion(plugin).version, dir: plugin },
    labelledOf(own),
    installedCopy(plugin, main),
    movesOf(own),
    Date.now(),
  );
  let moves = movesOf(own);
  for (const copy of copies) {
    const why = copy.dir === plugin ? null : upFailure(copy);
    if (why === null) {
      return copy.dir === plugin ? null : copy;
    }
    moves = comeFailedNow(self, moves, copy.version, why);
  }
  return null;
};

const servedBy = (self: string, { version, dir }: Copy): string => {
  const result = run([join(dir, DRIVE_SCRIPT), "serve"]);
  if (isObject(parseJson(result.stdout))) {
    return result.stdout;
  }
  comeFailedNow(self, movesOf(driveOf(self, nobody()).own), version, saidBy(result));
  return statusLine({ status: "failing", report: "" });
};

const lastRound = (self: string, report: Report & { readonly status: "stopped" }): string => {
  if (stopAsked(self)) {
    core(["label", self, `${STOP_LABEL}=stopped`, `${ROLE_LABEL}=`]);
    throw new Halt("stopped", "", reportText(report, "full"));
  }
  core([
    "label",
    self,
    `${ANSWERED_LABEL}=`,
    ...(report.moved === null ? [] : [`${PLUGIN_LABEL}=${plugin}`]),
  ]);
  return statusLine({ status: "idle", report: reportText(report, "events") });
};

const rounds = (self: string, first: CoreDetail): string => {
  const began = Date.now();
  let spent: readonly WaitAnswer[] = [];
  let own = first;
  for (;;) {
    const asked = turnOf(own) !== own.labels?.[ANSWERED_LABEL];
    const { by, answers }: Pick<Look, "answers"> & { readonly by: WokeBy | null } = asked
      ? { by: null, answers: [] }
      : look(self, own, failingOf(own) === null);
    if (by === "message") {
      core(["label", self, `${ANSWERED_LABEL}=`]);
      return statusLine({ status: "message", report: "" });
    }
    spent = [...spent, ...answers];
    const news = by === "news" || (by === "held" && heldLineOf(own)?.reason === "usage");
    const drive = driveOf(self);
    const report = roundReport(self, drive);
    if (report.status === "stopped") {
      return lastRound(self, report);
    }
    const moving = report.status !== "failing" && report.movesTo !== null;
    const changed =
      report.status !== "failing" &&
      !moving &&
      (news || reportKeyOf(report) !== drive.own.labels?.[SHOWN_LABEL]);
    if (asked || changed || hasEvents(report)) {
      return toldLine(self, drive.own, report, asked);
    }
    if (moving || !lookFits(spent, Date.now() - began)) {
      return statusLine({ status: report.status, report: "" });
    }
    own = driveOf(self, nobody()).own;
  }
};

const serve = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("serve takes no argument");
  }
  const self = selfOf();
  const drive = driveOf(self, nobody());
  const newer = newerCopy(self, drive);
  return newer === null ? rounds(self, drive.own) : servedBy(self, newer);
};

const up = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("up takes no argument");
  }
  driveOf(selfOf(), nobody());
  return statusLine({ status: "up", version: versionText(ownVersion(plugin)) });
};

const SUBCOMMANDS: Readonly<Record<Subcommand, (args: readonly string[]) => string>> = {
  start,
  stop: stopDrive,
  serve,
  up,
};

const isSubcommand = (command: string | undefined): command is Subcommand =>
  command !== undefined && Object.hasOwn(SUBCOMMANDS, command);

const main = (argv: readonly string[]): string => {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    return USAGE;
  }
  const [command, ...rest] = argv;
  if (!isSubcommand(command)) {
    throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
  try {
    return SUBCOMMANDS[command](rest);
  } catch (error) {
    if (!(error instanceof Halt)) {
      throw error;
    }
    if (command === "serve" && error.reason !== "not-drive") {
      run(["hc", "label", "--json", selfOf(), `${FAILING_LABEL}=`]);
    }
    const message = stopMessage(error.reason, command, error.detail);
    if (command === "up") {
      throw new Failure(message);
    }
    return stop(error.reason, error.events === "" ? message : `${message}\n${error.events}`);
  }
};

export const drive = (args: readonly string[]): RunResult => ended("drive", USAGE, main, args);

entry(import.meta.url, "drive", USAGE, main);
