module coordination {
  pure val MACHINES = Set("a", "b")
  pure val PEOPLE = Set("p")
  pure val LOGINS = MACHINES.union(PEOPLE)
  pure val ISSUES = Set(1, 2)
  pure val BY_NUMBER = List(1, 2)
  pure val RUNS = 2
  pure val HEARTBEAT_STALE = 3
  pure val LOCK_TTL = 2
  pure val MERGE_RETRY_CAP = 3
  pure val DEPS_TRIES = 2
  pure val VERSIONS = Set(1, 2)
  pure val NEWEST = 3

  type Touch = Append(str) | Section({ file: str, name: str }) | Unknown(str) | Wide(str)

  type Issue = {
    open: bool,
    assignees: Set[str],
    assigned: str -> int,
    doing: bool,
    driving: bool,
    ask: bool,
    cut: bool,
    blocked: bool,
    touches: Set[Touch],
    judged: Set[Touch],
    recorded: Set[Touch],
    designed: Set[Touch],
    version: int,
  }

  type Lock = { id: int, login: str, updated: int, byHand: bool, version: int }

  type Heartbeat = { updated: int, version: int, takingOver: Set[int], takingFrom: Set[str], givingBack: Set[int] }

  type Status = Starting | Working | Checked | Dirty | Resolving | Merged | Blocked | Erred | Done | DoneAfterClose | CutDone

  type HandBack = NotHandedBack | CapExceeded | NoPush

  type Terminal = {
    id: int,
    issue: int,
    deps: bool,
    status: Status,
    driven: bool,
    live: bool,
    shown: bool,
    lost: bool,
    read: Issue,
    touches: Set[Touch],
    tries: int,
    handBack: HandBack,
    told: bool,
  }

  type DepsStage = Take | Posted | Holding | Writing

  type DepsRun = { id: int, tab: int, byHand: bool, version: int, dueTo: Set[int], stage: DepsStage, comment: int, sawLapsed: bool, slept: bool }

  type GiveBack = Release | Return | Finish

  type Op =
    | Removed(int)
    | GiveBackAnnounce(int)
    | GiveBackCheck({ terminal: int, issue: int, kind: GiveBack })
    | ReleaseClaim({ terminal: int, issue: int })
    | ReleaseEdit({ terminal: int, issue: int })
    | ReturnClaim({ terminal: int, issue: int })
    | ReturnUnassign({ terminal: int, issue: int })
    | ReturnComment({ terminal: int, issue: int })
    | ReturnAsk(int)
    | ReturnRelease({ terminal: int, issue: int })
    | FinishClaim({ terminal: int, issue: int })
    | FinishEdit({ terminal: int, issue: int })
    | TakeoverAnnounce({ issue: int, gone: Set[str] })
    | TakeoverCheck({ issue: int, gone: Set[str], path: str })
    | ClaimRead({ issue: int, gone: Set[str], path: str })
    | ClaimRemoveDead({ issue: int, gone: Set[str] })
    | ClaimAdd(int)
    | ClaimCheck({ issue: int, path: str })
    | ClaimUndo(int)
    | ClaimDriving({ issue: int, path: str, marked: bool })
    | RecoverRead(int)
    | RecoverUndo(int)
    | DropDriving(int)
    | DepsStart
    | HeartbeatEdit

  type Standing = Out | Running | Released | Elsewhere | Person | Announced | Free | Orphan | Silent

  type DepsLock = { holder: Lock, expiredIds: Set[int] }

  type Judged = { terminal: Terminal, outcome: str }

  type Round = {
    lock: DepsLock,
    silent: int -> Set[str],
    contested: int -> Set[str],
    judged: Set[Judged],
    standings: int -> Standing,
    takenByHand: Set[int],
    stale: Set[int],
    dueTo: Set[int],
    free: int,
    deps: str,
    behind: bool,
  }

  type Tick = {
    now: int,
    round: Round,
    ops: List[Op],
    finaled: bool,
    seen: Set[int],
    foretold: Set[int],
    afterWake: bool,
  }

  type Comments = { now: int, afterWake: bool, heartbeats: str -> Heartbeat, locks: Set[Lock] }

  type Phase = Idle | Refreshed({ now: int, afterWake: bool }) | CommentsRead(Comments) | Ticking(Tick)

  type Machine = {
    awake: bool,
    alive: bool,
    settled: bool,
    phase: Phase,
    terminals: Set[Terminal],
    depsRuns: Set[DepsRun],
    lastTick: int,
    version: int,
    opened: int,
    label: int,
    highest: int,
    depsVersion: int,
    starts: int -> int,
    counted: int,
  }

  type Tries = { version: int, total: int, byDrives: int }

  type Join = { at: int, by: str, inGap: bool }

  type World = {
    now: int,
    serial: int,
    issues: int -> Issue,
    locks: Set[Lock],
    heartbeats: str -> Heartbeat,
    stale: Set[int],
    manual: int -> str,
    returned: int -> str,
    joined: int -> Join,
    wroteOnLost: bool,
    mergedLost: bool,
    mergedDirty: bool,
    cuts: int -> int,
    askedAfterCut: bool,
    tries: int -> Tries,
    startedTooOften: bool,
    startedBehind: bool,
    startedLower: bool,
    moveTouchedRuns: bool,
    released: int,
    lastRun: int,
    raced: Set[int],
    moved: Set[int],
    guessed: Set[Set[int]],
    happened: Set[str],
    machines: str -> Machine,
  }

  var w: World

  pure val freshIssue: Issue = {
    open: true,
    assignees: Set(),
    assigned: LOGINS.mapBy(_ => -1),
    doing: false,
    driving: false,
    ask: false,
    cut: false,
    blocked: false,
    touches: Set(),
    judged: Set(),
    recorded: Set(),
    designed: Set(),
    version: 1,
  }

  pure def fileOf(touch: Touch): str =
    match touch {
      | Append(file) => file
      | Section(s) => s.file
      | Unknown(file) => file
      | Wide(file) => file
    }

  pure def isWide(touch: Touch): bool =
    match touch {
      | Wide(_) => true
      | _ => false
    }

  pure def isSection(touch: Touch): bool =
    match touch {
      | Section(_) => true
      | _ => false
    }

  pure def touchesConflict(x: Touch, y: Touch): bool =
    fileOf(x) == fileOf(y) and (isWide(x) or isWide(y) or (isSection(x) and x == y))

  pure def conflictingTouches(a: Set[Touch], b: Set[Touch]): bool = a.exists(x => b.exists(y => touchesConflict(x, y)))

  pure def sharesFile(a: Set[Touch], b: Set[Touch]): bool =
    a.map(x => fileOf(x)).intersect(b.map(y => fileOf(y))) != Set()

  pure def recordedBy(issue: Issue, version: int): Issue = { ...issue, recorded: issue.judged, version: version }

  pure def plannedOf(issue: Issue): Set[Touch] = if (issue.designed != Set()) issue.designed else issue.recorded

  pure def foretold(issue: Issue): bool = plannedOf(issue) == issue.touches

  pure val NO_TRY: Tries = { version: 1, total: 0, byDrives: 0 }

  pure val UNTRIED: int -> Tries = ISSUES.mapBy(_ => NO_TRY)

  pure val UNSTARTED: int -> int = ISSUES.mapBy(_ => 0)

  pure val freshMachine: Machine = {
    awake: true,
    alive: true,
    settled: false,
    phase: Idle,
    terminals: Set(),
    depsRuns: Set(),
    lastTick: -1,
    version: 1,
    opened: 1,
    label: 1,
    highest: 1,
    depsVersion: 1,
    starts: UNSTARTED,
    counted: 1,
  }

  pure def openedWith(m: Machine, version: int): Machine =
    { ...m, version: version, opened: version, label: version, highest: version, starts: UNSTARTED, counted: version }

  pure val VERSION_ODDS = 4

  pure val TOUCH_ROLLS = 13

  pure def touchesOf(roll: int): Set[Touch] =
    if (roll <= 4) Set(Append("f"))
    else if (roll <= 6) Set(Section({ file: "f", name: "s1" }))
    else if (roll <= 8) Set(Section({ file: "f", name: "s2" }))
    else if (roll == 9) Set(Append("f"), Section({ file: "f", name: "s1" }))
    else if (roll == 10) Set(Wide("f"))
    else if (roll == 11) Set(Section({ file: "f", name: "s1" }))
    else Set(Section({ file: "f", name: "s2" }))

  pure def judgedOf(roll: int): Set[Touch] =
    if (roll <= 10) touchesOf(roll)
    else if (roll <= 12) Set(Unknown("f"))
    else Set(Wide("f"))

