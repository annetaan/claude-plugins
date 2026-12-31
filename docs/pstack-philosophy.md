# pstack's philosophy

- Last updated: 2026-12-02 10:02 +09:00
- Source: pstack 0.15.50, [cursor/plugins](https://github.com/cursor/plugins/tree/eb55343ae3a4756eb49fee9367d1e870992414b4/pstack) at `eb55343ae3a4756eb49fee9367d1e870992414b4` (2026-11-30)
- Next refresh: 2027-03

pstack is a pack of agent skills by Lauren Tan (poteto), published under the MIT licence in `cursor/plugins`. Several
judgement rules of the annetaan plugin were learned from it, as the Credits section of
[`plugins/annetaan/README.md`](../plugins/annetaan/README.md#credits) says. This file is for the maintainers who come back
to pstack. It states the ideas built into pstack's skills, agents, playbooks and guide, in our own words, and says for
each one what this repository took, what it took in part, and what it did not take. The plugin loads nothing of pstack
at run time, and nothing in this file ships with it.

## How to read an entry

Each idea is a heading, a paragraph on what pstack holds and why, and two lines.

- `In pstack:` where the idea lives upstream, by name: a skill directory under `skills/`, an agent under `agents/`, a
  playbook under `skills/poteto-mode/playbooks/`, or a page of `docs/guide/`.
- `Here:` one of three states, then what this repository does, with a link to where it does it.
  - `Adopted`: the plugin holds the same rule.
  - `Partly`: the plugin holds part of it. The line names the part and what the plugin does instead.
  - `Not adopted`: the plugin holds no such rule. The line says what it does instead, as found in its files.

## The stance

### Depth first, then speed

pstack starts from a complaint about agent-written code: there is too much of it, and much of it would not pass a careful
reviewer. Its author does not count lines written as progress. The aim is less code, each piece done properly, and the
way there is to go deep on one task before going fast. Depth is also what makes parallel agents safe. When one agent
checks its own work well enough to be trusted, several can run side by side without a person watching each one.

- In pstack: the README, `poteto-mode`
- Here: Partly. The plugin shares the aim of verified work over volume, but it reaches it through a fixed process
  rather than through one agent's discipline: a design session, one implementation session for the run, a review panel
  that proves each finding by a run, and an evidence file for the change. See
  [`plugins/annetaan/skills/workflow/SKILL.md`](../plugins/annetaan/skills/workflow/SKILL.md).

### One command that routes the work

A task begins with one command the user types, `poteto-mode`. It decides which of its twenty-two playbooks
the request fits, turns that playbook into the run's checklist, and brings in other skills only at the steps that use
them. Most other
skills are meant to fire from inside a playbook, not by hand. The guide warns against listing skills in a prompt,
because that reorders steps a playbook already sequences: the user states the goal and the finish line instead. When
no playbook fits, `figure-it-out` designs one for the task, with phases, a hypothesis loop and a decision log.
`poteto-help` answers questions about which skill or playbook fits and hands back a prompt to send, without starting
the work.

- In pstack: `poteto-mode`, its `playbooks/`, `figure-it-out`, `poteto-help`, `docs/guide/10-recipes-and-pitfalls.md`
- Here: Not adopted. The plugin has no router. Each skill starts only when the user names it or invokes it, and
  `workflow` also takes a request to resolve a pull request's conflicts. It runs one fixed flow
  (design, then the change implemented with review rounds, then the finish) rather than a choice among playbooks. See the
  descriptions in [`plugins/annetaan/skills/workflow/SKILL.md`](../plugins/annetaan/skills/workflow/SKILL.md).

### Make it your own

pstack presents itself as one engineer's style that others should fork and reshape. `automate-me` mines a user's
recent transcripts and drafts a personal mode skill from how that user actually works, with pstack underneath it.
`setup-pstack` picks which model each role runs on. The guide gives a whole page to adapting the pack.

- In pstack: the README (`make it yours`), `automate-me`, `setup-pstack`, `docs/guide/09-make-it-yours.md`
- Here: Partly. A repository adapts the plugin through its own instructions, which outrank the plugin's judgement
  rules ([`judgement.md`](../plugins/annetaan/shared/judgement.md), its opening note), and through its settings file,
  which picks models and efforts ([`settings.md`](../plugins/annetaan/shared/settings.md)). No skill drafts a personal style
  from a user's history.

## How much to build

### Lean toward less code

The laziness protocol has two halves. A decision is made in one place and its result is passed along, rather than
being repeated wherever it matters. And the diff should be the smallest that solves the problem, because a few plain
lines beat a tidy scaffold of boilerplate.

- In pstack: `principle-laziness-protocol`
- Here: Partly. The first half matches [Reader load](../plugins/annetaan/shared/judgement.md#reader-load), which
  prefers a value derived when read over a copy kept in sync. The second half is not taken: a change is drawn as the
  code would look had the requirement always been there, breaking changes are accepted, and a small change is designed
  only when the request asks for one ([As if it was always
  required](../plugins/annetaan/shared/judgement.md#as-if-it-was-always-required)).

### Take away before you build

Before adding, pstack removes: dead code, validators nobody needs, references that point at stubs. The addition then
lands on a simpler base. It builds for how the code is used today, not for edge cases someone imagines, and it treats
simplification as a habit, leaving each area a little simpler than it was found.

- In pstack: `principle-subtract-before-you-add`
- Here: Adopted. [Remove before adding](../plugins/annetaan/shared/judgement.md#remove-before-adding): name what the
  change makes unnecessary and take it out first, and write no validation, parser, fallback or option for an input
  nobody is shown to send.

### Redesign as if the requirement was always there

A new requirement is not bolted onto the current design. pstack asks what would have been built from scratch had the
requirement been known on day one, reads every affected file, and carries the change through every place that
describes the old design: types, docs, examples and the reasons written down for it.

- In pstack: `principle-redesign-from-first-principles`
- Here: Adopted. [As if it was always
  required](../plugins/annetaan/shared/judgement.md#as-if-it-was-always-required). The plugin adds that existing code
  never limits the shape, and that a contract code outside the repository relies on is named in the design with what
  breaks for its users.

### Converge on the target, keep no bridge

In a planned migration, pstack aims at the end state and accepts breakage on the way when it is declared and bounded.
It does not keep the system smooth at every step with compatibility code, because that code tends to outlive the
migration. A new internal API arrives together with the move of every caller and the deletion of the old API, and the
tests move to the new contract in the same wave.

- In pstack: `principle-outcome-oriented-execution`, `principle-migrate-callers-then-delete-legacy-apis`
- Here: Adopted. [No transitional code](../plugins/annetaan/shared/judgement.md#no-transitional-code): the callers move
  and the old API leaves in the same task, a split that stays green only with a shim is one task, and no breakage is
  planned: the tests pass at the end of every task.

### Fewer features, finished

When convenience for the implementer and delight for the user pull apart, pstack sides with the user. Every control and
option has to earn its place, a few polished features beat many rough ones, and details such as feedback and error
states count. Anyone who consumes the work counts as a user, and that includes the colleague who imports a library and
whoever inherits the code after its author.

- In pstack: `principle-experience-first`
- Here: Not adopted. [`judgement.md`](../plugins/annetaan/shared/judgement.md) has no rule that weighs the user's
  experience against the implementation. A fork that turns on the users goes to a person as a question ([What a human is
  asked](../plugins/annetaan/shared/judgement.md#what-a-human-is-asked)).

### Code is the plan

pstack ships no planning skill. Its author holds that running code says more than any written plan, and leaves planning
to Cursor's own plan mode. When a plan is wanted, it comes last: prototypes settle the open questions, a README or a
tutorial can set the target for shared code, and only then does the multi-phase playbook write one section per pull
request. The guide also warns that attacking a plan that nothing has been built from only turns up imagined
dangers.

- In pstack: the README (`why are there no planning skills?`), `docs/guide/04-design.md`,
  `skills/poteto-mode/playbooks/multi-phase-plan.md`
- Here: Partly. Every `workflow` run starts with a design session that writes the boundaries and the acceptance
  criteria before any code: what must hold when the change is done, never which files to edit, which the
  implementation session picks from the code. The design splits the request into an ordered plan of tasks, each one a
  reviewer can judge on its own, and each task is implemented, reviewed and committed in turn
  ([`roles/design.md`](../plugins/annetaan/skills/workflow/roles/design.md)). `plan-issues` cuts larger
  work into planned issues on GitHub. What is shared is the habit of settling a fork by running something
  ([Experiments](../plugins/annetaan/shared/judgement.md#experiments)).

## Shape before code

### Get the data shape right first

Logic follows the data. pstack settles the core types and structures before writing logic, choosing them from how the
data will be read and written, and asks what happens when another actor changes shared state at the same moment.
Whatever helps every later step, such as tests, CI and shared types, comes first. `architect` puts this into practice:
it traces each system a change touches, sketches two different shapes with their types and module boundaries, and
chooses the sketch in which no state has two owners and a caller has the least to learn.

- In pstack: `principle-foundational-thinking`, `architect`
- Here: Partly. The design session draws the boundaries, and [Interfaces between
  tasks](../plugins/annetaan/shared/judgement.md#interfaces-between-tasks) writes out in full every function, output and
  closed set of codes that one task makes for another. Two or more shapes are sketched and compared only for a
  decision that is hard to reverse, such as where state lives
  ([Comparing approaches](../plugins/annetaan/skills/workflow/README.md#comparing-approaches)).

### Put the domain in a structure

Where code branches a lot, or repeats an assumption about a shape across files, pstack reaches for a structure that
holds the domain: a state machine instead of booleans that must agree, a registry or a union instead of branches
spread around, a reducer instead of scattered mutation. It also warns against forcing this on code that is clear and
local.

- In pstack: `principle-model-the-domain`
- Here: Not adopted. [`judgement.md`](../plugins/annetaan/shared/judgement.md) has no rule on how to model a domain.

### Let the types refuse bad states

pstack wants the compiler to reject what cannot happen. Two values of one primitive type that mean different things get
types of their own, external data stays untyped until a parser at the boundary turns it into a model, and types come
from the schema that owns the shape. Its TypeScript skill turns this into syntax: unions with a discriminant, `unknown`
over `any`, and no cast before validation.

- In pstack: `principle-type-system-discipline`, `typescript-best-practices`
- Here: Partly. A new project turns on the strict compiler options in
  [`typescript.md`](../plugins/annetaan/shared/typescript.md#a-new-projects-checks), and parameters carry readonly
  types ([Arguments stay as given](../plugins/annetaan/shared/judgement.md#arguments-stay-as-given)). A cast or an
  `any` that quiets the type checker counts as a workaround never to copy
  ([Existing workarounds](../plugins/annetaan/shared/judgement.md#existing-workarounds)). Nothing asks for branded
  types or for types derived from a schema.

### Guards at the boundary, pure logic inside

Validation and error handling sit where data enters the system: the command line, configuration, the network, an
outside API. Inside, pstack trusts the types and does not check again. The rules of the
domain are written as pure functions that know nothing of the framework, and the code that calls them stays thin.

- In pstack: `principle-boundary-discipline`
- Here: Adopted. [Effects at the edges](../plugins/annetaan/shared/judgement.md#effects-at-the-edges) keeps logic pure
  and reads I/O, time and randomness at edge files the design names, with lint rules in
  [`typescript.md`](../plugins/annetaan/shared/typescript.md#lint-rules-for-effects-and-arguments).
  [Reader load](../plugins/annetaan/shared/judgement.md#reader-load) checks an invariant once, where the data crosses in.

### Keep the reader's load low

Reading code costs two things: the layers between a question and its answer, and the state a reader has to keep in
mind on the way. pstack folds a layer that only forwards into its caller, keeps state in the narrowest scope that works,
and names an invariant once at the boundary. Its test is whether a newcomer can say where a value comes from and what
can change it in half a minute.

- In pstack: `principle-minimize-reader-load`
- Here: Adopted. [Reader load](../plugins/annetaan/shared/judgement.md#reader-load), with the same thirty-second test
  and the demand that a finding list the hops or the writers it found by search.

### Safe to run twice

An operation that changes state should reach the right end state however often it runs and wherever an earlier run
stopped. pstack reads what is actually there and does only what is missing, ignoring any earlier run's intentions, makes anything a
run leaves behind recognisable as stale, and writes to a temporary path before renaming into place.

- In pstack: `principle-make-operations-idempotent`
- Here: Partly. It is not a rule for the code a change writes. The skills themselves lean on it: GitHub holds
  which issue is open, taken and waited on ([`between-skills.md`](../plugins/annetaan/shared/between-skills.md#principle)),
  and a `workflow` run whose session ended is read back from its worktree and goes on at the step that comes next
  ([`recover.md`](../plugins/annetaan/skills/workflow/recover.md)).

### Separate before you lock

When two or more workers could end up writing one file, branch or key, pstack first asks whether they really share one thing or
are each publishing a fact of their own. By default each actor gets its own file, branch or directory, and the results
are merged where they are read. A lock or a single writer comes in only when one shared target is a true invariant, and
an instruction to take turns is not concurrency control.

- In pstack: `principle-separate-before-serializing-shared-state`
- Here: Partly. The plugin's own runs follow it: each run works in a worktree of its own, and each review seat runs
  its probes in a worktree of its own through `flow.sh run`
  ([`roles/review.md`](../plugins/annetaan/skills/workflow/roles/review.md)). The drives of
  the `drive-issues` plugin each write their own comment about their runs on the `drive-dashboard` issue. The comments on the
  `queue-dashboard` issue, one per issue that is ready and not started, belong to no drive: every drive posts and
  deletes them with no lock, and of two for one issue the oldest stays. Only the run of its `deps` takes a lock
  ([`drive-issues/README.md`](../plugins/drive-issues/README.md#several-members)). For the code a change writes,
  [Assumptions](../plugins/annetaan/shared/judgement.md#assumptions) handles shared state from the readers' side: list
  every reader of a write whose reach or meaning changes. No rule asks to remove the sharing first.

### Try several designs before choosing

For a decision with no precedent in the codebase, especially one that depends on how it feels to use, pstack builds two
or three competing prototypes and compares them side by side. `arena` gives the same brief to several models in
separate worktrees, has a judge from another vendor score them against a rubric, picks a base and grafts in the best
parts of the others. The prototype playbook builds throwaway variants behind one switcher and picks from what it
observes, not from descriptions.

- In pstack: `principle-exhaust-the-design-space`, `arena`, `skills/poteto-mode/playbooks/prototype.md`
- Here: Partly. A fork that turns on behaviour is settled by the smallest throwaway run in a scratch directory
  ([Experiments](../plugins/annetaan/shared/judgement.md#experiments)). For a question about how something looks or
  feels, `try-it` builds one small page or command per option for the person to try before choosing
  ([try-it](../plugins/annetaan/README.md#try-it)). For a decision that is hard to reverse, `workflow` takes the
  comparison before the design: two models name options that differ in kind, one agent per option works it out against
  the code, the design session chooses by the burden of keeping the result, and an agent that chose nothing doubts the
  choice ([`roles/approach.md`](../plugins/annetaan/skills/workflow/roles/approach.md)). The options are worked out on
  paper: nothing builds competing versions of the whole change or merges the best parts of several attempts.

## What counts as proof

### Prove it on the real thing

Work is done when the real artifact shows it: the feature run, the value read back, the diff inspected. A build that
compiles, a timestamp, a cached result or an agent's own report do not count. pstack would rather script the check so
it can run again, and when a check fails it first suspects how it looked before it suspects the system. Its reply rule
adds that anything the agent could have checked itself is not left for the person to check.

- In pstack: `principle-prove-it-works`, `poteto-mode` (`Writing the reply`)
- Here: Adopted. [Done means shown](../plugins/annetaan/shared/judgement.md#done-means-shown): each acceptance
  criterion carries the command run and what it printed, passing tests are not enough, and `not run:` is allowed only
  for what the environment lacks.

### Fix where it first went wrong

A symptom is followed upstream to the earliest wrong step, and that step is where the fix lands. The first question
is whether the bad-looking state may legitimately occur: when it may not, a check at the symptom hides the bug. Retries,
swallowed errors and clamped values are the usual disguises. A bug with a cheap test path gets a failing test before
the fix, and pstack prefers no new test to a brittle one.

- In pstack: `principle-fix-root-causes`, `tdd`
- Here: Adopted. [Root cause](../plugins/annetaan/shared/judgement.md#root-cause) names the symptom, the cause and what
  showed it, and never accepts a guard in place of the cause. [Done means
  shown](../plugins/annetaan/shared/judgement.md#done-means-shown) asks for the failing test first when the test path is
  cheap.

### After two failures, test the premise

When two fixes that rest on the same belief have failed the same check, pstack stops fixing and writes the belief down
in one sentence. It then looks for one observation whose outcome depends on whether the belief holds, and writes no
further fix until that observation is in.

- In pstack: `principle-attack-the-premise`
- Here: Adopted. [After two failed fixes](../plugins/annetaan/shared/judgement.md#after-two-failed-fixes), which also
  applies to a review finding that stands after a second answer.

### Small steps, each checked

Long work is cut into small units, each ending in a state that can be checked, and the next unit waits until the
current one is green. The order of delivery is chosen so that the sequence demonstrates itself: a test that fails comes
ahead of the change that makes it pass, a deletion ahead of the reshaping it allows, a measurement of the old state
ahead of the new one.

- In pstack: `principle-sequence-verifiable-units`
- Here: Partly. One workflow run is an ordered plan of tasks, each reviewed on its own and committed once the review
  approves, one commit per task, and the tests pass at the end of every task.
  The planned issues of a `plan-issues` run that wait on no other can go in any order, each reviewed in its own pull request. But
  [Where to split](../plugins/annetaan/shared/judgement.md#where-to-split) cuts a request into planned issues only for a
  decision only a person can make, a difference in risk or work that can run in parallel. Never
  by size, so work coupled in code is one task however large.

### Test what callers can observe

A test should state what the users of the code can see: return values, errors, readable state, what another
service receives. pstack judges each test against two imagined edits. A test that stays green while the behaviour
breaks proves nothing, and a test that turns red after a purely internal rewrite is tied to the implementation. Both are rewritten or
removed.

- In pstack: `principle-test-behavior-not-implementation`
- Here: Not adopted. [`judgement.md`](../plugins/annetaan/shared/judgement.md) has no rule on what a test asserts.

### Explain a measured number

Before a speedup, a regression or an eval score is trusted or reported, pstack wants to know what limits it and what
else it might be measuring: failed requests, work served from a cache or never done, one side left on default settings, run-to-run noise. The decision a result would change
is written down before the run, and the run count and spread travel with the number. `benchmark-checklist` walks the
questions for a performance number.

- In pstack: `principle-explain-the-number`, `benchmark-checklist`
- Here: Not adopted. [`judgement.md`](../plugins/annetaan/shared/judgement.md) has no section on measurements.

### Prove what a change breaks elsewhere

A list of callers is easy to produce. `blast-radius` looks for the breakage a search does not show, beyond the diff,
and finds the one fact the change is safe because of. That fact is then proven by a script that runs the real code,
because a write-up that sounds right reads the same whether or not it is true.

- In pstack: `blast-radius`
- Here: Partly. The outward rule of [Assumptions](../plugins/annetaan/shared/judgement.md#assumptions) lists every
  reader of a write whose key, shape, lifetime or meaning changes, and a review seat shows a broken reader by a run
  ([Proven by a run](../plugins/annetaan/shared/judgement.md#proven-by-a-run)). It covers shared state, not the whole
  reach of a change.

### A harness for the running app, and formal checks

pstack wants every serious project to own a script that operates the actual app as a user would and records proof.
`create-verification-skill` writes one into the project, and `maintain-verification-skill` keeps its feature map in
step with the app. Where tests rarely reach the failing case, as with races, retries, state machines and parsers,
`create-formal-verification-skill` checks one property with a model checker or a proof tool, and
`maintain-formal-verification-skill` brings the model back in line after the code moves. `statechart` runs the checker on
TLA+ specifications and Lean 4 proofs and draws them for the people who own the behaviour.

- In pstack: `create-verification-skill`, `maintain-verification-skill`, `create-formal-verification-skill`,
  `maintain-formal-verification-skill`, `statechart`
- Here: Not adopted. No skill builds a harness or a formal model. A change that shows on screen gets before and after
  screenshots from the implementation session, and they go into the pull request
  ([`finish.md`](../plugins/annetaan/skills/workflow/finish.md)).

## Review

### A finding counts only when a run proves it

`interrogate` gives a change and its intent to adversaries who try to break it. Each finding has to come with a command
executed on the actual code, and the coordinator reruns every command and keeps only the failures that break the intent.
Style and risks that need a later change to matter are left out, and coming back empty-handed is an acceptable outcome.

- In pstack: `interrogate`
- Here: Adopted. [Proven by a run](../plugins/annetaan/shared/judgement.md#proven-by-a-run): a finding is a command,
  what it printed and what the intent requires, and the main session reruns each one. Each seat runs its probes in a
  worktree of its own ([`roles/review.md`](../plugins/annetaan/skills/workflow/roles/review.md)).

### A panel of different models

pstack runs its review and design panels on models from different vendors, because each model misses different things.
To get a second opinion, it sends an identical brief to a model from a different company.

- In pstack: `interrogate`, `arena`, `poteto-mode` (`Subagents`)
- Here: Partly. The review runs one seat at `standard` and two at `high`, each with the model and effort the level
  gives it ([`settings.md`](../plugins/annetaan/shared/settings.md)). The seats are Claude Code sessions, so the review
  does not mix vendors. Naming the options of a decision that is hard to reverse does: a Claude model and a Gemini model
  get the same prompt ([Comparing approaches](../plugins/annetaan/skills/workflow/README.md#comparing-approaches)).

### Weigh each review comment

Review comments from bots and from people mix real catches with noise. pstack judges each on its merits instead of
accepting the list, and `interrogate` reports what it dropped and why, so a person can overrule it either way.

- In pstack: `poteto-mode` (`Non-negotiables`), `docs/guide/10-recipes-and-pitfalls.md`
- Here: Partly. Inside a run, the main session keeps or drops each seat finding by rerunning it, and the implementation
  session may answer `disagree` with its reasons
  ([`review-files.md`](../plugins/annetaan/skills/workflow/review-files.md)). The plugin does not handle comments left
  on a pull request after it opens.

### Code carries no comments

Comments rot and often excuse code that should be clearer. `no-comments` sends Comment Sicko, a read-only reviewer that
deletes comments with relish, over the diff, and then fixes what it flags by renaming, typing or restructuring. A
suppressed lint rule is suspect, and a "do not remove" note is offered a check that enforces it. A few kinds survive:
licence headers, public API contracts, and notes about constraints from outside the codebase.

- In pstack: `no-comments`, `comment-sicko`
- Here: Adopted. [Comments](../plugins/annetaan/shared/judgement.md#comments), held by
  [`comments.sh`](../plugins/annetaan/skills/workflow/scripts/comments.sh). The plugin keeps four kinds: a licence
  header, a usage note in a configuration file, an instruction to a tool, and a doc comment on a published library's
  public API. A note about an outside constraint is not among them.

## Agents and delegation

### Keep the main context small

A context that fills up reasons worse and loses work to compression. pstack sends bulk work to subagents and keeps
only their summaries in the main thread, sizes each phase, and caps its scope. `swarm` fans out workers over slices or
races and returns one report instead of raw output, and `how` hands a code walkthrough to a read-only subagent.

- In pstack: `principle-guard-the-context-window`, `swarm`, `how`
- Here: Partly. Every role runs as a session of its own, the review runs through files, and each role reports only the
  gist because the main session's context runs the whole flow
  ([`roles/work.md`](../plugins/annetaan/skills/workflow/roles/work.md#report-length)). Work is never cut to cap its
  size ([Where to split](../plugins/annetaan/shared/judgement.md#where-to-split)).

### Delegates read the rules first and start fresh

Every agent pstack starts reads `worker.md` first, because the operator's rules would not reach it any other way.
`poteto-agent` is the delegate that reads `poteto-mode` in full before any work. The bar written in a delegate's brief
is the whole bar, with no extra gate added. A fix round or a retry is handed to a new subagent, which gets the first
brief and the previous report, unless the old one holds a checkout or a running process the work cannot easily move. The parent owns every delegate's work and
reviews it.

- In pstack: `poteto-agent`, `skills/poteto-mode/worker.md`, `poteto-mode` (`Subagents`)
- Here: Partly. Each session reads its role file first, and the intent a review measures against is the design, its
  acceptance criteria ([`roles/review.md`](../plugins/annetaan/skills/workflow/roles/review.md)).
  Unlike pstack, the implementation session and the seats live for the whole run, keeping the code they wrote and
  reviewed in mind, and a new one starts only when a context runs short
  ([`roles/work.md`](../plugins/annetaan/skills/workflow/roles/work.md#how-the-run-goes)).

### A model for each role

pstack names a model and a reasoning level per role (code, judgement and prose, mechanical edits, the review panels)
and raises or lowers the level with the difficulty of the job. `setup-pstack` writes the user's choices into a rule
that every skill reads.

- In pstack: `setup-pstack`, `poteto-mode` (`Subagents`)
- Here: Partly. The repository's level picks the model and effort of each agent and review seat, with a fallback when
  one cannot start ([`settings.md`](../plugins/annetaan/shared/settings.md)). The level belongs to the repository, not to the
  user, and is proposed by the `settings` skill.

## The human

### Do not wait on the human

The human supervises after the fact. pstack makes the reasonable call on reversible work, goes ahead, and shows the
result, because a wrong decision on code that can be reverted costs less than a stalled agent. Its delegates never call
a tool that puts a question to a person. It still stops before what cannot be undone, such as rewriting history others
share, shipping to production, destroying data, or writing to people outside the work. Decisions about the product remain the person's.

- In pstack: `principle-never-block-on-the-human`, `poteto-mode` (`Autonomy`), `skills/poteto-mode/worker.md`
- Here: Partly. A fork becomes a question only when its answer turns on something only a person knows, and an approval
  before something irreversible is never dropped ([What a human is
  asked](../plugins/annetaan/shared/judgement.md#what-a-human-is-asked)). After the open questions, a run from an issue asks
  for no approval
  ([`from-issue.md`](../plugins/annetaan/skills/workflow/from-issue.md#the-open-questions-and-the-start-message)). The
  questions are asked before the build. An auto run asks only a question that
  cannot be taken back, and files its answer to any other as an issue labelled `decision` for a person to read.

### Say no when no is right

When asked whether to do something, or shown an approach, pstack gives its real judgement, including a refusal or "this
does not earn its place". A recommendation should carry the agent's own view rather than echo the user's.

- In pstack: `poteto-mode` (`Autonomy`)
- Here: Partly. The implementation session answers a finding it thinks wrong with `disagree` and its reasons, and the
  main session decides against the design ([`roles/work.md`](../plugins/annetaan/skills/workflow/roles/work.md#review-rounds)).
  There is no general rule on candour.

### Restate the goal before acting

pstack begins each task by saying back what the user wants and the least it would take to get there. A misreading costs one
message there and a lot later. `in-your-own-words` asks for the restatement alone. `sharpen` rewrites a prompt to ask
for what an expert would do, from the raw material, with an outside check, leaving to the user only the choices no
experiment can settle. `reframe` teaches the expert terms for what the user is building and rewrites the description
with them. The guide advises the user to keep a suspected cause to themselves until the agent has offered one.

- In pstack: `poteto-mode` (`Non-negotiables`), `in-your-own-words`, `sharpen`, `reframe`,
  `docs/guide/10-recipes-and-pitfalls.md`
- Here: Partly. A run from an issue lists its tasks and its model decisions in its start message and goes on
  without waiting
  ([`from-issue.md`](../plugins/annetaan/skills/workflow/from-issue.md#the-open-questions-and-the-start-message)). No
  skill rewrites a prompt or teaches vocabulary.

### A catch-up the user can act on alone

`ketchup` tells the user what changed since their last message in everyday language with a few small pictures, then lists every call
waiting on them with a pick, the evidence and the risk, so each can be decided from the reply alone. `ketchup-video`
does the same as a short subtitled video. `bro` restates the last message without jargon.

- In pstack: `ketchup`, `ketchup-video`, `bro`
- Here: Not adopted. A run from an issue ends with a report of the pull request, what the review changed, what is
  left for the user and the cleanup command
  ([`from-issue.md`](../plugins/annetaan/skills/workflow/from-issue.md#report-to-the-user)). No skill writes a
  catch-up on request.

### Understand before changing

pstack separates how code works from why it is that way. `how` explains a subsystem's structure and flow. `why` answers
from the record, the commits and pull request discussions behind the code, cites what the authors wrote and marks its
own inferences. `teach` weaves both into one plain explanation, and `recall` rebuilds the user's recent context from
their chat history and the shared record before work starts.

- In pstack: `how`, `why`, `teach`, `recall`
- Here: Partly. [Why existing behaviour is
  there](../plugins/annetaan/shared/judgement.md#why-existing-behaviour-is-there) reads `git log -S`, `git log -L`,
  `git blame` and the pull request and issue behind a commit before a branch is kept or dropped. No skill explains a
  subsystem or rebuilds a user's context.

## Writing

### Plain prose, each claim with its evidence

pstack runs its prose through `unslop`, which strips the habits that mark text as machine-written, and its documents,
pull request bodies and commit messages through `technical-writing`, a layered standard built on Diátaxis and on Google's
developer style. Replies use short declarative sentences, and every claim either points at its proof or says how
sure it is: measured, inferred or a guess.

- In pstack: `unslop`, `technical-writing`, `poteto-mode` (`Writing the reply`)
- Here: Partly. The plugin carries no style rules for prose. Its records do give each claim its evidence: a model
  decision cites a path and symbol, a commit or an experiment
  ([Model decisions](../plugins/annetaan/shared/judgement.md#model-decisions)), and `pr-humans` marks each line it
  writes as confirmed, inferred or unknown.

### A pull request is a briefing

pstack opens every pull request ready for review, with a conventional-commits title and a body of forty lines at most
under fixed headings: why, what changed, scope, trade-offs, blast radius, verification. Long logs go into a file or a
comment and are linked.

- In pstack: `skills/poteto-mode/worker.md`, `skills/poteto-mode/playbooks/opening-a-pr.md`
- Here: Not adopted. The pull request body is the run's work report, written by the implementation session: what
  changed, how each acceptance criterion and flow was verified, the model decisions and what the review changed
  ([`finish.md`](../plugins/annetaan/skills/workflow/finish.md)). Titles in this repository are plain sentences.

## Learning

### A repeated lesson becomes a check

When the same instruction is about to be written a second time, pstack encodes it instead: a lint rule, a flag, a
runtime check or a script. Prose stays only for what needs judgement, made prominent and paired with an example of the
failure. `correct` applies this to a whole repository: it groups the mistakes agents keep making, removes each group
through the strongest means that will hold it (architecture first, then types, then a lint, then a test, with written
guidance as the last resort), shows that every new check catches a mistake that really happened, and keeps a table in
the agent instructions that matches each rule to whatever enforces it.

- In pstack: `principle-encode-lessons-in-structure`, `correct`
- Here: Adopted. [A lesson becomes a check](../plugins/annetaan/shared/judgement.md#a-lesson-becomes-a-check), with the
  same order of strength: a type, a lint rule, a test, a runtime assertion, prose last. When a check holds the rule, no
  prose is added, so the plugin keeps no table of rules.

### Build the tool, not the edits

For any work beyond a couple of obvious edits, pstack builds something that performs the work or checks it: a codemod, a script, a
generator, or a skill its delegates follow. The tool is what a reviewer can run again, and applying the principle
leaves a file in the diff.

- In pstack: `principle-build-the-lever`
- Here: Partly. The plugin's mechanical steps live in scripts the sessions call, such as
  `planned-issue.sh` under [`plugins/annetaan/scripts/`](../plugins/annetaan/scripts/), and `flow.sh` and `comments.sh`
  under [`plugins/annetaan/skills/workflow/scripts/`](../plugins/annetaan/skills/workflow/scripts/). No rule asks a task
  to build a tool for its own edits.

### Carry what a run learned forward

`reflect` reads a finished session for lessons that will still hold in six months and routes each to an edit of an
existing skill, after the user approves. `automate-me` turns a user's habits into a skill. Anything a lint or a check
could enforce goes to a backlog rather than into prose.

- In pstack: `reflect`, `automate-me`
- Here: Partly. Within a run, the design session writes each task's detail against the code the tasks before it
  left ([`roles/design.md`](../plugins/annetaan/skills/workflow/roles/design.md#detailing-a-task)). No skill
  edits another skill from what a session learned.

### Leave a decision trail

For long work a person reviews later, `show-me-your-work` keeps an append-only log with one row per decision: when,
which phase, what, why, a pointer to the evidence, and the result. The log is kept out of git unless the work is large
enough that a reviewer would not trust it without the trail. At the end the log is checked against the transcript.

- In pstack: `show-me-your-work`, `figure-it-out`
- Here: Partly. The trail is the design's [Model decisions](../plugins/annetaan/shared/judgement.md#model-decisions),
  the review files and the work report of each run. At the finish, design decisions in technology, infrastructure,
  database or delivery are filed as issues labelled `decision`
  ([`finish.md`](../plugins/annetaan/skills/workflow/finish.md#the-decisions)). There is no log with one row per
  decision.

## Long-running work

### Earn trust before the loop

pstack runs agents for hours, overnight included, but only once a loop has earned it: the task done once by hand, the
right tools in reach, every stage able to stop the line, and repeated failures turned into checks. A run gets a goal, a
finish condition that can pass or fail (a number of hours does not qualify), permissions, and a way out at a real dead end. Each
iteration makes one change, checks it, keeps or discards it, and logs a row, and the finish condition never relaxes to
declare victory. Playbooks carry this through: an autonomous run, a queue of pull requests driven to merge with one
owner each and a swarm of fresh verifiers, the same without the merge, landing a verified stack, watching a pull request
to merge-ready, and pausing and resuming cleanly.

- In pstack: `docs/guide/07-overnight.md`, `skills/poteto-mode/playbooks/autonomous-run.md`,
  `skills/poteto-mode/playbooks/autopilot-full.md`, `skills/poteto-mode/playbooks/autopilot-stack.md`,
  `skills/poteto-mode/playbooks/shipping.md`, `skills/poteto-mode/playbooks/babysit.md`,
  `skills/poteto-mode/playbooks/pause-safely.md`, `skills/poteto-mode/playbooks/session-pickup.md`
- Here: Partly. A run's acceptance criteria are its finish condition, and a review round cap stops it. A run
  never merges its pull request, except one started with `auto` in a repository that turned it on, once the checks pass
  ([`auto.md`](../plugins/annetaan/skills/workflow/auto.md)). The `drive-issues` plugin keeps starting
  the skill the settings file maps an issue's label to, and, instead of stopping when nothing can start, goes on
  with a tick every 2 minutes. The drives of several members share the
  `drive-dashboard` and `queue-dashboard` issues. A drive takes over the issues of a machine that went silent, an
  issue's wait to start goes on when the drive that recorded it stops, and a run that stops goes back to a person on
  its issue, with what they need to act
  ([`drive-issues/README.md`](../plugins/drive-issues/README.md#several-members)).

### Loops that start themselves

A scheduled or event-driven automation removes the step of a person starting the loop. pstack ships a dormant
automation pack that triages issue reports from Slack and reproduces and fixes confirmed bugs, each stage able to stop
the line and each handing over evidence. `make-bot-ui` builds a page whose buttons wake a bot through a webhook.

- In pstack: `automations/benny/`, `make-bot-ui`
- Here: Partly. Every skill of the plugins starts when a person invokes it. Once started, a drive of `drive-issues` starts the next
  runs itself: the end of one run, or 2 minutes passing, wakes the drive, which starts `deps` when an issue changed
  and then the issues it leaves free. The drives of several members share the `drive-dashboard` and `queue-dashboard`
  issues, take over the issues of a machine that went silent, and hand a run that stopped back to a person on its
  issue ([`drive-issues/README.md`](../plugins/drive-issues/README.md#several-members)).

## Refreshing this document

Refresh every three months. From an empty directory outside any git repository, run:

```bash
git clone --filter=blob:none --sparse https://github.com/cursor/plugins.git cursor-plugins
cd cursor-plugins
git sparse-checkout set pstack
git log --oneline eb55343ae3a4756eb49fee9367d1e870992414b4..HEAD -- pstack
git diff --stat eb55343ae3a4756eb49fee9367d1e870992414b4 HEAD -- pstack
```

The log lists the pstack commits since this document's source, and the diff lists the files they changed. Do not add
`--depth` to the clone: a shallow clone lacks the recorded commit, and both commands fail.

Then:

1. Read the changed files under `pstack/`. Add an entry for a new idea, rewrite one whose idea moved, and remove one
   whose idea pstack dropped. Every skill directory and agent of pstack stays named in some `In pstack:` line.
2. Check every `Here:` line against the plugin as it is then, including its links.
3. Rewrite the three lines at the top: `Last updated:` with the date, time and offset of the refresh; `Source:` with the
   version in `pstack/plugin.json` and the commit and date that `git log -1 --format='%H %cs' -- pstack` prints, in both
   the link and the text; `Next refresh:` with the month three months on.
