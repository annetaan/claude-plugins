module coordination {
  pure val MACHINES = Set("a", "b")
  pure val PEOPLE = Set("p")
  pure val LOGINS = MACHINES.union(PEOPLE)
  pure val ISSUES = Set(1, 2)
  pure val BY_NUMBER = List(1, 2)
  pure val DEFAULT_RUNS = 2
  pure val HEARTBEAT_STALE = 3
  pure val LOCK_TTL = 6

  type Issue = {
    open: bool,
    assignees: Set[str],
    assigned: str -> int,
    doing: bool,
    ask: bool,
  }

  type Lock = { id: int, login: str, updated: int, posted: int }

  type Heartbeat = { updated: int, issues: Set[int], takingOver: Set[int], takingFrom: Set[str] }

  type Status = Starting | Assigning | Checking | Labelling | Working | Blocked | Erred | Done | DoneAfterClose

  type Terminal = { id: int, issue: int, deps: bool, status: Status, live: bool, shown: bool, adopted: bool }

  type StaleLabel = Unset | StaleSet(Set[int])

  type Op =
    | DeleteLocks(Set[int])
    | Removed(int)
    | RemovedDeps(int)
    | ReleaseClaim({ terminal: int, issue: int })
    | ReleaseEdit(int)
    | ReturnClaim({ terminal: int, issue: int })
    | ReturnUnassign({ terminal: int, issue: int })
    | ReturnComment(int)
    | ReturnAsk(int)
    | ReturnCheck({ terminal: int, issue: int })
    | ReturnRelease({ terminal: int, issue: int })
    | TakeoverAnnounce({ issue: int, gone: Set[str] })
    | TakeoverCheck({ issue: int, gone: Set[str] })
    | ClaimRemoveDead({ issue: int, gone: Set[str] })
    | ClaimAdd(int)
    | ClaimCheck({ issue: int, path: str })
    | ClaimUndo(int)
    | ClaimLeave(int)
    | ClaimDoing({ issue: int, path: str })
    | LockPost
    | LockCheck
    | LockDeletePosted
    | LockRefresh(int)
    | LockDelete(int)
    | HeartbeatEdit

  type Tick = {
    now: int,
    ops: List[Op],
    finaled: bool,
    posted: int,
    holder: str,
    holderId: int,
    depsGoing: bool,
    depsStarted: bool,
    going: Set[int],
    started: Set[int],
    ownOrphans: Set[int],
    yielding: Set[int],
    returning: Set[int],
    staleSet: Set[int],
    bodyChanged: bool,
    sawLapsed: bool,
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
    lastStale: StaleLabel,
    lastTick: int,
  }

  type World = {
    now: int,
    serial: int,
    issues: int -> Issue,
    locks: Set[Lock],
    heartbeats: str -> Heartbeat,
    stale: Set[int],
    manual: int -> str,
    returned: int -> str,
    handRaced: Set[int],
    wroteOnLost: bool,
    wroteAfterTakeover: bool,
    takenFrom: int -> Set[str],
    happened: Set[str],
    machines: str -> Machine,
  }

  var w: World

  pure val freshIssue: Issue = {
    open: true,
    assignees: Set(),
    assigned: LOGINS.mapBy(_ => -1),
    doing: false,
    ask: false,
  }

  pure val freshMachine: Machine = {
    awake: true,
    alive: true,
    settled: false,
    phase: Idle,
    terminals: Set(),
    lastStale: Unset,
    lastTick: -1,
  }

  action init = w' = {
    now: 0,
    serial: 0,
    issues: ISSUES.mapBy(_ => freshIssue),
    locks: Set(),
    heartbeats: MACHINES.mapBy(_ => { updated: -1, issues: Set(), takingOver: Set(), takingFrom: Set() }),
    stale: Set(),
    manual: ISSUES.mapBy(_ => ""),
    returned: ISSUES.mapBy(_ => ""),
    handRaced: Set(),
    wroteOnLost: false,
    wroteAfterTakeover: false,
    takenFrom: ISSUES.mapBy(_ => Set()),
    happened: Set(),
    machines: MACHINES.mapBy(_ => freshMachine),
  }

  pure def claimWinner(issue: Issue): str =
    issue.assignees.fold("", (best, a) =>
      if (best == "" or issue.assigned.get(a) < issue.assigned.get(best)) a else best
    )

  pure def inSet(issue: Issue): bool = issue.open and not(issue.ask)

  pure def expired(lock: Lock, now: int): bool = now - lock.updated >= LOCK_TTL

  pure def lockStateOf(locks: Set[Lock], now: int, login: str): { holder: str, holderId: int, expiredIds: Set[int], ownExtraIds: Set[int] } =
    val live = locks.filter(l => not(expired(l, now)))
    val first = live.fold({ id: -1, login: "", updated: -1, posted: -1 }, (best, l) =>
      if (best.id == -1 or l.id < best.id) l else best
    )
    {
      holder: first.login,
      holderId: first.id,
      expiredIds: locks.filter(l => expired(l, now)).map(l => l.id),
      ownExtraIds: live.filter(l => l.id != first.id and l.login == login).map(l => l.id),
    }

  pure def deadTakeoverIssuesOf(heartbeats: str -> Heartbeat, now: int, login: str): int -> Set[str] =
    ISSUES.mapBy(i =>
      MACHINES.filter(x =>
        x != login
        and heartbeats.get(x).updated >= 0
        and now - heartbeats.get(x).updated >= HEARTBEAT_STALE
        and heartbeats.get(x).issues.contains(i)
      )
    )

  pure def contestedIssuesOf(heartbeats: str -> Heartbeat, login: str): int -> Set[str] =
    ISSUES.mapBy(i =>
      MACHINES.filter(x => x != login and heartbeats.get(x).takingOver.contains(i))
        .map(x => heartbeats.get(x).takingFrom)
        .flatten()
    )

  pure def outcomeOf(t: Terminal, issue: Issue, login: str, holder: str, contested: int -> Set[str]): str =
    if (not(t.deps) and (not(issue.assignees.contains(login)) or (t.live and contested.get(t.issue).contains(login))))
      if (not(issue.open) and t.live and t.status == DoneAfterClose) "finished" else "superseded"
    else if (
      t.deps and t.live and (
        if (holder == "") not(Set(Done, Blocked, Erred).contains(t.status))
        else holder != login and t.status != Done
      )
    ) "superseded"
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
    t.live and Set(Starting, Assigning, Checking, Labelling, Working).contains(t.status)

  pure def judgedOp(t: Terminal, outcome: str): List[Op] =
    if (outcome == "going") List()
    else if (outcome == "finished") List(Removed(t.id))
    else if (outcome == "superseded") List(if (t.deps) RemovedDeps(t.id) else Removed(t.id))
    else if (outcome == "released") List(ReleaseClaim({ terminal: t.id, issue: t.issue }))
    else if (t.deps) List(Removed(t.id))
    else List(ReturnClaim({ terminal: t.id, issue: t.issue }))

  pure def startOps(issue: int, gone: Set[str], path: str): List[Op] =
    if (gone.size() > 0)
      List(TakeoverAnnounce({ issue: issue, gone: gone }), TakeoverCheck({ issue: issue, gone: gone }))
    else List(ClaimAdd(issue), ClaimCheck({ issue: issue, path: path }))

  pure def finale(tick: Tick, login: str): List[Op] =
    if (tick.holder != "" and tick.holder != login) List(HeartbeatEdit)
    else if (tick.holder == login)
      if (tick.depsGoing) List(LockRefresh(tick.holderId), HeartbeatEdit)
      else if (not(tick.depsStarted)) List(LockDelete(tick.holderId), HeartbeatEdit)
      else List(HeartbeatEdit)
    else if (tick.bodyChanged) List(LockPost, LockDeletePosted, HeartbeatEdit)
    else List(HeartbeatEdit)

  pure def tickOf(world: World, read: Comments, login: str, passed: Set[int]): { world: World, tick: Tick } =
    val m = world.machines.get(login)
    val now = read.now
    val lock = lockStateOf(read.locks, now, login)
    val dead = deadTakeoverIssuesOf(read.heartbeats, now, login)
    val own = read.heartbeats.get(login).issues
    val contested = contestedIssuesOf(read.heartbeats, login)
    val judged = m.terminals.map(t => {
      terminal: t,
      outcome: outcomeOf(t, if (t.deps) freshIssue else world.issues.get(t.issue), login, lock.holder, contested),
    })
    val held = judged.filter(j => isRun(j.terminal) and holdsIssue(j.outcome)).map(j => j.terminal.issue)
    val released = judged.filter(j => isRun(j.terminal) and j.outcome == "released").map(j => j.terminal.issue)
    val inSetIssues = ISSUES.filter(i => inSet(world.issues.get(i)))
    val otherHeld = inSetIssues.filter(i =>
      world.issues.get(i).assignees.exists(a => a != login and not(dead.get(i).contains(a)))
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
    val ownListed = ownCandidates.filter(i => world.issues.get(i).doing and own.contains(i))
    val ownOrphans = ownListed.exclude(fromSelf)
    val yielding = ownListed.intersect(fromSelf)
    val selfManual = ownCandidates.exclude(ownOrphans)
    val returning = ISSUES.filter(i =>
      val issue = world.issues.get(i)
      issue.open and issue.ask and issue.doing and issue.assignees.contains(login)
        and own.contains(i) and not(held.contains(i)) and not(released.contains(i))
    )
    val goingRuns = judged.filter(j => isRun(j.terminal) and j.outcome == "going").size()
    val free = if (DEFAULT_RUNS - goingRuns > 0) DEFAULT_RUNS - goingRuns else 0
    val staleSet = world.stale.filter(i => inSetIssues.contains(i) and not(held.contains(i)))
    val depsGoing = judged.exists(j => j.terminal.deps and j.outcome == "going")
    val phase =
      if (depsGoing) "going"
      else if (staleSet.size() == 0) "pick"
      else if (lock.holder != "" and lock.holder != login) "going"
      else if (m.lastStale == StaleSet(staleSet)) "pick"
      else "start"
    val takeover = deadTargets.union(ownOrphans)
    val candidates = inSetIssues.filter(i =>
      not(held.contains(i)) and not(otherHeld.contains(i)) and not(selfManual.contains(i))
      and not(announced.contains(i)) and not(released.contains(i)) and not(world.stale.contains(i))
      and (not(world.issues.get(i).doing) or takeover.contains(i))
    )
    val left = candidates.intersect(passed).exclude(ownOrphans)
    val ordered = BY_NUMBER.select(i => ownOrphans.contains(i)).concat(BY_NUMBER.select(i => not(ownOrphans.contains(i))))
    val picked = ordered.foldl(List(), (acc, i) =>
      if (candidates.contains(i) and not(left.contains(i)) and acc.length() < free) acc.append(i) else acc
    )
    val starts =
      if (free > 0 and phase == "start") List(LockPost, LockCheck)
      else if (free > 0 and phase == "pick")
        picked.foldl(List(), (acc, i) =>
          acc.concat(startOps(
            i,
            world.issues.get(i).assignees.intersect(dead.get(i)),
            if (deadTargets.contains(i)) "takeover" else if (ownOrphans.contains(i)) "orphan" else "free",
          ))
        )
      else List()
    val sweep = lock.expiredIds.union(lock.ownExtraIds)
    val judgedOps = judged.fold(List(), (acc, j) => acc.concat(judgedOp(j.terminal, j.outcome)))
    val tags =
      (if (judged.exists(j => j.terminal.deps and j.outcome == "superseded")) Set("depsSuperseded") else Set())
        .union(if (judged.exists(j => isRun(j.terminal) and j.outcome == "superseded")) Set("runSuperseded") else Set())
        .union(if (free > 0 and phase == "pick" and left.size() > 0) Set("leftToOther") else Set())
        .union(if (yielding.size() > 0) Set("yielded") else Set())
        .union(if (returning.size() > 0) Set("returnKept") else Set())
    val tick: Tick = {
      now: now,
      ops: (if (sweep.size() > 0) List(DeleteLocks(sweep)) else List()).concat(judgedOps).concat(starts),
      finaled: false,
      posted: -1,
      holder: lock.holder,
      holderId: lock.holderId,
      depsGoing: depsGoing,
      depsStarted: false,
      going: judged.filter(j => isRun(j.terminal) and j.outcome == "going").map(j => j.terminal.issue),
      started: Set(),
      ownOrphans: ownOrphans,
      yielding: yielding,
      returning: returning,
      staleSet: staleSet,
      bodyChanged: judgedOps.length() > 0 or starts.length() > 0,
      sawLapsed: read.locks.exists(l => l.login != login and expired(l, now)),
      afterWake: read.afterWake,
    }
    { world: { ...world, happened: world.happened.union(tags) }, tick: tick }

  pure def withMachine(world: World, login: str, f: Machine => Machine): World =
    { ...world, machines: world.machines.setBy(login, f) }

  pure def withIssue(world: World, i: int, f: Issue => Issue): World =
    { ...world, issues: world.issues.setBy(i, f) }

  pure def removed(world: World, login: str, id: int): World =
    withMachine(world, login, m => { ...m, terminals: m.terminals.filter(t => t.id != id) })

  pure def lostCheck(world: World, login: str, i: int): World =
    val winner = claimWinner(world.issues.get(i))
    val lost = winner != "" and winner != login
    val takenOver = world.takenFrom.get(i).contains(login)
    {
      ...world,
      wroteOnLost: world.wroteOnLost or (lost and not(takenOver)),
      wroteAfterTakeover: world.wroteAfterTakeover or (lost and takenOver),
    }

  pure def claimsOn(op: Op, i: int): bool =
    match op {
      | TakeoverAnnounce(c) => c.issue == i
      | TakeoverCheck(c) => c.issue == i
      | ClaimRemoveDead(c) => c.issue == i
      | ClaimAdd(j) => j == i
      | ClaimCheck(c) => c.issue == i
      | ClaimDoing(c) => c.issue == i
      | ClaimLeave(j) => j == i
      | _ => false
    }

  pure def claimPending(world: World, i: int): bool =
    MACHINES.exists(login =>
      match world.machines.get(login).phase {
        | Ticking(t) => t.ops.foldl(false, (found, op) => found or claimsOn(op, i))
        | _ => false
      }
    )

  pure def stillHolds(world: World, login: str, i: int): bool =
    (MACHINES.contains(login) and world.heartbeats.get(login).issues.contains(i))
      or MACHINES.exists(m => world.machines.get(m).terminals.exists(t => t.live and not(t.deps) and t.issue == i))

  pure def tagged(world: World, tag: str): World = { ...world, happened: world.happened.union(Set(tag)) }

  pure def unassigned(issue: Issue, login: str): Issue = { ...issue, assignees: issue.assignees.exclude(Set(login)) }

  pure def assignedTo(issue: Issue, login: str, serial: int): Issue =
    if (issue.assignees.contains(login)) issue
    else { ...issue, assignees: issue.assignees.union(Set(login)), assigned: issue.assigned.set(login, serial) }

  pure def posted(world: World, login: str): World =
    {
      ...world,
      serial: world.serial + 1,
      locks: world.locks.union(Set({ id: world.serial, login: login, updated: world.now, posted: world.now })),
    }

  pure def opened(world: World, login: str, issue: int, deps: bool, adopted: bool): World =
    val t = { id: world.serial, issue: issue, deps: deps, status: if (deps) Working else Starting, live: true, shown: true, adopted: adopted }
    { ...withMachine(world, login, m => { ...m, terminals: m.terminals.union(Set(t)) }), serial: world.serial + 1 }

  pure def claimWon(world: World, login: str, tick: Tick, c: { issue: int, path: str }): { world: World, tick: Tick } =
    {
      world: tagged(opened(world, login, c.issue, false, false), c.path),
      tick: { ...tick, started: tick.started.union(Set(c.issue)) },
    }

  pure def exec(world: World, login: str, tick: Tick, op: Op): { world: World, tick: Tick } =
    match op {
      | DeleteLocks(ids) => { world: { ...world, locks: world.locks.filter(l => not(ids.contains(l.id))) }, tick: tick }
      | Removed(id) => { world: removed(world, login, id), tick: tick }
      | RemovedDeps(id) => {
          world: withMachine(removed(world, login, id), login, m => { ...m, lastStale: Unset }),
          tick: tick,
        }
      | ReleaseClaim(r) =>
          val issue = world.issues.get(r.issue)
          {
            world: removed(world, login, r.terminal),
            tick: if (issue.open and claimWinner(issue) == login) { ...tick, ops: List(ReleaseEdit(r.issue)).concat(tick.ops) } else tick,
          }
      | ReleaseEdit(i) => {
          world: tagged(withIssue(lostCheck(world, login, i), i, x => { ...unassigned(x, login), doing: false }), "released"),
          tick: tick,
        }
      | ReturnClaim(r) =>
          val issue = world.issues.get(r.issue)
          val assigned = issue.assignees.contains(login)
          if (not(issue.open) or not(assigned) or claimWinner(issue) != login)
            if (assigned) { world: world, tick: { ...tick, ops: List(ReturnUnassign(r)).concat(tick.ops) } }
            else { world: removed(world, login, r.terminal), tick: tick }
          else { world: world, tick: { ...tick, ops: List(ReturnComment(r.issue), ReturnAsk(r.issue), ReturnCheck(r)).concat(tick.ops) } }
      | ReturnUnassign(r) => {
          world: removed(withIssue(world, r.issue, x => unassigned(x, login)), login, r.terminal),
          tick: tick,
        }
      | ReturnComment(i) => { world: lostCheck(world, login, i), tick: tick }
      | ReturnAsk(i) => { world: withIssue(lostCheck(world, login, i), i, x => { ...x, ask: true }), tick: tick }
      | ReturnCheck(r) =>
          val issue = world.issues.get(r.issue)
          if (issue.open and claimWinner(issue) == login)
            { world: world, tick: { ...tick, ops: List(ReturnRelease(r)).concat(tick.ops) } }
          else if (issue.assignees.contains(login))
            { world: world, tick: { ...tick, ops: List(ReturnUnassign(r)).concat(tick.ops) } }
          else { world: removed(world, login, r.terminal), tick: tick }
      | ReturnRelease(r) =>
          val checked = lostCheck(world, login, r.issue)
          val edited = withIssue(checked, r.issue, x => { ...unassigned(x, login), doing: false })
          {
            world: tagged(removed({
              ...edited,
              returned: if (world.issues.get(r.issue).ask) edited.returned.set(r.issue, login) else edited.returned,
            }, login, r.terminal), "returned"),
            tick: tick,
          }
      | TakeoverAnnounce(c) => {
          world: { ...world, heartbeats: world.heartbeats.setBy(login, h => { ...h, updated: world.now, takingOver: Set(c.issue), takingFrom: c.gone }) },
          tick: tick,
        }
      | TakeoverCheck(c) =>
          if (c.gone.subseteq(deadTakeoverIssuesOf(world.heartbeats, tick.now, login).get(c.issue)))
            {
              world: world,
              tick: {
                ...tick,
                ops: List(ClaimRemoveDead(c), ClaimAdd(c.issue), ClaimCheck({ issue: c.issue, path: "takeover" })).concat(tick.ops),
              },
            }
          else { world: tagged(world, "takeoverDropped"), tick: tick }
      | ClaimRemoveDead(c) => {
          world: {
            ...withIssue(world, c.issue, x => { ...x, assignees: x.assignees.exclude(c.gone) }),
            takenFrom: world.takenFrom.setBy(c.issue, s => s.union(c.gone)),
          },
          tick: tick,
        }
      | ClaimAdd(i) => {
          world: {
            ...withIssue(world, i, x => assignedTo(x, login, world.serial)),
            serial: world.serial + 1,
            takenFrom: world.takenFrom.setBy(i, s => s.exclude(Set(login))),
          },
          tick: tick,
        }
      | ClaimCheck(c) =>
          val issue = world.issues.get(c.issue)
          if (claimWinner(issue) != login)
            { world: world, tick: { ...tick, ops: List(ClaimUndo(c.issue)).concat(tick.ops) } }
          else if (issue.ask)
            { world: world, tick: { ...tick, ops: List(ClaimLeave(c.issue)).concat(tick.ops) } }
          else if (issue.doing) claimWon(world, login, tick, c)
          else { world: world, tick: { ...tick, ops: List(ClaimDoing(c)).concat(tick.ops) } }
      | ClaimDoing(c) => claimWon(withIssue(world, c.issue, x => { ...x, doing: true }), login, tick, c)
      | ClaimLeave(i) => {
          world: tagged(withIssue(lostCheck(world, login, i), i, x => { ...unassigned(x, login), doing: false }), "claimReturned"),
          tick: tick,
        }
      | ClaimUndo(i) => { world: tagged(withIssue(world, i, x => unassigned(x, login)), "claimLost"), tick: tick }
      | LockPost => { world: posted(world, login), tick: { ...tick, posted: world.serial } }
      | LockCheck =>
          val lock = lockStateOf(world.locks, tick.now, login)
          if (lock.holder != login)
            { world: world, tick: { ...tick, holder: lock.holder, holderId: lock.holderId, ops: List(LockDeletePosted).concat(tick.ops) } }
          else
            val started = opened(withMachine(world, login, m => { ...m, lastStale: StaleSet(tick.staleSet) }), login, 0, true, lock.holderId != tick.posted)
            {
              world: if (tick.sawLapsed) tagged(started, "lockLapsed") else started,
              tick: {
                ...tick,
                holder: login,
                holderId: lock.holderId,
                depsStarted: true,
                ops: (if (lock.ownExtraIds.size() > 0) List(DeleteLocks(lock.ownExtraIds)) else List()).concat(tick.ops),
              },
            }
      | LockDeletePosted => { world: { ...world, locks: world.locks.filter(l => l.id != tick.posted) }, tick: tick }
      | LockDelete(id) => { world: { ...world, locks: world.locks.filter(l => l.id != id) }, tick: tick }
      | LockRefresh(id) =>
          val past = world.locks.exists(l => l.id == id and world.now - l.posted >= LOCK_TTL)
          val refreshed = { ...world, locks: world.locks.map(l => if (l.id == id) { ...l, updated: world.now } else l) }
          { world: if (past) tagged(refreshed, "lockRefreshed") else refreshed, tick: tick }
      | HeartbeatEdit => {
          world: {
            ...world,
            heartbeats: world.heartbeats.set(login, {
              updated: world.now,
              issues: tick.going.union(tick.started).union(tick.ownOrphans).union(tick.yielding).union(tick.returning),
              takingOver: Set(),
              takingFrom: Set(),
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
        { ...w, heartbeats: w.heartbeats.setBy(login, h => { ...h, updated: w.now, takingOver: Set(), takingFrom: Set() }) },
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
          val ops = if (started.tick.ops.length() == 0) finale(started.tick, login) else started.tick.ops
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
              { ...done.tick, ops: finale(done.tick, login), finaled: true }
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

  pure def started(issue: Issue, login: str): Status =
    if (not(issue.open) or issue.assignees.exclude(Set(login)).size() > 0) Done
    else if (issue.assignees == Set()) if (issue.ask) Done else Assigning
    else if (issue.doing) Working
    else Labelling

  pure def rechecked(issue: Issue, login: str): Status =
    if (issue.assignees.exclude(Set(login)).size() > 0 or issue.ask) Done
    else if (issue.doing) Working
    else Labelling

  pure def stepped(world: World, login: str, t: Terminal, status: Status): World =
    withTerminal(world, login, t.id, x => { ...x, status: status })

  pure def taken(world: World, login: str, t: Terminal): World =
    val issue = world.issues.get(t.issue)
    match t.status {
      | Starting => stepped(world, login, t, started(issue, login))
      | Assigning =>
          stepped({ ...withIssue(world, t.issue, x => assignedTo(x, login, world.serial)), serial: world.serial + 1 }, login, t, Checking)
      | Checking =>
          val alone = issue.assignees.exclude(Set(login)).size() == 0
          stepped(if (issue.ask and alone) withIssue(world, t.issue, x => unassigned(x, login)) else world, login, t, rechecked(issue, login))
      | _ => stepped(withIssue(world, t.issue, x => { ...x, doing: true }), login, t, Working)
    }

  action takes(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    Set(Starting, Assigning, Checking, Labelling).contains(t.status),
    w' = taken(w, login, t),
  }

  pure def stopped(world: World, login: str, t: Terminal, status: Status): World =
    val changed = withTerminal(world, login, t.id, x => { ...x, status: status })
    if (status == DoneAfterClose) withIssue(changed, t.issue, x => { ...x, open: false })
    else if (t.deps and status == Done) { ...changed, stale: Set() }
    else changed

  action stops(login: str, t: Terminal, status: Status): bool = all {
    w.machines.get(login).awake,
    t.live,
    t.status == Working,
    not(t.deps and status == DoneAfterClose),
    w' = stopped(w, login, t, status),
  }

  action exits(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.live,
    w' = withTerminal(w, login, t.id, x => { ...x, live: false }),
  }

  action closesTab(login: str, t: Terminal): bool = all {
    w.machines.get(login).awake,
    t.shown,
    w' = withTerminal(w, login, t.id, x => { ...x, live: false, shown: false }),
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
    w' = withMachine(w, login, x => { ...x, awake: false }),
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
      not(m.awake and m.alive) or (m.phase == Idle and m.lastTick == w.now)
    ),
    w' = { ...w, now: w.now + 1 },
  }

  action removesAsk(i: int): bool = all {
    w.issues.get(i).ask,
    w' = { ...withIssue(w, i, x => { ...x, ask: false }), returned: w.returned.set(i, "") },
  }

  action takesByHand(i: int, login: str): bool = all {
    val issue = w.issues.get(i)
    all {
      issue.open,
      issue.assignees.size() == 0,
      not(issue.doing),
      not(issue.ask),
      ISSUES.forall(j => w.manual.get(j) == ""),
      w' = {
        ...withIssue(w, i, x => { ...assignedTo(x, login, w.serial), doing: true }),
        serial: w.serial + 1,
        manual: w.manual.set(i, login),
        handRaced: if (claimPending(w, i) or stillHolds(w, login, i)) w.handRaced.union(Set(i)) else w.handRaced,
      },
    },
  }

  action edits(i: int): bool = all {
    w.issues.get(i).open,
    w.stale == Set(),
    w' = { ...w, stale: w.stale.union(Set(i)) },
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
      w.machines.get(login).terminals.exists(t => t.deps and t.live and t.status == Working),
      crash(login),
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
    any { removesAsk(i), takesByHand(i, person) }
  }

  pure val EDIT_ODDS = 10

  action peopleEdit = {
    nondet i = ISSUES.oneOf()
    nondet roll = 1.to(EDIT_ODDS).oneOf()
    all { roll == 1, edits(i) }
  }

  action step = any {
    drives, drives, drives, drives, drives, drives,
    drives, drives, drives, drives, drives, drives,
    drives, drives, drives, drives, drives, drives,
    drives, drives, drives, drives, drives, drives,
    advance, advance, advance, advance, advance, advance, advance, advance,
    runsStart, runsStart, runsStart, runsStart, runsStart, runsStart,
    runsEnd,
    machinesFall,
    machinesCrashBusy,
    machinesRecover,
    machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent,
    machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent, machinesRecoverSilent,
    peopleAct,
    peopleEdit,
    drivesEarly,
  }

  pure def settledAwake(m: Machine): bool = m.awake and m.settled

  def settledMachines: Set[str] = MACHINES.filter(login => settledAwake(w.machines.get(login)))

  pure def working(m: Machine): Set[Terminal] = m.terminals.filter(t => t.live and t.status == Working)

  def workingRuns: Set[Terminal] =
    settledMachines.fold(Set(), (acc, login) => acc.union(working(w.machines.get(login)).filter(t => isRun(t))))

  def runsPerIssue(i: int): int =
    settledMachines.filter(login => working(w.machines.get(login)).exists(t => isRun(t) and t.issue == i)).size()

  invariant oneRunPerIssue =
    settledMachines.size() <= 1 or ISSUES.forall(i => runsPerIssue(i) <= 1)

  def depsRuns: Set[Terminal] =
    settledMachines.fold(Set(), (acc, login) => acc.union(working(w.machines.get(login)).filter(t => t.deps)))

  invariant oneDepsRun =
    settledMachines.size() <= 1 or depsRuns.size() <= 1 or depsRuns.exists(t => t.adopted)

  observation depsOnAdoptedLock =
    settledMachines.size() > 1 and depsRuns.size() > 1 and depsRuns.exists(t => t.adopted)

  invariant withinSlots =
    MACHINES.forall(login => w.machines.get(login).terminals.filter(t => isRun(t) and going(t)).size() <= DEFAULT_RUNS)

  def untouched(i: int): bool =
    val by = w.manual.get(i)
    val issue = w.issues.get(i)
    by == "" or (issue.assignees.contains(by) and issue.doing and not(workingRuns.exists(t => t.issue == i)))

  invariant manualRunsUntouched = ISSUES.forall(i => w.handRaced.contains(i) or untouched(i))

  observation handTakeClaimed = w.handRaced.exists(i => not(untouched(i)))

  def stillReturned(i: int): bool =
    val by = w.returned.get(i)
    val issue = w.issues.get(i)
    by == "" or (issue.ask and not(issue.doing) and not(issue.assignees.contains(by)))

  invariant returnedToPeople = ISSUES.forall(i => stillReturned(i))

  invariant noWriteOnLostIssue = not(w.wroteOnLost)

  observation writeAfterTakeover = w.wroteAfterTakeover

  observation leftToOther = w.happened.contains("leftToOther")
  observation claimLost = w.happened.contains("claimLost")
  observation tookOver = w.happened.contains("takeover")
  observation takeoverDropped = w.happened.contains("takeoverDropped")
  observation yielded = w.happened.contains("yielded")
  observation orphanRestarted = w.happened.contains("orphan")
  observation lockLapsed = w.happened.contains("lockLapsed")
  observation lockRefreshed = w.happened.contains("lockRefreshed")
  observation depsSuperseded = w.happened.contains("depsSuperseded")
  observation runSuperseded = w.happened.contains("runSuperseded")
  observation returnKept = w.happened.contains("returnKept")
  observation returned = w.happened.contains("returned")
  observation claimReturned = w.happened.contains("claimReturned")
  observation released = w.happened.contains("released")
}