  action init = {
    nondet touched = ISSUES.setOfMaps(1.to(TOUCH_ROLLS)).oneOf()
    nondet versions = 1.to(VERSION_ODDS).oneOf()
    nondet works = MACHINES.setOfMaps(VERSIONS).oneOf()
    nondet installed = MACHINES.setOfMaps(VERSIONS).oneOf()
    nondet wrote = ISSUES.setOfMaps(VERSIONS).oneOf()
    val differ = versions == 1
    pure def drawn(from: str -> int, login: str): int = if (differ) from.get(login) else 1
    val issues = ISSUES.mapBy(i => recordedBy(
      { ...freshIssue, touches: touchesOf(touched.get(i)), judged: judgedOf(touched.get(i)) },
      if (differ) wrote.get(i) else 1
    ))
    w' = {
      now: 0,
      serial: 0,
      issues: issues,
      locks: Set(),
      heartbeats: MACHINES.mapBy(login => { updated: -1, version: drawn(works, login), takingOver: Set(), takingFrom: Set(), givingBack: Set() }),
      stale: Set(),
      manual: ISSUES.mapBy(_ => ""),
      returned: ISSUES.mapBy(_ => ""),
      joined: ISSUES.mapBy(_ => { at: -1, by: "", inGap: false }),
      wroteOnLost: false,
      mergedLost: false,
      mergedDirty: false,
      cuts: ISSUES.mapBy(_ => 0),
      askedAfterCut: false,
      tries: UNTRIED,
      startedTooOften: false,
      startedBehind: false,
      startedLower: false,
      moveTouchedRuns: false,
      released: if (differ) 2 else 1,
      lastRun: 0,
      raced: Set(),
      moved: Set(),
      guessed: Set(),
      happened: Set(),
      machines: MACHINES.mapBy(login =>
        openedWith({ ...freshMachine, depsVersion: drawn(installed, login) }, drawn(works, login))
      ),
    }
  }

  pure def claimWinner(issue: Issue): str =
    issue.assignees.fold("", (best, a) =>
      if (best == "" or issue.assigned.get(a) < issue.assigned.get(best)) a else best
    )

  pure def inSet(issue: Issue): bool = issue.open and not(issue.ask)

  pure def unjudged(world: World, version: int): Set[int] =
    ISSUES.filter(i => world.stale.contains(i) or world.issues.get(i).version != version)

  pure def triesAt(world: World, version: int, i: int): int =
    val tries = world.tries.get(i)
    if (tries.version == version) tries.total else 0

  pure def startsOf(m: Machine, i: int): int = if (m.counted == m.version) m.starts.get(i) else 0

  pure def expired(lock: Lock, now: int): bool = now - lock.updated >= LOCK_TTL

  pure def depsLockOf(locks: Set[Lock], now: int): DepsLock =
    val live = locks.filter(l => not(expired(l, now)))
    {
      holder: live.fold({ id: -1, login: "", updated: -1, byHand: false, version: 0 }, (best, l) =>
        if (best.id == -1 or l.id < best.id) l else best
      ),
      expiredIds: locks.filter(l => expired(l, now)).map(l => l.id),
    }

  pure def silentLogins(heartbeats: str -> Heartbeat, now: int, login: str, i: int): Set[str] =
    MACHINES.filter(x =>
      x != login
      and heartbeats.get(x).updated >= 0
      and now - heartbeats.get(x).updated >= HEARTBEAT_STALE
      and not(heartbeats.get(x).givingBack.contains(i))
    )

  pure def newestOf(versions: Set[int]): int = versions.fold(0, (best, version) => if (version > best) version else best)

  pure def newestKnown(world: World, read: Comments, lock: DepsLock): int =
    newestOf(
      MACHINES.map(x => read.heartbeats.get(x))
        .filter(h => h.updated >= 0 and read.now - h.updated < HEARTBEAT_STALE)
        .map(h => h.version)
        .union(Set(lock.holder.version, world.lastRun))
    )

  pure def usable(m: Machine): int = newestOf(Set(m.depsVersion, m.label))

  pure def contestedIssuesOf(heartbeats: str -> Heartbeat, login: str): int -> Set[str] =
    ISSUES.mapBy(i =>
      MACHINES.filter(x => x != login and heartbeats.get(x).takingOver.contains(i))
        .map(x => heartbeats.get(x).takingFrom)
        .flatten()
    )

  pure def outcomeOf(t: Terminal, issue: Issue, login: str, contested: int -> Set[str]): str =
    if (not(t.deps) and (issue.doing or not(issue.assignees.contains(login)) or (t.live and contested.get(t.issue).contains(login))))
      if ((issue.assignees == Set() or issue.assignees.contains(login)) and not(issue.open) and t.live and t.status == DoneAfterClose) "finished" else "superseded"
    else if (t.live)
      match t.status {
        | Blocked => "asks"
        | Erred => "error"
        | Done => if (t.deps) "finished" else "ended"
        | DoneAfterClose => if (not(issue.open)) "finished" else "ended"
        | CutDone => if (issue.open) "cut" else "ended"
        | _ => "going"
      }
    else if (t.deps or not(issue.open)) "finished"
    else if (not(t.shown)) "released"
    else if (t.status == CutDone) "cut"
    else "exited"

  type Here = { running: Set[int], released: Set[int] }

  pure def standingOf(issue: Issue, i: int, login: str, here: Here, silent: Set[str], contested: Set[str]): Standing =
    val mine = issue.assignees.contains(login)
    if (here.running.contains(i)) Running
    else if (here.released.contains(i)) Released
    else if (not(inSet(issue))) Out
    else if (issue.assignees.exists(a => a != login and (issue.doing or not(issue.driving) or not(silent.contains(a))))) Elsewhere
    else if (issue.doing) Person
    else if (contested.contains(login) or (issue.assignees == Set() and contested != Set())) Announced
    else if (issue.assignees == Set()) Free
    else if (not(mine)) Silent
    else if (issue.driving) Orphan
    else Person

  pure def holdsIssue(outcome: str): bool = not(Set("finished", "released", "cut", "superseded").contains(outcome))

  pure def isRun(t: Terminal): bool = not(t.deps)

  pure def going(t: Terminal): bool =
    t.live and Set(Starting, Working, Checked, Dirty, Resolving, Merged).contains(t.status)

  pure def givenBack(issue: Issue): bool =
    issue.open and issue.assignees == Set() and issue.ask and not(issue.doing)

  pure def isReleased(outcome: str): bool = Set("released", "cut").contains(outcome)

  pure def giveBackOps(t: Terminal, kind: GiveBack): List[Op] =
    List(GiveBackAnnounce(t.issue), GiveBackCheck({ terminal: t.id, issue: t.issue, kind: kind }))

  pure def judgedOp(t: Terminal, outcome: str, issue: Issue): List[Op] =
    if (outcome == "going") List()
    else if (t.deps or outcome == "finished") List(Removed(t.id))
    else if (outcome == "superseded") if (t.told and givenBack(issue)) giveBackOps(t, Finish) else List(Removed(t.id))
    else giveBackOps(t, if (isReleased(outcome)) Release else Return)

  pure def startOps(issue: int, gone: Set[str], path: str): List[Op] =
    if (gone.size() > 0)
      List(TakeoverAnnounce({ issue: issue, gone: gone }), TakeoverCheck({ issue: issue, gone: gone, path: path }))
    else List(ClaimRead({ issue: issue, gone: gone, path: path }))

  pure val FINALE: List[Op] = List(HeartbeatEdit)

  pure def roundOf(world: World, read: Comments, login: str): Round =
    val lock = depsLockOf(read.locks, read.now)
    val own = world.machines.get(login)
    val contested = contestedIssuesOf(read.heartbeats, login)
    val judged = own.terminals.map(t => {
      terminal: t,
      outcome: outcomeOf(t, if (t.deps) freshIssue else world.issues.get(t.issue), login, contested),
    })
    val held = judged.filter(j => isRun(j.terminal) and holdsIssue(j.outcome)).map(j => j.terminal.issue)
    val released = judged.filter(j => isRun(j.terminal) and isReleased(j.outcome)).map(j => j.terminal.issue)
    val silent = ISSUES.mapBy(i => silentLogins(read.heartbeats, read.now, login, i))
    val standings = ISSUES.mapBy(i =>
      standingOf(world.issues.get(i), i, login, { running: held, released: released }, silent.get(i), contested.get(i))
    )
    val goingRuns = judged.filter(j => isRun(j.terminal) and j.outcome == "going").size()
    val stale = unjudged(world, own.version).filter(i => inSet(world.issues.get(i)) and standings.get(i) != Running)
    val dueTo = stale.filter(i => triesAt(world, own.version, i) < DEPS_TRIES and startsOf(own, i) < DEPS_TRIES)
    val depsGoing = judged.exists(j => j.terminal.deps and j.outcome == "going")
    val deps =
      if (lock.holder.id != -1 or depsGoing) "going"
      else if (judged.exists(j => j.terminal.deps)) "pick"
      else if (dueTo != Set()) "start"
      else "pick"
    {
      lock: lock,
      silent: silent,
      contested: contested,
      judged: judged,
      standings: standings,
      takenByHand: ISSUES.filter(i => world.issues.get(i).open and world.issues.get(i).doing and world.issues.get(i).driving),
      stale: stale,
      dueTo: dueTo,
      free: if (RUNS - goingRuns > 0) RUNS - goingRuns else 0,
      deps: deps,
      behind: newestOf(Set(newestKnown(world, read, lock), usable(own))) > own.version,
    }

  pure def waitsForItsParts(issue: Issue): bool = issue.cut and issue.blocked

  pure def tickOf(world: World, read: Comments, login: str, passed: Set[int]): { world: World, tick: Tick } =
    val round = roundOf(world, read, login)
    val judged = round.judged
    val standings = round.standings
    val takenByHand = round.takenByHand
    val free = round.free
    val own = world.machines.get(login)
    val unread = unjudged(world, own.version)
    pure def standing(kinds: Set[Standing]): Set[int] = ISSUES.filter(i => kinds.contains(standings.get(i)))
    val ownOrphans = standing(Set(Orphan))
    val unmarks = takenByHand.fold(List(), (acc, i) => acc.append(DropDriving(i)))
    val candidates = standing(Set(Free, Orphan, Silent)).filter(i => not(unread.contains(i)) and not(world.issues.get(i).blocked))
    val left = candidates.intersect(passed).exclude(ownOrphans)
    val silentOnes = standing(Set(Silent))
    val begun = ownOrphans.union(silentOnes)
    val waiting = begun.filter(i => waitsForItsParts(world.issues.get(i)))
    pure def rankOf(i: int): int = if (ownOrphans.contains(i)) 0 else if (silentOnes.contains(i)) 1 else 2
    val inOrder = List(0, 1, 2).foldl(List(), (acc, rank) => acc.concat(BY_NUMBER.select(i => rankOf(i) == rank)))
    val workedOutside = standing(Set(Out)).filter(i =>
      val issue = world.issues.get(i)
      issue.open and (issue.doing or (issue.driving and issue.assignees != Set()))
    )
    val taken = standing(Set(Running, Elsewhere, Person, Announced)).union(workedOutside)
    val startable = inOrder.foldl(Set(), (acc, i) =>
      val others = taken.union(acc).union(begun.exclude(waiting).filter(j => rankOf(j) < rankOf(i)))
      if (candidates.contains(i) and others.forall(j => not(conflictingTouches(plannedOf(world.issues.get(i)), plannedOf(world.issues.get(j))))))
        acc.union(Set(i))
      else acc
    )
    val picked = inOrder.foldl(List(), (acc, i) =>
      if (startable.contains(i) and not(left.contains(i)) and acc.length() < free) acc.append(i) else acc
    )
    val depsDue = free > 0 and round.deps == "start"
    val startsDeps = depsDue and not(round.behind)
    val starts =
      if (round.behind) List()
      else if (startsDeps) List(DepsStart)
      else if (free > 0 and round.deps == "pick")
        picked.foldl(List(), (acc, i) =>
          acc.concat(startOps(
            i,
            world.issues.get(i).assignees.intersect(round.silent.get(i)),
            match standings.get(i) {
              | Silent => "takeover"
              | Orphan => "orphan"
              | _ => "free"
            },
          ))
        )
      else List()
    val judgedOps = judged.fold(List(), (acc, j) => acc.concat(judgedOp(j.terminal, j.outcome, if (isRun(j.terminal)) world.issues.get(j.terminal.issue) else freshIssue)))
    val tags =
      (if (round.lock.holder.byHand) Set("depsByHand") else Set())
        .union(if (judged.exists(j => isRun(j.terminal) and j.outcome == "superseded")) Set("runSuperseded") else Set())
        .union(if (judged.exists(j => isRun(j.terminal) and j.terminal.live and takenByHand.contains(j.terminal.issue))) Set("runEndedByTake") else Set())
        .union(if (free > 0 and round.deps == "pick" and left.size() > 0) Set("leftToOther") else Set())
        .union(if (standing(Set(Announced)).exists(i => world.issues.get(i).assignees.contains(login))) Set("yielded") else Set())
        .union(if (free > 0 and round.deps == "pick" and round.stale.exists(i => triesAt(world, own.version, i) >= DEPS_TRIES)) Set("depsGivenUp") else Set())
        .union(if (free > 0 and round.deps == "pick" and round.stale.exists(i => triesAt(world, own.version, i) < DEPS_TRIES and startsOf(own, i) >= DEPS_TRIES)) Set("mismatchGivenUp") else Set())
        .union(if (waiting != Set()) Set("cutOrphaned") else Set())
        .union(if (round.behind and (depsDue or (round.deps == "pick" and picked.length() > 0))) Set("heldBack") else Set())
    val tick: Tick = {
      now: read.now,
      round: round,
      ops: unmarks.concat(judgedOps).concat(starts),
      finaled: false,
      seen: taken.union(begun).exclude(waiting),
      foretold: ISSUES.filter(i => foretold(world.issues.get(i))),
      afterWake: read.afterWake,
    }
    val noticed = withMachine(world, login, x => {
      ...x,
      terminals: x.terminals.map(t =>
        if (isRun(t) and world.issues.get(t.issue).assignees != Set() and not(world.issues.get(t.issue).assignees.contains(login)))
          { ...t, lost: true }
        else t
      ),
      starts: if (startsDeps) ISSUES.mapBy(i => startsOf(x, i) + (if (round.stale.contains(i)) 1 else 0)) else x.starts,
      counted: if (startsDeps) x.version else x.counted,
    })
    {
      world: {
        ...noticed,
        startedTooOften: world.startedTooOften or (startsDeps and round.stale.forall(i => startsOf(own, i) >= DEPS_TRIES)),
        startedBehind: world.startedBehind or (round.behind and starts != List()),
        startedLower: world.startedLower or (own.version < own.highest and starts != List()),
        happened: world.happened.union(tags),
      },
      tick: tick,
    }

  pure def withMachine(world: World, login: str, f: Machine => Machine): World =
    { ...world, machines: world.machines.setBy(login, f) }

  pure def withIssue(world: World, i: int, f: Issue => Issue): World =
    { ...world, issues: world.issues.setBy(i, f) }

  pure def removed(world: World, login: str, id: int): World =
    withMachine(world, login, m => {
      ...m,
      terminals: m.terminals.filter(t => t.id != id),
      depsRuns: m.depsRuns.filter(r => r.tab != id),
    })

  pure def lostCheck(world: World, login: str, i: int): World =
    val winner = claimWinner(world.issues.get(i))
    { ...world, wroteOnLost: world.wroteOnLost or (winner != "" and winner != login) }

  pure def tagged(world: World, tag: str): World = { ...world, happened: world.happened.union(Set(tag)) }

  pure def unassigned(issue: Issue, login: str): Issue = { ...issue, assignees: issue.assignees.exclude(Set(login)) }

  pure def assignedTo(issue: Issue, login: str, serial: int): Issue =
    if (issue.assignees.contains(login)) issue
    else { ...issue, assignees: issue.assignees.union(Set(login)), assigned: issue.assigned.set(login, serial) }

  pure def depsRunOf(id: int, tab: int, byHand: bool, version: int, dueTo: Set[int]): DepsRun =
    { id: id, tab: tab, byHand: byHand, version: version, dueTo: dueTo, stage: Take, comment: -1, sawLapsed: false, slept: false }

  pure def opened(world: World, login: str, issue: int, deps: bool, dueTo: Set[int]): World =
    val t = {
      id: world.serial,
      issue: issue,
      deps: deps,
      status: if (deps) Working else Starting,
      driven: false,
      live: true,
      shown: true,
      lost: false,
      read: freshIssue,
      touches: Set(),
      tries: 0,
      handBack: NotHandedBack,
      told: false,
    }
    {
      ...withMachine(world, login, m => {
        ...m,
        terminals: m.terminals.union(Set(t)),
        depsRuns: if (deps) m.depsRuns.union(Set(depsRunOf(world.serial, world.serial, false, m.depsVersion, dueTo))) else m.depsRuns,
      }),
      serial: world.serial + 1,
    }

  pure def finished(world: World, login: str, r: { terminal: int, issue: int }): World =
    tagged({
      ...removed(world, login, r.terminal),
      returned: if (givenBack(world.issues.get(r.issue))) world.returned.set(r.issue, login) else world.returned,
    }, "returnFinished")

  pure def terminalOf(world: World, login: str, id: int): Set[Terminal] =
    world.machines.get(login).terminals.filter(t => t.id == id)

  pure def exec(world: World, login: str, tick: Tick, op: Op): { world: World, tick: Tick } =
    match op {
      | Removed(id) => { world: removed(world, login, id), tick: tick }
      | GiveBackAnnounce(i) => {
          world: { ...world, heartbeats: world.heartbeats.setBy(login, h => { ...h, updated: world.now, takingOver: Set(), takingFrom: Set(), givingBack: Set(i) }) },
          tick: tick,
        }
      | GiveBackCheck(c) =>
          val r = { terminal: c.terminal, issue: c.issue }
          if (contestedIssuesOf(world.heartbeats, login).get(c.issue).contains(login))
            { world: tagged(removed(world, login, c.terminal), "giveBackDropped"), tick: tick }
          else { world: world, tick: { ...tick, ops: List(match c.kind {
            | Release => ReleaseClaim(r)
            | Return => ReturnClaim(r)
            | Finish => FinishClaim(r)
          }).concat(tick.ops) } }
      | ReleaseClaim(r) =>
          val issue = world.issues.get(r.issue)
          if (issue.open and not(issue.doing) and claimWinner(issue) == login)
            { world: world, tick: { ...tick, ops: List(ReleaseEdit(r)).concat(tick.ops) } }
          else { world: removed(world, login, r.terminal), tick: tick }
      | ReleaseEdit(r) => {
          world: tagged(
            removed(withIssue(lostCheck(world, login, r.issue), r.issue, x => { ...unassigned(x, login), driving: false }), login, r.terminal),
            if (terminalOf(world, login, r.terminal).exists(t => t.status == CutDone and t.shown)) "cutReleased" else "released"
          ),
          tick: tick,
        }
      | ReturnClaim(r) =>
          val issue = world.issues.get(r.issue)
          val assigned = issue.assignees.contains(login)
          if (issue.doing) { world: removed(world, login, r.terminal), tick: tick }
          else if (not(issue.open) or not(assigned) or claimWinner(issue) != login)
            if (assigned) { world: world, tick: { ...tick, ops: List(ReturnUnassign(r)).concat(tick.ops) } }
            else { world: removed(world, login, r.terminal), tick: tick }
          else { world: world, tick: { ...tick, ops: List(ReturnComment(r), ReturnAsk(r.issue), ReturnRelease(r)).concat(tick.ops) } }
      | ReturnUnassign(r) => {
          world: removed(withIssue(world, r.issue, x => unassigned(x, login)), login, r.terminal),
          tick: tick,
        }
      | ReturnComment(r) => {
          world: {
            ...withMachine(lostCheck(world, login, r.issue), login, m => {
              ...m,
              terminals: m.terminals.map(t => if (t.id == r.terminal) { ...t, told: true } else t),
            }),
            askedAfterCut: world.askedAfterCut or terminalOf(world, login, r.terminal).exists(t => t.status == CutDone),
          },
          tick: tick,
        }
      | ReturnAsk(i) => { world: withIssue(lostCheck(world, login, i), i, x => { ...x, ask: true }), tick: tick }
      | ReturnRelease(r) =>
          val checked = lostCheck(world, login, r.issue)
          val edited = withIssue(checked, r.issue, x => { ...unassigned(x, login), driving: false })
          {
            world: tagged(removed({
              ...edited,
              returned: if (edited.issues.get(r.issue).ask and not(edited.issues.get(r.issue).doing)) edited.returned.set(r.issue, login) else edited.returned,
            }, login, r.terminal), "returned"),
            tick: tick,
          }
      | FinishClaim(r) =>
          val issue = world.issues.get(r.issue)
          if (not(givenBack(issue))) { world: removed(world, login, r.terminal), tick: tick }
          else if (issue.driving) { world: world, tick: { ...tick, ops: List(FinishEdit(r)).concat(tick.ops) } }
          else { world: finished(world, login, r), tick: tick }
      | FinishEdit(r) => {
          world: finished(withIssue(world, r.issue, x => { ...x, driving: false }), login, r),
          tick: tick,
        }
      | TakeoverAnnounce(c) => {
          world: { ...world, heartbeats: world.heartbeats.setBy(login, h => { ...h, updated: world.now, takingOver: Set(c.issue), takingFrom: c.gone, givingBack: Set() }) },
          tick: tick,
        }
      | TakeoverCheck(c) =>
          if (c.gone.subseteq(silentLogins(world.heartbeats, tick.now, login, c.issue)))
            {
              world: if (c.path == "orphan") tagged(world, "orphanTakeover") else world,
              tick: {
                ...tick,
                ops: List(ClaimRead(c)).concat(tick.ops),
              },
            }
          else { world: tagged(world, "takeoverDropped"), tick: tick }
      | ClaimRead(c) =>
          val found = world.issues.get(c.issue)
          if (c.path == "orphan" and not(inSet(found) and found.driving and not(found.doing) and found.assignees.contains(login)))
            { world: tagged(world, "orphanGone"), tick: tick }
          else if (found.doing)
            { world: tagged(world, if (c.path == "takeover") "takeoverByHand" else "claimSkipped"), tick: tick }
          else if (found.assignees.exclude(c.gone.union(Set(login))) != Set())
            { world: tagged(world, "claimForestalled"), tick: tick }
          else if (not(inSet(found)))
            { world: tagged(world, "claimGone"), tick: tick }
          else
            val removal = if (c.gone.size() > 0) List(ClaimRemoveDead({ issue: c.issue, gone: c.gone })) else List()
            {
              world: world,
              tick: {
                ...tick,
                ops: removal.concat(List(ClaimAdd(c.issue), ClaimCheck({ issue: c.issue, path: c.path }))).concat(tick.ops),
              },
            }
      | ClaimRemoveDead(c) => {
          world: withIssue(world, c.issue, x => { ...x, assignees: x.assignees.exclude(c.gone) }),
          tick: tick,
        }
      | ClaimAdd(i) => {
          world: {
            ...withIssue(world, i, x => assignedTo(x, login, world.serial)),
            serial: world.serial + 1,
          },
          tick: tick,
        }
      | ClaimCheck(c) =>
          val issue = world.issues.get(c.issue)
          val won = claimWinner(issue) == login
          val undone = issue.assignees.contains(login) and not(won and issue.doing)
          if (not(won) or issue.ask or issue.doing)
            {
              world: tagged(world, if (won and issue.doing) "claimByHand" else if (won) "claimReturned" else "claimLost"),
              tick: if (undone) { ...tick, ops: List(ClaimUndo(c.issue)).concat(tick.ops) } else tick,
            }
          else { world: world, tick: { ...tick, ops: List(ClaimDriving({ issue: c.issue, path: c.path, marked: issue.driving })).concat(tick.ops) } }
      | ClaimDriving(c) =>
          val claimed = world.issues.get(c.issue)
          val resumed = if (claimed.cut and not(claimed.blocked)) tagged(world, "cutResumed") else world
          val labelled = if (c.marked) resumed else withIssue(resumed, c.issue, x => { ...x, driving: true })
          val raced = ISSUES.exists(j =>
            val other = world.issues.get(j)
            j != c.issue and not(tick.seen.contains(j)) and other.assignees != Set()
              and conflictingTouches(plannedOf(world.issues.get(c.issue)), plannedOf(other))
          )
          val guessedBeside = ISSUES.filter(j =>
            j != c.issue and world.issues.get(j).assignees != Set()
              and not(Set(c.issue, j).subseteq(tick.foretold))
          )
          {
            world: {
              ...tagged(opened(labelled, login, c.issue, false, Set()), c.path),
              raced: if (raced) world.raced.union(Set(c.issue)) else world.raced.exclude(Set(c.issue)),
              guessed: world.guessed.filter(p => not(p.contains(c.issue))).union(guessedBeside.map(j => Set(c.issue, j))),
            },
            tick: tick,
          }
      | DropDriving(i) => { world: withIssue(world, i, x => { ...x, driving: false }), tick: tick }
      | ClaimUndo(i) => { world: withIssue(world, i, x => unassigned(x, login)), tick: tick }
      | RecoverRead(i) =>
          val issue = world.issues.get(i)
          val started = claimWinner(issue) == login and issue.driving and not(issue.ask)
          if (issue.assignees.contains(login) and not(started) and not(issue.doing and claimWinner(issue) == login))
            { world: world, tick: { ...tick, ops: List(RecoverUndo(i)).concat(tick.ops) } }
          else { world: world, tick: tick }
      | RecoverUndo(i) => { world: tagged(withIssue(world, i, x => unassigned(x, login)), "claimRecovered"), tick: tick }
      | DepsStart => {
          world: opened(world, login, 0, true, tick.round.dueTo),
          tick: tick,
        }
      | HeartbeatEdit => {
          world: {
            ...world,
            heartbeats: world.heartbeats.set(login, {
              updated: world.now,
              version: world.machines.get(login).version,
              takingOver: Set(),
              takingFrom: Set(),
              givingBack: Set(),
            }),
          },
          tick: tick,
        }
    }

  pure def news(m: Machine): bool = m.terminals.exists(t => not(going(t)))

  pure val LEAVE_ODDS = 4

  action refresh(login: str, due: bool): bool = all {
    val m = w.machines.get(login)
    all {
      m.awake,
      m.alive,
      m.phase == Idle,
      due,
      w' = withMachine(
        { ...w, heartbeats: w.heartbeats.setBy(login, h => { ...h, updated: w.now, takingOver: Set(), takingFrom: Set(), givingBack: Set() }) },
        login,
        x => { ...x, phase: Refreshed({ now: w.now, afterWake: true }) },
      ),
    },
  }

  pure def refreshed(m: Machine): bool =
    match m.phase {
      | Refreshed(_) => true
      | _ => false
    }

  action readsComments(login: str): bool = all {
    val m = w.machines.get(login)
    all {
      m.awake,
      m.alive,
      refreshed(m),
      w' = withMachine(w, login, x => {
        ...x,
        phase: match x.phase {
          | Refreshed(r) => CommentsRead({ now: r.now, afterWake: r.afterWake, heartbeats: w.heartbeats, locks: w.locks })
          | _ => x.phase
        },
      }),
    },
  }

  pure def commentsRead(m: Machine): bool =
    match m.phase {
      | CommentsRead(_) => true
      | _ => false
    }

  pure def planned(world: World, login: str, passed: Set[int]): World =
    match world.machines.get(login).phase {
      | CommentsRead(read) =>
          val started = tickOf(world, read, login, passed)
          val ops = if (started.tick.ops.length() == 0) FINALE else started.tick.ops
          withMachine(started.world, login, x => {
            ...x,
            phase: Ticking({ ...started.tick, ops: ops, finaled: started.tick.ops.length() == 0 }),
          })
      | _ => world
    }

  action readsIssues(login: str): bool = all {
    val m = w.machines.get(login)
    all {
      m.awake,
      m.alive,
      commentsRead(m),
      nondet passed = ISSUES.powerset().oneOf()
      nondet leaves = 1.to(LEAVE_ODDS).oneOf()
      w' = planned(w, login, if (leaves == 1) passed else Set()),
    },
  }


  pure def pending(m: Machine): bool =
    match m.phase {
      | Ticking(t) => t.ops.length() > 0
      | _ => false
    }

  pure def proceeded(world: World, login: str): World =
    val m = world.machines.get(login)
    match m.phase {
      | Ticking(t) =>
          val op = t.ops.head()
          val done = exec(world, login, { ...t, ops: t.ops.tail() }, op)
          val rest =
            if (done.tick.ops.length() == 0 and not(done.tick.finaled))
              { ...done.tick, ops: FINALE, finaled: true }
            else done.tick
          withMachine(done.world, login, x =>
            if (op == HeartbeatEdit) { ...x, phase: Idle, lastTick: world.now, settled: x.settled or t.afterWake }
            else { ...x, phase: Ticking(rest) }
          )
      | _ => world
    }

  type Applied = Nothing | OnlyAssignee | OnlyDriving | Whole

  pure def issueOf(op: Op): int =
    match op {
      | GiveBackAnnounce(i) => i
      | GiveBackCheck(c) => c.issue
      | ReleaseClaim(r) => r.issue
      | ReleaseEdit(r) => r.issue
      | ReturnClaim(r) => r.issue
      | ReturnUnassign(r) => r.issue
      | ReturnComment(r) => r.issue
      | ReturnAsk(i) => i
      | ReturnRelease(r) => r.issue
      | FinishClaim(r) => r.issue
      | FinishEdit(r) => r.issue
      | TakeoverAnnounce(c) => c.issue
      | TakeoverCheck(c) => c.issue
      | ClaimRead(c) => c.issue
      | ClaimRemoveDead(c) => c.issue
      | ClaimAdd(i) => i
      | ClaimCheck(c) => c.issue
      | ClaimUndo(i) => i
      | ClaimDriving(c) => c.issue
      | RecoverRead(i) => i
      | RecoverUndo(i) => i
      | DropDriving(i) => i
      | _ => 0
    }

  pure def recovers(op: Op): bool =
    match op {
      | ClaimAdd(_) => true
      | ClaimCheck(_) => true
      | ClaimUndo(_) => true
      | ClaimDriving(_) => true
      | _ => false
    }

  pure def leftAssigned(login: str, issue: Issue, applied: Applied): Issue =
    val off = if (applied == OnlyDriving) issue else unassigned(issue, login)
    if (applied == OnlyAssignee) off else { ...off, driving: false }

  pure def halfWritten(world: World, login: str, tick: Tick, op: Op, applied: Applied): World =
    if (applied == Nothing) world
    else
      match op {
        | ReleaseEdit(r) => withIssue(lostCheck(world, login, r.issue), r.issue, x => leftAssigned(login, x, applied))
        | ReturnRelease(r) => withIssue(lostCheck(world, login, r.issue), r.issue, x => leftAssigned(login, x, applied))
        | ReturnUnassign(r) => withIssue(world, r.issue, x => unassigned(x, login))
        | FinishEdit(r) => withIssue(world, r.issue, x => { ...x, driving: false })
        | ClaimDriving(c) => withIssue(world, c.issue, x => { ...x, driving: true })
        | GiveBackAnnounce(_) => exec(world, login, tick, op).world
        | ReturnComment(_) => exec(world, login, tick, op).world
        | ReturnAsk(_) => exec(world, login, tick, op).world
        | TakeoverAnnounce(_) => exec(world, login, tick, op).world
        | ClaimRemoveDead(_) => exec(world, login, tick, op).world
        | ClaimAdd(_) => exec(world, login, tick, op).world
        | ClaimUndo(_) => exec(world, login, tick, op).world
        | RecoverUndo(_) => exec(world, login, tick, op).world
        | DropDriving(_) => exec(world, login, tick, op).world
        | _ => world
      }

  pure def callsGithub(op: Op): bool =
    match op {
      | Removed(_) => false
      | DepsStart => false
      | _ => true
    }

  pure def failedTag(op: Op): str =
    match op {
      | ReleaseEdit(_) => "releaseFailed"
      | ReturnAsk(_) => "returnFailed"
      | ReturnRelease(_) => "returnFailed"
      | ClaimAdd(_) => "claimFailed"
      | ClaimCheck(_) => "claimFailed"
      | ClaimDriving(_) => "claimFailed"
      | _ => "callFailed"
    }

  pure def failed(world: World, login: str, applied: Applied): World =
    match world.machines.get(login).phase {
      | Ticking(t) =>
          val op = t.ops.head()
          val half = tagged(halfWritten(world, login, t, op, applied), failedTag(op))
          val written = match op {
            | ClaimCheck(c) => if (c.path == "takeover") tagged(half, "takeoverFailed") else half
            | ClaimDriving(c) => if (c.path == "takeover") tagged(half, "takeoverFailed") else half
            | _ => half
          }
          if (op == HeartbeatEdit) withMachine(written, login, x => { ...x, phase: Idle })
          else
            val rest = t.ops.tail().foldl({ ops: List(), dropping: true }, (acc, o) =>
              val drop = acc.dropping and issueOf(o) == issueOf(op)
              { ops: if (drop) acc.ops else acc.ops.append(o), dropping: drop }
            ).ops
            val ops = (if (recovers(op)) List(RecoverRead(issueOf(op))) else List()).concat(rest)
            withMachine(written, login, x => {
              ...x,
              phase: Ticking(if (ops.length() == 0 and not(t.finaled)) { ...t, ops: FINALE, finaled: true } else { ...t, ops: ops }),
            })
      | _ => world
    }

  action callFails(login: str, applied: Applied): bool = all {
    val m = w.machines.get(login)
    all {
      m.awake,
      m.alive,
      pending(m),
      match m.phase {
        | Ticking(t) => callsGithub(t.ops.head())
        | _ => false
      },
      w' = failed(w, login, applied),
    },
  }

  action proceed(login: str): bool = all {
    val m = w.machines.get(login)
    all {
      m.awake,
      m.alive,
      pending(m),
      w' = proceeded(w, login),
    },
  }

  pure def withTerminal(world: World, login: str, id: int, f: Terminal => Terminal): World =
    withMachine(world, login, m => { ...m, terminals: m.terminals.map(t => if (t.id == id) f(t) else t) })

  pure def heldAlone(issue: Issue, login: str): bool =
    issue.assignees == Set(login) and issue.driving and not(issue.doing)

  pure def freeForPerson(issue: Issue, login: str): bool =
    issue.assignees == Set(login) or (issue.assignees == Set() and not(issue.ask))

  pure def started(world: World, login: str, t: Terminal): World =
    val issue = world.issues.get(t.issue)
    val driven = issue.open and heldAlone(issue, login)
    val undriven = issue.open and not(driven) and freeForPerson(issue, login)
    val begun = withTerminal(world, login, t.id, x => {
      ...x,
      status: if (driven or undriven) Working else Done,
      driven: driven,
      touches: issue.touches,
    })
    if (undriven)
      tagged({
        ...withIssue(begun, t.issue, x => { ...assignedTo(x, login, world.serial), doing: true }),
        serial: world.serial + 1,
      }, "startedUndriven")
    else begun

  pure def ownerChecked(world: World, login: str, t: Terminal, read: Issue): World =
    if (not(t.driven) or heldAlone(read, login))
      withTerminal(world, login, t.id, x => { ...x, status: Checked, read: read })
    else tagged(withTerminal(world, login, t.id, x => { ...x, status: Done }), "mergeRefused")

  action checksOwner(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    isRun(t),
    t.status == Working,
    w' = ownerChecked(w, login, t, w.issues.get(t.issue)),
  }

  pure def baseMoved(world: World, touches: Set[Touch], by: int): World = {
    ...world,
    machines: world.machines.keys().mapBy(login =>
      val m = world.machines.get(login)
      {
        ...m,
        terminals: m.terminals.map(x =>
          if (x.id != by and isRun(x) and x.live and Set(Working, Checked).contains(x.status) and sharesFile(x.touches, touches))
            { ...x, status: Dirty }
          else x
        ),
      }
    ),
  }

  pure def merged(world: World, login: str, t: Terminal): World =
    val done = withIssue(withTerminal(world, login, t.id, x => { ...x, status: Merged }), t.issue, x => { ...x, open: false })
    val inGap = not(heldAlone(world.issues.get(t.issue), login))
    {
      ...done,
      mergedLost: world.mergedLost or (t.driven and not(heldAlone(t.read, login))),
      mergedDirty: world.mergedDirty or t.status == Dirty,
      happened: done.happened.union(Set("merged"))
        .union(if (inGap) Set("mergedInGap") else Set())
        .union(if (t.tries > 0) Set("mergedOnRetry") else Set()),
    }

  action merges(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    t.status == Checked,
    nondet conflicts = Set(true, false).oneOf()
    val done = merged(w, login, t)
    w' = if (conflicts) baseMoved(done, t.touches, t.id) else done,
  }

  action mergesOutside(t: Terminal): bool = all {
    t.live,
    isRun(t),
    Set(Working, Checked).contains(t.status),
    w' = MACHINES.fold(w, (world, login) => withTerminal(world, login, t.id, x => { ...x, status: Dirty })),
  }

  pure def handedBack(world: World, login: str, t: Terminal, why: HandBack, tag: str): World =
    tagged(withTerminal(world, login, t.id, x => { ...x, status: Done, handBack: why }), tag)

  action meetsConflict(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    t.status == Dirty,
    w' = if (t.tries < MERGE_RETRY_CAP) withTerminal(w, login, t.id, x => { ...x, status: Resolving, tries: x.tries + 1 })
      else handedBack(w, login, t, CapExceeded, "capExceeded"),
  }

  action resolves(login: str, t: Terminal, pushed: bool): bool = all {
    w.machines.get(login).awake,
    t.live,
    t.status == Resolving,
    w' = if (pushed) withTerminal(w, login, t.id, x => { ...x, status: Working, read: freshIssue })
      else handedBack(w, login, t, NoPush, "notPushed"),
  }

  action takes(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    t.status == Starting,
    w' = started(w, login, t),
  }

  action designs(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    isRun(t),
    t.status == Working,
    w.issues.get(t.issue).designed != t.touches,
    w' = withIssue(w, t.issue, x => { ...x, designed: t.touches }),
  }

  action cuts(login: str, t: Terminal): bool = all {
    val issue = w.issues.get(t.issue)
    all {
      w.machines.get(login).awake,
      t.live,
      isRun(t),
      t.status == Working,
      issue.open,
      heldAlone(issue, login),
      not(issue.cut),
      w' = {
        ...withIssue(
          withTerminal(w, login, t.id, x => { ...x, status: CutDone }),
          t.issue,
          x => { ...x, cut: true, blocked: true }
        ),
        cuts: w.cuts.setBy(t.issue, n => n + 1),
      },
    },
  }

  action partsMerge(i: int): bool = all {
    w.issues.get(i).blocked,
    w' = withIssue(w, i, x => { ...x, blocked: false }),
  }

  pure def stopped(world: World, login: str, t: Terminal, status: Status): World =
    val changed = withTerminal(world, login, t.id, x => { ...x, status: status })
    if (t.deps) withMachine(changed, login, m => { ...m, depsRuns: m.depsRuns.filter(r => r.tab != t.id) })
    else changed

  action stops(login: str, t: Terminal, status: Status): bool = all {
    w.machines.get(login).awake,
    t.live,
    if (status == DoneAfterClose) t.status == Merged else t.status == Working,
    not(t.deps and status == Done),
    w' = stopped(w, login, t, status),
  }

  pure def killed(world: World, login: str, t: Terminal): World =
    withMachine(world, login, m => { ...m, depsRuns: m.depsRuns.filter(r => r.tab != t.id) })

  action exits(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    w' = killed(withTerminal(w, login, t.id, x => { ...x, live: false }), login, t),
  }

  action closesTab(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.shown,
    w' = killed(withTerminal(w, login, t.id, x => { ...x, live: false, shown: false }), login, t),
  }

  pure def depsEnded(world: World, login: str, dr: DepsRun, tag: str): World =
    val gone = withMachine(world, login, m => {
      ...m,
      depsRuns: m.depsRuns.filter(r => r.id != dr.id),
      terminals: m.terminals.map(t => if (t.id == dr.tab and t.live) { ...t, status: Done } else t),
    })
    if (tag == "") gone else tagged(gone, tag)

  pure def withDepsRun(world: World, login: str, dr: DepsRun): World =
    withMachine(world, login, m => { ...m, depsRuns: m.depsRuns.map(r => if (r.id == dr.id) dr else r) })

  pure def lockDeleted(world: World, ids: Set[int]): World =
    { ...world, locks: world.locks.filter(l => not(ids.contains(l.id))) }

  pure def depsStepped(world: World, login: str, dr: DepsRun): World =
    val lock = depsLockOf(world.locks, world.now)
    val version = dr.version
    val readsAlike = world.machines.get(login).version == version
    match dr.stage {
      | Take =>
          if (lock.holder.id != -1) depsEnded(world, login, dr, "depsLockedOut")
          else
            val swept = lockDeleted(world, lock.expiredIds)
            withDepsRun(
              {
                ...swept,
                serial: world.serial + 1,
                locks: swept.locks.union(Set({ id: world.serial, login: login, updated: world.now, byHand: dr.byHand, version: version })),
              },
              login,
              { ...dr, stage: Posted, comment: world.serial, sawLapsed: lock.expiredIds.size() > 0 },
            )
      | Posted =>
          if (lock.holder.id == dr.comment)
            val attempted = unjudged(world, version).filter(i => inSet(world.issues.get(i)))
            val held = {
              ...withDepsRun(world, login, { ...dr, stage: Holding }),
              tries: if (attempted == Set()) world.tries else ISSUES.mapBy(i =>
                val tries = if (world.tries.get(i).version == version) world.tries.get(i) else { ...NO_TRY, version: version }
                if (attempted.contains(i))
                  { ...tries, total: tries.total + 1, byDrives: tries.byDrives + (if (readsAlike and dr.dueTo.contains(i)) 1 else 0) }
                else NO_TRY
              ),
              happened: world.happened
                .union(if (dr.sawLapsed) Set("lockLapsed") else Set())
                .union(if (attempted.exists(i => triesAt(world, version, i) > 0)) Set("depsRetried") else Set()),
            }
            held
          else depsEnded(lockDeleted(world, Set(dr.comment)), login, dr, "depsLockedOut")
      | Holding =>
          if (lock.holder.id == dr.comment)
            withDepsRun(
              { ...world, locks: world.locks.map(l => if (l.id == dr.comment) { ...l, updated: world.now } else l) },
              login,
              { ...dr, stage: Writing, slept: false },
            )
          else depsEnded(lockDeleted(world, Set(dr.comment)), login, dr, "depsLost")
      | Writing => depsEnded({
          ...lockDeleted(world, Set(dr.comment)),
          stale: Set(),
          issues: ISSUES.mapBy(i => recordedBy(world.issues.get(i), version)),
          tries: UNTRIED,
          lastRun: version,
          moved: world.moved.filter(i => claiming(world, i) or running(world, i)),
        }, login, dr, "")
    }

  pure def claims(op: Op, i: int): bool =
    match op {
      | TakeoverAnnounce(c) => c.issue == i
      | TakeoverCheck(c) => c.issue == i
      | ClaimRead(c) => c.issue == i
      | ClaimRemoveDead(c) => c.issue == i
      | ClaimAdd(n) => n == i
      | ClaimCheck(c) => c.issue == i
      | ClaimDriving(c) => c.issue == i
      | RecoverRead(n) => n == i
      | RecoverUndo(n) => n == i
      | _ => false
    }

  pure def claiming(world: World, i: int): bool =
    MACHINES.exists(x =>
      match world.machines.get(x).phase {
        | Ticking(t) => t.ops.foldl(false, (found, op) => found or claims(op, i))
        | _ => false
      }
    )

  pure def running(world: World, i: int): bool =
    MACHINES.exists(x => world.machines.get(x).terminals.exists(t => isRun(t) and t.live and t.issue == i))

  action depsStep(login: str, dr: DepsRun): bool = all {
    up(w.machines.get(login)),
    w' = depsStepped(w, login, dr),
  }

  pure def up(m: Machine): bool = m.awake and m.alive

  def othersUp(login: str): bool = MACHINES.forall(x => x == login or up(w.machines.get(x)))

  action crash(login: str): bool = all {
    val m = w.machines.get(login)
    all {
      up(m),
      othersUp(login),
      w' = withMachine(w, login, x => {
        ...x,
        alive: false,
        phase: Idle,
        terminals: x.terminals.map(t => { ...t, live: false }),
        depsRuns: Set(),
      }),
    },
  }

  action restart(login: str): bool = all {
    val m = w.machines.get(login)
    all {
      m.awake,
      not(m.alive),
      w' = withMachine(w, login, x => {
        ...openedWith(x, x.depsVersion),
        alive: true,
        settled: false,
        terminals: x.terminals.filter(t => t.live),
        lastTick: -1,
      }),
    },
  }

  action releases = all {
    w.released < NEWEST,
    w' = { ...w, released: w.released + 1 },
  }

  action installs(login: str): bool = all {
    w.machines.get(login).depsVersion < w.released,
    w' = withMachine(w, login, m => { ...m, depsVersion: w.released }),
  }

  pure def worksIn(world: World, login: str, tag: str, f: Machine => Machine): World =
    val before = world.machines.get(login)
    val changed = tagged(withMachine(world, login, f), tag)
    {
      ...changed,
      moveTouchedRuns: world.moveTouchedRuns or changed.machines.get(login).terminals != before.terminals,
    }

  action movesUp(login: str): bool = all {
    val m = w.machines.get(login)
    val target = usable(m)
    all {
      up(m),
      m.phase == Idle,
      target > m.version,
      w' = worksIn(w, login, "driveMoved", x => { ...x, version: target, label: target, highest: newestOf(Set(x.highest, target)) }),
    },
  }

  action comesNotUp(login: str): bool = all {
    val m = w.machines.get(login)
    all {
      up(m),
      m.phase == Idle,
      usable(m) > m.opened,
      w' = worksIn(w, login, "moveFailed", x => { ...x, version: x.opened }),
    },
  }

  action sleep(login: str): bool = all {
    up(w.machines.get(login)),
    othersUp(login),
    w' = withMachine(w, login, x => { ...x, awake: false, depsRuns: x.depsRuns.map(r => { ...r, slept: true }) }),
  }

  action wake(login: str): bool = all {
    not(w.machines.get(login).awake),
    w' = withMachine(w, login, x => {
      ...x,
      awake: true,
      settled: false,
      phase: match x.phase {
        | Idle => Idle
        | Refreshed(r) => Refreshed({ ...r, afterWake: false })
        | CommentsRead(r) => CommentsRead({ ...r, afterWake: false })
        | Ticking(t) => Ticking({ ...t, afterWake: false })
      },
    }),
  }

  action advance = all {
    MACHINES.forall(login =>
      val m = w.machines.get(login)
      not(m.awake and m.alive) or (m.phase == Idle and m.lastTick == w.now and m.depsRuns.forall(r => r.stage != Writing))
    ),
    w' = { ...w, now: w.now + 1 },
  }

  action removesAsk(i: int): bool = all {
    w.issues.get(i).ask,
    w' = {
      ...withIssue(w, i, x => { ...x, ask: false }),
      returned: w.returned.set(i, ""),
    },
  }

  def noneByHand: bool = ISSUES.forall(i => w.manual.get(i) == "" and w.joined.get(i).at < 0)

  action takesByHand(i: int, login: str): bool = all {
    val issue = w.issues.get(i)
    all {
      issue.open,
      issue.assignees.size() == 0,
      not(issue.doing),
      not(issue.ask),
      noneByHand,
      w' = {
        ...withIssue(w, i, x => { ...assignedTo(x, login, w.serial), doing: true }),
        serial: w.serial + 1,
        manual: w.manual.set(i, login),
      },
    },
  }

  pure def unassigns(op: Op, runner: str, i: int, login: str): bool =
    match op {
      | ReleaseEdit(r) => r.issue == i and runner == login
      | ReturnUnassign(r) => r.issue == i and runner == login
      | ReturnRelease(r) => r.issue == i and runner == login
      | ClaimUndo(n) => n == i and runner == login
      | RecoverUndo(n) => n == i and runner == login
      | ClaimRemoveDead(c) => c.issue == i and c.gone.contains(login)
      | _ => false
    }

  pure def unassigning(world: World, i: int, login: str): bool =
    MACHINES.exists(x =>
      match world.machines.get(x).phase {
        | Ticking(t) => t.ops.foldl(false, (found, op) => found or unassigns(op, x, i, login))
        | _ => false
      }
    )

  action takesFromOwnDrive(i: int, login: str): bool = all {
    val issue = w.issues.get(i)
    all {
      issue.open,
      issue.assignees == Set(login),
      not(issue.doing),
      noneByHand,
      w' = {
        ...withIssue(w, i, x => { ...x, doing: true }),
        joined: w.joined.set(i, { at: w.now, by: login, inGap: unassigning(w, i, login) }),
        returned: w.returned.set(i, ""),
      },
    },
  }

  action edits(i: int, roll: int): bool = all {
    w.issues.get(i).open,
    w.stale == Set(),
    w' = {
      ...withIssue(w, i, x => { ...x, touches: touchesOf(roll), judged: judgedOf(roll), designed: Set() }),
      machines: MACHINES.mapBy(login => { ...w.machines.get(login), starts: w.machines.get(login).starts.set(i, 0) }),
      stale: w.stale.union(Set(i)),
      tries: w.tries.set(i, NO_TRY),
      moved: if (claiming(w, i) or running(w, i)) w.moved.union(Set(i)) else w.moved,
    },
  }

  action drives = {
    nondet login = MACHINES.oneOf()
    val m = w.machines.get(login)
    any {
      refresh(login, m.lastTick < w.now or news(m)),
      readsComments(login),
      readsIssues(login),
      proceed(login),
    }
  }

  action callsFail = {
    nondet login = MACHINES.oneOf()
    nondet applied = Set(Nothing, OnlyAssignee, OnlyDriving, Whole).oneOf()
    callFails(login, applied)
  }

  action drivesEarly = {
    nondet login = MACHINES.oneOf()
    refresh(login, true)
  }

  action runsStart = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      takes(login, t),
    }
  }

  action runsDesign = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      designs(login, t),
    }
  }

  action runsCut = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      cuts(login, t),
    }
  }

  action partsEnd = {
    nondet i = ISSUES.oneOf()
    partsMerge(i)
  }

  action runsEnd = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      nondet status = Set(Blocked, Erred, Done, DoneAfterClose).oneOf()
      any { stops(login, t, status), exits(login, t), closesTab(login, t) },
    }
  }

  action runsMerge = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      any { checksOwner(login, t), merges(login, t) },
    }
  }

  pure val PUSH_ODDS = 5

  action runsResolve = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      nondet roll = 1.to(PUSH_ODDS).oneOf()
      any { meetsConflict(login, t), resolves(login, t, roll > 1) },
    }
  }

  action othersMerge = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      mergesOutside(t),
    }
  }

  action othersMergeAgain = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).terminals.size() > 0,
      nondet t = w.machines.get(login).terminals.oneOf()
      all { t.tries > 0, mergesOutside(t) },
    }
  }

  action machinesFall = {
    nondet login = MACHINES.oneOf()
    any { crash(login), sleep(login) }
  }

  action machinesRecover = {
    nondet login = MACHINES.oneOf()
    any { restart(login), wake(login) }
  }

  action drivesMove = {
    nondet login = MACHINES.oneOf()
    movesUp(login)
  }

  pure val VERSION_STEP_ODDS = 5

  action versionsChange = {
    nondet login = MACHINES.oneOf()
    nondet roll = 1.to(VERSION_STEP_ODDS).oneOf()
    any {
      all { roll == 1, releases },
      installs(login),
      all { roll == 1, comesNotUp(login) },
    }
  }

  action machinesCrashBusy = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).depsRuns.exists(r => r.stage == Holding),
      crash(login),
    }
  }

  action depsRunsAct = {
    nondet login = MACHINES.oneOf()
    all {
      w.machines.get(login).depsRuns.size() > 0,
      nondet dr = w.machines.get(login).depsRuns.oneOf()
      depsStep(login, dr),
    }
  }

  action peopleRunDeps = {
    nondet login = MACHINES.oneOf()
    all {
      up(w.machines.get(login)),
      MACHINES.forall(x => w.machines.get(x).depsRuns.forall(r => not(r.byHand))),
      w' = {
        ...withMachine(w, login, m => { ...m, depsRuns: m.depsRuns.union(Set(depsRunOf(w.serial, -1, true, m.depsVersion, Set()))) }),
        serial: w.serial + 1,
      },
    }
  }

  action machinesRecoverSilent = {
    nondet login = MACHINES.oneOf()
    all {
      w.now - w.heartbeats.get(login).updated >= HEARTBEAT_STALE,
      any { restart(login), wake(login) },
    }
  }

  action peopleAct = {
    nondet i = ISSUES.oneOf()
    nondet person = LOGINS.oneOf()
    any { removesAsk(i), takesByHand(i, person), takesFromOwnDrive(i, person) }
  }

  action peopleTakeDuringTakeover = {
    nondet i = ISSUES.oneOf()
    nondet login = MACHINES.oneOf()
    all {
      MACHINES.exists(x => w.heartbeats.get(x).takingOver.contains(i) and w.heartbeats.get(x).takingFrom.contains(login)),
      takesFromOwnDrive(i, login),
    }
  }

  pure val EDIT_ODDS = 10

  action peopleEdit = {
    nondet i = ISSUES.oneOf()
    nondet roll = 1.to(EDIT_ODDS).oneOf()
    nondet touched = 1.to(TOUCH_ROLLS).oneOf()
    all { roll == 1, edits(i, touched) }
  }

  action step = any {
    drives, drives, drives, drives, drives, drives,
    drives, drives, drives, drives, drives, drives,
    drives, drives, drives, drives, drives, drives,
    drives, drives, drives, drives, drives, drives,
    advance, advance, advance, advance, advance, advance, advance, advance,
    runsStart, runsStart, runsStart, runsStart, runsStart, runsStart,
    depsRunsAct, depsRunsAct, depsRunsAct, depsRunsAct, depsRunsAct, depsRunsAct,
    runsDesign, runsDesign,
    runsCut,
    partsEnd,
    runsEnd,
    runsMerge, runsMerge,
    runsResolve, runsResolve, runsResolve,
    othersMerge,
    othersMergeAgain, othersMergeAgain,
    drivesMove, drivesMove, drivesMove, drivesMove, drivesMove, drivesMove,
    versionsChange,
    machinesFall,
    machinesCrashBusy,
    machinesRecover,
    machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent,
    machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent,
    peopleAct,
    peopleTakeDuringTakeover, peopleTakeDuringTakeover,
    peopleEdit,
    peopleRunDeps,
    drivesEarly,
    callsFail,
  }

  pure def settledAwake(m: Machine): bool = m.awake and m.settled

  def settledMachines: Set[str] = MACHINES.filter(login => settledAwake(w.machines.get(login)))

  pure def working(m: Machine): Set[Terminal] = m.terminals.filter(t => t.live and Set(Working, Checked, Dirty, Resolving).contains(t.status))

  def workingRuns: Set[Terminal] =
    settledMachines.fold(Set(), (acc, login) => acc.union(working(w.machines.get(login)).filter(t => isRun(t))))

  invariant oldRunStops =
    MACHINES.forall(login =>
      val m = w.machines.get(login)
      not(up(m)) or m.phase != Idle or m.terminals.forall(t => not(t.live and t.lost))
    )

  invariant mergesOnlyHeld = not(w.mergedLost)

  observation runsOverlap =
    ISSUES.exists(i => MACHINES.forall(login =>
      up(w.machines.get(login)) and working(w.machines.get(login)).exists(t => isRun(t) and t.issue == i)
    ))

  observation startedUndriven = w.happened.contains("startedUndriven")
  observation runMerged = w.happened.contains("merged")
  observation mergeRefused = w.happened.contains("mergeRefused")
  observation mergedInGap = w.happened.contains("mergedInGap")

  invariant noDirtyMerge = not(w.mergedDirty)

  def runs: Set[Terminal] =
    MACHINES.fold(Set(), (acc, login) => acc.union(w.machines.get(login).terminals.filter(t => isRun(t))))

  invariant retryWithinCap = runs.forall(t => 0 <= t.tries and t.tries <= MERGE_RETRY_CAP)

  pure def handedBackRightly(t: Terminal): bool =
    match t.handBack {
      | NotHandedBack => true
      | CapExceeded => t.status == Done and t.tries == MERGE_RETRY_CAP
      | NoPush => t.status == Done and t.tries > 0
    }

  invariant handBackOnlyPastCapOrNoPush = runs.forall(t => handedBackRightly(t))

  def pairs(clash: (Set[Touch], Set[Touch]) => bool): Set[(Terminal, Terminal)] =
    tuples(workingRuns, workingRuns).filter(((x, y)) => x.issue < y.issue and clash(x.touches, y.touches))

  def conflictingPairs: Set[(Terminal, Terminal)] = pairs((a, b) => conflictingTouches(a, b))

  def racedPair(x: Terminal, y: Terminal): bool = w.raced.contains(x.issue) or w.raced.contains(y.issue)

  def movedPair(x: Terminal, y: Terminal): bool = w.moved.contains(x.issue) or w.moved.contains(y.issue)

  def guessedPair(x: Terminal, y: Terminal): bool = w.guessed.contains(Set(x.issue, y.issue))

  invariant noConflictingRunsWhenCurrent =
    w.stale != Set() or conflictingPairs.forall(((x, y)) => racedPair(x, y) or movedPair(x, y) or guessedPair(x, y))

  invariant noDepsLoop =
    ISSUES.forall(i => w.tries.get(i).byDrives < DEPS_TRIES + MACHINES.size())

  invariant depsStartsBounded = not(w.startedTooOften)

  invariant oldStartsNothing = not(w.startedBehind)

  invariant neverLower = not(w.startedLower)

  invariant movesKeepRuns = not(w.moveTouchedRuns)

  observation narrowRunsTogether = pairs((a, b) => sharesFile(a, b) and not(conflictingTouches(a, b))) != Set()
  observation conflictingRunsStale = w.stale != Set() and conflictingPairs != Set()
  observation conflictingRunsRaced = conflictingPairs.exists(((x, y)) => racedPair(x, y))
  observation conflictingRunsMoved =
    w.stale == Set() and conflictingPairs.exists(((x, y)) => movedPair(x, y) and not(racedPair(x, y)))
  observation conflictingRunsGuessed =
    w.stale == Set() and conflictingPairs.exists(((x, y)) => guessedPair(x, y) and not(racedPair(x, y)) and not(movedPair(x, y)))
  observation designFreesWide = pairs((a, b) => not(conflictingTouches(a, b))).exists(((x, y)) =>
    w.stale == Set() and not(racedPair(x, y)) and not(movedPair(x, y)) and not(guessedPair(x, y))
      and conflictingTouches(w.issues.get(x.issue).recorded, w.issues.get(y.issue).recorded))
  observation mergedOnRetry = w.happened.contains("mergedOnRetry")
  observation capExceeded = w.happened.contains("capExceeded")
  observation notPushed = w.happened.contains("notPushed")

  def depsWriters: Set[DepsRun] =
    MACHINES.fold(Set(), (acc, login) =>
      val m = w.machines.get(login)
      if (m.alive) acc.union(m.depsRuns.filter(r => r.stage == Writing and not(r.slept))) else acc
    )

  invariant oneDepsRun = depsWriters.size() <= 1

  invariant withinSlots =
    MACHINES.forall(login => w.machines.get(login).terminals.filter(t => isRun(t) and going(t)).size() <= RUNS)

  def untouched(i: int): bool =
    val by = w.manual.get(i)
    val issue = w.issues.get(i)
    by == "" or (issue.assignees.contains(by) and issue.doing and not(workingRuns.exists(t => t.issue == i)))

  invariant manualRunsUntouched = ISSUES.forall(i => untouched(i))

  def leftAlone(i: int): bool =
    w.joined.get(i).at < 0 or (w.issues.get(i).doing and settledMachines.forall(login =>
      val m = w.machines.get(login)
      m.lastTick <= w.joined.get(i).at or not(working(m).exists(t => isRun(t) and t.issue == i))
    ))

  invariant runEndsWhenTaken = ISSUES.forall(i => leftAlone(i))

  def keptByTaker(i: int): bool =
    val join = w.joined.get(i)
    join.at < 0 or join.inGap or w.issues.get(i).assignees.contains(join.by)

  invariant takerStaysAssigned = ISSUES.forall(i => keptByTaker(i))

  observation takerUnassignedInGap =
    ISSUES.exists(i => w.joined.get(i).inGap and not(w.issues.get(i).assignees.contains(w.joined.get(i).by)))

  def stillReturned(i: int): bool =
    val by = w.returned.get(i)
    val issue = w.issues.get(i)
    by == "" or (issue.ask and not(issue.doing) and not(issue.driving) and not(issue.assignees.contains(by)))

  invariant returnedToPeople = ISSUES.forall(i => stillReturned(i))

  invariant noWriteOnLostIssue = not(w.wroteOnLost)

  invariant cutOnce = ISSUES.forall(i => w.cuts.get(i) <= 1)

  invariant cutNotAsked = not(w.askedAfterCut)

  val orphanTakeover = w.happened.contains("orphanTakeover")

  observation leftToOther = w.happened.contains("leftToOther")
  observation claimForestalled = w.happened.contains("claimForestalled")
  observation claimGone = w.happened.contains("claimGone")
  observation claimLost = w.happened.contains("claimLost")
  observation claimByHand = w.happened.contains("claimByHand")
  observation claimSkipped = w.happened.contains("claimSkipped")
  observation takeoverByHand = w.happened.contains("takeoverByHand")
  observation runEndedByTake = w.happened.contains("runEndedByTake")
  observation tookOver = w.happened.contains("takeover")
  observation takeoverDropped = w.happened.contains("takeoverDropped")
  observation yielded = w.happened.contains("yielded")
  observation orphanRestarted = w.happened.contains("orphan")
  observation lockLapsed = w.happened.contains("lockLapsed")
  observation depsLockedOut = w.happened.contains("depsLockedOut")
  observation depsLost = w.happened.contains("depsLost")
  observation depsRetried = w.happened.contains("depsRetried")
  observation depsGivenUp = w.happened.contains("depsGivenUp")
  observation mismatchGivenUp = w.happened.contains("mismatchGivenUp")
  observation driveMoved = w.happened.contains("driveMoved")
  observation moveFailed = w.happened.contains("moveFailed")
  observation heldBack = w.happened.contains("heldBack")
  observation depsByHand = w.happened.contains("depsByHand")
  observation runSuperseded = w.happened.contains("runSuperseded")
  observation orphanGone = w.happened.contains("orphanGone")
  observation returned = w.happened.contains("returned")
  observation giveBackDropped = w.happened.contains("giveBackDropped")
  observation claimReturned = w.happened.contains("claimReturned")
  observation released = w.happened.contains("released")
  observation cutReleased = w.happened.contains("cutReleased")
  observation cutResumed = w.happened.contains("cutResumed")
  observation cutOrphaned = w.happened.contains("cutOrphaned")
  observation takeoverFailed = w.happened.contains("takeoverFailed")
  observation returnFailed = w.happened.contains("returnFailed")
  observation releaseFailed = w.happened.contains("releaseFailed")
  observation claimFailed = w.happened.contains("claimFailed")
  observation returnFinished = w.happened.contains("returnFinished")
  observation claimRecovered = w.happened.contains("claimRecovered")
}
