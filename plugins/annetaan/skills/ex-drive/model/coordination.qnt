module coordination {
  pure val MACHINES = Set("a", "b")
  pure val PEOPLE = Set("p")
  pure val LOGINS = MACHINES.union(PEOPLE)
  pure val ISSUES = Set(1, 2)
  pure val BY_NUMBER = List(1, 2)
  pure val DEFAULT_RUNS = 2
  pure val HEARTBEAT_STALE = 3
  pure val LOCK_TTL = 2
  pure val MERGE_RETRY_CAP = 3

  type Touch = Append(str) | Section({ file: str, name: str }) | Wide(str)

  type Issue = {
    open: bool,
    assignees: Set[str],
    assigned: str -> int,
    doing: bool,
    driving: bool,
    ask: bool,
    touches: Set[Touch],
    recorded: Set[Touch],
    blockedBy: Set[int],
    held: bool,
  }

  type Lock = { id: int, login: str, updated: int, byHand: bool }

  type Heartbeat = { updated: int, issues: Set[int], takingOver: Set[int], takingFrom: Set[str], givingBack: Set[int] }

  type Status = Starting | Working | Checked | Dirty | Resolving | Merged | Blocked | Erred | Done | DoneAfterClose

  type HandBack = NotHandedBack | CapExceeded | NoPush

  type Terminal = {
    id: int,
    issue: int,
    deps: bool,
    status: Status,
    live: bool,
    shown: bool,
    lost: bool,
    read: Issue,
    touches: Set[Touch],
    tries: int,
    handBack: HandBack,
  }

  type DepsStage = Take | Posted | Holding | Writing

  type DepsRun = { id: int, tab: int, byHand: bool, stage: DepsStage, comment: int, sawLapsed: bool, slept: bool }

  type StaleLabel = Unset | StaleSet(Set[int])

  type Op =
    | Removed(int)
    | RemovedDeps(int)
    | GiveBackAnnounce(int)
    | GiveBackCheck({ terminal: int, issue: int, stopped: bool })
    | ReleaseClaim({ terminal: int, issue: int })
    | ReleaseEdit(int)
    | ReturnClaim({ terminal: int, issue: int })
    | ReturnUnassign({ terminal: int, issue: int })
    | ReturnComment(int)
    | ReturnAsk(int)
    | ReturnRelease({ terminal: int, issue: int })
    | TakeoverAnnounce({ issue: int, gone: Set[str] })
    | TakeoverCheck({ issue: int, gone: Set[str] })
    | ClaimRead({ issue: int, gone: Set[str], path: str })
    | ClaimRemoveDead({ issue: int, gone: Set[str] })
    | ClaimAdd(int)
    | ClaimCheck({ issue: int, path: str })
    | ClaimUndo(int)
    | ClaimDriving({ issue: int, path: str })
    | DropDriving(int)
    | DepsStart
    | HeartbeatEdit

  type Tick = {
    now: int,
    ops: List[Op],
    finaled: bool,
    going: Set[int],
    started: Set[int],
    ownOrphans: Set[int],
    yielding: Set[int],
    returning: Set[int],
    staleSet: Set[int],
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
    lastStale: StaleLabel,
    lastTick: int,
  }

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
    unsettledOrder: Set[int],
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
    touches: Set(),
    recorded: Set(),
    blockedBy: Set(),
    held: false,
  }

  pure def fileOf(touch: Touch): str =
    match touch {
      | Append(file) => file
      | Section(s) => s.file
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

  pure def underway(issue: Issue): bool = issue.doing or issue.assignees != Set()

  pure def goesFirst(issues: int -> Issue, i: int, j: int): bool =
    if (underway(issues.get(i)) == underway(issues.get(j))) i < j else underway(issues.get(i))

  pure def blockersOf(issues: int -> Issue, i: int): Set[int] =
    val issue = issues.get(i)
    if (issue.held) issue.blockedBy
    else if (not(inSet(issue))) Set()
    else ISSUES.filter(j =>
      j != i and inSet(issues.get(j)) and goesFirst(issues, j, i)
        and conflictingTouches(issue.recorded, issues.get(j).recorded)
    )

  pure def judgedIssues(issues: int -> Issue): int -> Issue =
    val current = ISSUES.mapBy(i => { ...issues.get(i), recorded: issues.get(i).touches })
    ISSUES.mapBy(i => { ...current.get(i), blockedBy: blockersOf(current, i) })

  pure val freshMachine: Machine = {
    awake: true,
    alive: true,
    settled: false,
    phase: Idle,
    terminals: Set(),
    depsRuns: Set(),
    lastStale: Unset,
    lastTick: -1,
  }

  pure val TOUCH_ROLLS = 10

  pure def touchesOf(roll: int): Set[Touch] =
    if (roll <= 4) Set(Append("f"))
    else if (roll <= 6) Set(Section({ file: "f", name: "s1" }))
    else if (roll <= 8) Set(Section({ file: "f", name: "s2" }))
    else if (roll == 9) Set(Append("f"), Section({ file: "f", name: "s1" }))
    else Set(Wide("f"))

  pure val HELD_ODDS = 4

  action init = {
    nondet touched = ISSUES.setOfMaps(1.to(TOUCH_ROLLS)).oneOf()
    nondet heldRolls = ISSUES.setOfMaps(1.to(HELD_ODDS)).oneOf()
    val issues = judgedIssues(ISSUES.mapBy(i => {
      ...freshIssue,
      touches: touchesOf(touched.get(i)),
      held: heldRolls.get(i) == 1,
    }))
    w' = {
      now: 0,
      serial: 0,
      issues: issues,
      locks: Set(),
      heartbeats: MACHINES.mapBy(_ => { updated: -1, issues: Set(), takingOver: Set(), takingFrom: Set(), givingBack: Set() }),
      stale: Set(),
      manual: ISSUES.mapBy(_ => ""),
      returned: ISSUES.mapBy(_ => ""),
      joined: ISSUES.mapBy(_ => { at: -1, by: "", inGap: false }),
      wroteOnLost: false,
      mergedLost: false,
      mergedDirty: false,
      unsettledOrder: Set(),
      happened: Set(),
      machines: MACHINES.mapBy(_ => freshMachine),
    }
  }

  pure def claimWinner(issue: Issue): str =
    issue.assignees.fold("", (best, a) =>
      if (best == "" or issue.assigned.get(a) < issue.assigned.get(best)) a else best
    )

  pure def inSet(issue: Issue): bool = issue.open and not(issue.ask)

  pure def expired(lock: Lock, now: int): bool = now - lock.updated >= LOCK_TTL

  pure def depsLockOf(locks: Set[Lock], now: int): { holder: Lock, expiredIds: Set[int] } =
    val live = locks.filter(l => not(expired(l, now)))
    {
      holder: live.fold({ id: -1, login: "", updated: -1, byHand: false }, (best, l) =>
        if (best.id == -1 or l.id < best.id) l else best
      ),
      expiredIds: locks.filter(l => expired(l, now)).map(l => l.id),
    }

  pure def deadTakeoverIssuesOf(heartbeats: str -> Heartbeat, now: int, login: str): int -> Set[str] =
    ISSUES.mapBy(i =>
      MACHINES.filter(x =>
        x != login
        and heartbeats.get(x).updated >= 0
        and now - heartbeats.get(x).updated >= HEARTBEAT_STALE
        and heartbeats.get(x).issues.contains(i)
        and not(heartbeats.get(x).givingBack.contains(i))
      )
    )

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
        | _ => "going"
      }
    else if (t.deps or not(issue.open)) "finished"
    else if (t.shown) "exited"
    else "released"

  pure def holdsIssue(outcome: str): bool = not(Set("finished", "released", "superseded").contains(outcome))

  pure def isRun(t: Terminal): bool = not(t.deps)

  pure def going(t: Terminal): bool =
    t.live and Set(Starting, Working, Checked, Dirty, Resolving, Merged).contains(t.status)

  pure def judgedOp(t: Terminal, outcome: str, locked: bool): List[Op] =
    if (outcome == "going") List()
    else if (t.deps) List(if (locked) RemovedDeps(t.id) else Removed(t.id))
    else if (outcome == "finished" or outcome == "superseded") List(Removed(t.id))
    else if (outcome == "released") List(GiveBackAnnounce(t.issue), GiveBackCheck({ terminal: t.id, issue: t.issue, stopped: false }))
    else List(GiveBackAnnounce(t.issue), GiveBackCheck({ terminal: t.id, issue: t.issue, stopped: true }))

  pure def startOps(issue: int, gone: Set[str], path: str): List[Op] =
    if (gone.size() > 0)
      List(TakeoverAnnounce({ issue: issue, gone: gone }), TakeoverCheck({ issue: issue, gone: gone }))
    else List(ClaimRead({ issue: issue, gone: gone, path: path }))

  pure val FINALE: List[Op] = List(HeartbeatEdit)

  pure def tickOf(world: World, read: Comments, login: str, passed: Set[int]): { world: World, tick: Tick } =
    val m = world.machines.get(login)
    val now = read.now
    val lock = depsLockOf(read.locks, now)
    val locked = lock.holder.id != -1
    val dead = deadTakeoverIssuesOf(read.heartbeats, now, login)
    val own = read.heartbeats.get(login).issues
    val contested = contestedIssuesOf(read.heartbeats, login)
    val judged = m.terminals.map(t => {
      terminal: t,
      outcome: outcomeOf(t, if (t.deps) freshIssue else world.issues.get(t.issue), login, contested),
    })
    val held = judged.filter(j => isRun(j.terminal) and holdsIssue(j.outcome)).map(j => j.terminal.issue)
    val released = judged.filter(j => isRun(j.terminal) and j.outcome == "released").map(j => j.terminal.issue)
    val inSetIssues = ISSUES.filter(i => inSet(world.issues.get(i)))
    val otherHeld = inSetIssues.filter(i =>
      world.issues.get(i).assignees.exists(a =>
        a != login and (world.issues.get(i).doing or not(dead.get(i).contains(a)))
      )
    )
    val mine = inSetIssues.filter(i => world.issues.get(i).assignees.contains(login))
    val fromSelf = ISSUES.filter(i => contested.get(i).contains(login))
    val announced = inSetIssues.filter(i =>
      not(otherHeld.contains(i)) and not(mine.contains(i))
      and (fromSelf.contains(i) or (world.issues.get(i).assignees == Set() and contested.get(i) != Set()))
    )
    val deadTargets = inSetIssues.filter(i =>
      not(otherHeld.contains(i)) and not(announced.contains(i)) and not(mine.contains(i))
      and world.issues.get(i).assignees.exists(a => dead.get(i).contains(a))
    )
    val ownCandidates = mine.filter(i =>
      not(held.contains(i)) and not(otherHeld.contains(i)) and not(released.contains(i))
    )
    val ownListed = ownCandidates.filter(i =>
      world.issues.get(i).driving and not(world.issues.get(i).doing) and own.contains(i)
    )
    val ownOrphans = ownListed.exclude(fromSelf)
    val yielding = ownListed.intersect(fromSelf)
    val selfManual = ownCandidates.exclude(ownOrphans)
    val returning = ISSUES.filter(i =>
      val issue = world.issues.get(i)
      issue.open and issue.ask and issue.driving and not(issue.doing) and issue.assignees.contains(login)
        and own.contains(i) and not(held.contains(i)) and not(released.contains(i))
    )
    val goingRuns = judged.filter(j => isRun(j.terminal) and j.outcome == "going").size()
    val free = if (DEFAULT_RUNS - goingRuns > 0) DEFAULT_RUNS - goingRuns else 0
    val staleSet = world.stale.filter(i => inSetIssues.contains(i) and not(held.contains(i)))
    val depsGoing = judged.exists(j => j.terminal.deps and j.outcome == "going")
    val phase =
      if (locked or depsGoing) "going"
      else if (staleSet.size() == 0) "pick"
      else if (m.lastStale == StaleSet(staleSet)) "pick"
      else "start"
    val takenByHand = ISSUES.filter(i => world.issues.get(i).open and world.issues.get(i).doing and world.issues.get(i).driving)
    val unmarks = takenByHand.fold(List(), (acc, i) => acc.append(DropDriving(i)))
    val candidates = inSetIssues.filter(i =>
      not(held.contains(i)) and not(otherHeld.contains(i)) and not(selfManual.contains(i))
      and not(announced.contains(i)) and not(released.contains(i)) and not(world.stale.contains(i))
      and not(world.issues.get(i).doing)
      and world.issues.get(i).blockedBy.forall(j => not(world.issues.get(j).open))
    )
    val left = candidates.intersect(passed).exclude(ownOrphans)
    val inOrder = BY_NUMBER.select(i => ownOrphans.contains(i)).concat(BY_NUMBER.select(i => not(ownOrphans.contains(i))))
    val taken = held.union(otherHeld).union(selfManual).union(announced)
    val startable = inOrder.foldl(Set(), (acc, i) =>
      val others = taken.union(acc).union(if (ownOrphans.contains(i)) Set() else ownOrphans)
      if (candidates.contains(i) and others.forall(j => not(conflictingTouches(world.issues.get(i).recorded, world.issues.get(j).recorded))))
        acc.union(Set(i))
      else acc
    )
    val picked = inOrder.foldl(List(), (acc, i) =>
      if (startable.contains(i) and not(left.contains(i)) and acc.length() < free) acc.append(i) else acc
    )
    val starts =
      if (free > 0 and phase == "start") List(DepsStart)
      else if (free > 0 and phase == "pick")
        picked.foldl(List(), (acc, i) =>
          acc.concat(startOps(
            i,
            world.issues.get(i).assignees.intersect(dead.get(i)),
            if (deadTargets.contains(i)) "takeover" else if (ownOrphans.contains(i)) "orphan" else "free",
          ))
        )
      else List()
    val judgedOps = judged.fold(List(), (acc, j) => acc.concat(judgedOp(j.terminal, j.outcome, locked)))
    val tags =
      (if (lock.holder.byHand) Set("depsByHand") else Set())
        .union(if (judged.exists(j => isRun(j.terminal) and j.outcome == "superseded")) Set("runSuperseded") else Set())
        .union(if (judged.exists(j => isRun(j.terminal) and j.terminal.live and takenByHand.contains(j.terminal.issue))) Set("runEndedByTake") else Set())
        .union(if (free > 0 and phase == "pick" and left.size() > 0) Set("leftToOther") else Set())
        .union(if (yielding.size() > 0) Set("yielded") else Set())
        .union(if (returning.size() > 0) Set("returnKept") else Set())
    val tick: Tick = {
      now: now,
      ops: unmarks.concat(judgedOps).concat(starts),
      finaled: false,
      going: judged.filter(j => isRun(j.terminal) and j.outcome == "going").map(j => j.terminal.issue),
      started: Set(),
      ownOrphans: ownOrphans,
      yielding: yielding,
      returning: returning,
      staleSet: staleSet,
      afterWake: read.afterWake,
    }
    val noticed = withMachine(world, login, x => {
      ...x,
      terminals: x.terminals.map(t =>
        if (isRun(t) and world.issues.get(t.issue).assignees != Set() and not(world.issues.get(t.issue).assignees.contains(login)))
          { ...t, lost: true }
        else t
      ),
    })
    { world: { ...noticed, happened: world.happened.union(tags) }, tick: tick }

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

  pure def depsRunOf(id: int, tab: int, byHand: bool): DepsRun =
    { id: id, tab: tab, byHand: byHand, stage: Take, comment: -1, sawLapsed: false, slept: false }

  pure def opened(world: World, login: str, issue: int, deps: bool): World =
    val t = {
      id: world.serial,
      issue: issue,
      deps: deps,
      status: if (deps) Working else Starting,
      live: true,
      shown: true,
      lost: false,
      read: freshIssue,
      touches: Set(),
      tries: 0,
      handBack: NotHandedBack,
    }
    {
      ...withMachine(world, login, m => {
        ...m,
        terminals: m.terminals.union(Set(t)),
        depsRuns: if (deps) m.depsRuns.union(Set(depsRunOf(world.serial, world.serial, false))) else m.depsRuns,
      }),
      serial: world.serial + 1,
    }

  pure def claimWon(world: World, login: str, tick: Tick, c: { issue: int, path: str }): { world: World, tick: Tick } =
    {
      world: tagged(opened(world, login, c.issue, false), c.path),
      tick: { ...tick, started: tick.started.union(Set(c.issue)) },
    }

  pure def exec(world: World, login: str, tick: Tick, op: Op): { world: World, tick: Tick } =
    match op {
      | Removed(id) => { world: removed(world, login, id), tick: tick }
      | RemovedDeps(id) => {
          world: withMachine(removed(world, login, id), login, m => { ...m, lastStale: Unset }),
          tick: tick,
        }
      | GiveBackAnnounce(i) => {
          world: { ...world, heartbeats: world.heartbeats.setBy(login, h => { ...h, updated: world.now, takingOver: Set(), takingFrom: Set(), givingBack: Set(i) }) },
          tick: tick,
        }
      | GiveBackCheck(c) =>
          val r = { terminal: c.terminal, issue: c.issue }
          if (contestedIssuesOf(world.heartbeats, login).get(c.issue).contains(login))
            {
              world: tagged(removed(world, login, c.terminal), "giveBackDropped"),
              tick: { ...tick, yielding: tick.yielding.union(Set(c.issue)) },
            }
          else { world: world, tick: { ...tick, ops: List(if (c.stopped) ReturnClaim(r) else ReleaseClaim(r)).concat(tick.ops) } }
      | ReleaseClaim(r) =>
          val issue = world.issues.get(r.issue)
          {
            world: removed(world, login, r.terminal),
            tick: if (issue.open and not(issue.doing) and claimWinner(issue) == login) { ...tick, ops: List(ReleaseEdit(r.issue)).concat(tick.ops) } else tick,
          }
      | ReleaseEdit(i) => {
          world: tagged(withIssue(lostCheck(world, login, i), i, x => { ...unassigned(x, login), driving: false }), "released"),
          tick: tick,
        }
      | ReturnClaim(r) =>
          val issue = world.issues.get(r.issue)
          val assigned = issue.assignees.contains(login)
          if (issue.doing) { world: removed(world, login, r.terminal), tick: tick }
          else if (not(issue.open) or not(assigned) or claimWinner(issue) != login)
            if (assigned) { world: world, tick: { ...tick, ops: List(ReturnUnassign(r)).concat(tick.ops) } }
            else { world: removed(world, login, r.terminal), tick: tick }
          else { world: world, tick: { ...tick, ops: List(ReturnComment(r.issue), ReturnAsk(r.issue), ReturnRelease(r)).concat(tick.ops) } }
      | ReturnUnassign(r) => {
          world: removed(withIssue(world, r.issue, x => unassigned(x, login)), login, r.terminal),
          tick: tick,
        }
      | ReturnComment(i) => { world: lostCheck(world, login, i), tick: tick }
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
      | TakeoverAnnounce(c) => {
          world: { ...world, heartbeats: world.heartbeats.setBy(login, h => { ...h, updated: world.now, takingOver: Set(c.issue), takingFrom: c.gone, givingBack: Set() }) },
          tick: tick,
        }
      | TakeoverCheck(c) =>
          if (c.gone.subseteq(deadTakeoverIssuesOf(world.heartbeats, tick.now, login).get(c.issue)))
            {
              world: world,
              tick: {
                ...tick,
                ops: List(ClaimRead({ issue: c.issue, gone: c.gone, path: "takeover" })).concat(tick.ops),
              },
            }
          else { world: tagged(world, "takeoverDropped"), tick: tick }
      | ClaimRead(c) =>
          if (world.issues.get(c.issue).doing)
            { world: tagged(world, if (c.path == "takeover") "takeoverByHand" else "claimSkipped"), tick: tick }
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
          else { world: world, tick: { ...tick, ops: List(ClaimDriving(c)).concat(tick.ops) } }
      | ClaimDriving(c) => claimWon(withIssue(world, c.issue, x => { ...x, driving: true }), login, tick, c)
      | DropDriving(i) => { world: withIssue(world, i, x => { ...x, driving: false }), tick: tick }
      | ClaimUndo(i) => { world: withIssue(world, i, x => unassigned(x, login)), tick: tick }
      | DepsStart => {
          world: opened(withMachine(world, login, m => { ...m, lastStale: StaleSet(tick.staleSet) }), login, 0, true),
          tick: tick,
        }
      | HeartbeatEdit => {
          world: {
            ...world,
            heartbeats: world.heartbeats.set(login, {
              updated: world.now,
              issues: tick.going.union(tick.started).union(tick.ownOrphans).union(tick.yielding).union(tick.returning),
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

  pure def started(issue: Issue, login: str): Status =
    if (issue.open and heldAlone(issue, login)) Working else Done

  pure def ownerChecked(world: World, login: str, t: Terminal, read: Issue): World =
    if (heldAlone(read, login))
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
      mergedLost: world.mergedLost or not(heldAlone(t.read, login)),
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
    w' = withTerminal(w, login, t.id, x => {
      ...x,
      status: started(w.issues.get(t.issue), login),
      touches: w.issues.get(t.issue).touches,
    }),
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
    match dr.stage {
      | Take =>
          if (lock.holder.id != -1) depsEnded(world, login, dr, "depsLockedOut")
          else
            val swept = lockDeleted(world, lock.expiredIds)
            withDepsRun(
              {
                ...swept,
                serial: world.serial + 1,
                locks: swept.locks.union(Set({ id: world.serial, login: login, updated: world.now, byHand: dr.byHand })),
              },
              login,
              { ...dr, stage: Posted, comment: world.serial, sawLapsed: lock.expiredIds.size() > 0 },
            )
      | Posted =>
          if (lock.holder.id == dr.comment)
            val held = withDepsRun(world, login, { ...dr, stage: Holding })
            if (dr.sawLapsed) tagged(held, "lockLapsed") else held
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
          issues: judgedIssues(world.issues),
          unsettledOrder: ISSUES.filter(i =>
            claiming(world, i) or (world.unsettledOrder.contains(i) and running(world, i))
          ),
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
        ...x,
        alive: true,
        settled: false,
        terminals: x.terminals.filter(t => t.live),
        lastStale: Unset,
        lastTick: -1,
      }),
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
      unsettledOrder: w.unsettledOrder.union(Set(i)),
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
      | ReleaseEdit(n) => n == i and runner == login
      | ReturnUnassign(r) => r.issue == i and runner == login
      | ReturnRelease(r) => r.issue == i and runner == login
      | ClaimUndo(n) => n == i and runner == login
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
      ...withIssue(w, i, x => { ...x, touches: touchesOf(roll) }),
      stale: w.stale.union(Set(i)),
      unsettledOrder: if (claiming(w, i) or running(w, i)) w.unsettledOrder.union(Set(i)) else w.unsettledOrder,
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
        ...withMachine(w, login, m => { ...m, depsRuns: m.depsRuns.union(Set(depsRunOf(w.serial, -1, true))) }),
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
    runsEnd,
    runsMerge, runsMerge,
    runsResolve, runsResolve, runsResolve,
    othersMerge,
    othersMergeAgain, othersMergeAgain,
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

  def heldPair(x: Terminal, y: Terminal): bool = w.issues.get(x.issue).held or w.issues.get(y.issue).held

  def unsettledPair(x: Terminal, y: Terminal): bool =
    w.unsettledOrder.contains(x.issue) or w.unsettledOrder.contains(y.issue)

  invariant noConflictingRunsWhenCurrent =
    w.stale != Set() or conflictingPairs.forall(((x, y)) => heldPair(x, y) or unsettledPair(x, y))

  observation narrowRunsTogether = pairs((a, b) => sharesFile(a, b) and not(conflictingTouches(a, b))) != Set()
  observation conflictingRunsStale =
    w.stale != Set() and conflictingPairs.exists(((x, y)) => not(heldPair(x, y)))
  observation conflictingRunsUnsettled =
    w.stale == Set() and conflictingPairs.exists(((x, y)) => not(heldPair(x, y)))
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
    MACHINES.forall(login => w.machines.get(login).terminals.filter(t => isRun(t) and going(t)).size() <= DEFAULT_RUNS)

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

  observation leftToOther = w.happened.contains("leftToOther")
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
  observation depsByHand = w.happened.contains("depsByHand")
  observation runSuperseded = w.happened.contains("runSuperseded")
  observation returnKept = w.happened.contains("returnKept")
  observation returned = w.happened.contains("returned")
  observation giveBackDropped = w.happened.contains("giveBackDropped")
  observation claimReturned = w.happened.contains("claimReturned")
  observation released = w.happened.contains("released")
}
