---
level: standard
runners:
  workflow-design: claude
  workflow-design-reviewer: agy
  pj-planner: agy
  pj-reviewer: agy
express: true
evaluated: 2026-12-07
review-by: 2027-03-07
merge-resolver: plugins/annetaan/scripts/ts.sh tests/merge-resolve.ts
merge-resolver-files: [plugins/*/.claude-plugin/plugin.json, tests/role-ceilings.json]
---
## Why this level

This repository stays at standard. Standard puts the design session, the planner, the project reviewer, the worker and the issue writer on opus at medium effort, and reviews with one seat, opus at high effort. The previous evaluation proposed high, and the user chose standard. The runs since then give no sign that one seat lets slips through. Every run converged within two rounds, none was reverted, and none needed a fix. That evidence is still thin, and the problem has not become easier, so the next evaluation should look at the same signals again.

## Design tidiness

The code layer is tidier than at the last evaluation. The scripts under `plugins/annetaan/scripts/` are now TypeScript, type-checked with `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. `tests/` holds 120 files, and `.github/workflows/test.yml` runs them in a ci tier and a full tier, with a timeout on every job. `flow.sh lint` now catches doc drift and missed siblings, and the role-words check fails when a role's always words exceed their ceiling.

Most changes still land in prose. Over the last 50 commits the files changed most often are `plugins/annetaan/README.md` (31, 712 lines), `skills/workflow/README.md` (23), and `skills/workflow/SKILL.md`, `skills/pj-auto/SKILL.md` and `shared/between-skills.md` (18 each). The largest scripts have also grown: `flow.ts` has 1316 lines, `issue.ts` 1224 and `project.ts` 1145.

## Problem difficulty

The skills pass state to one another through issue bodies, labels, blocked-by relationships and the record lines in pull request bodies. They drive worktrees, delete branches, call the GitHub API and hand roles to agy. Recent work added operations that are harder to take back. Express mode and ex-workflow (#458, 47 files) merge into the default branch without asking. ex-deps (#454, 39 files) rewrites relationships between issues on GitHub. Merges still cut across many files.

## The numbers

Covering 2026-11-23 to 2026-12-07:

- standard (file): 9 runs, 16 rounds, 17 findings, 7 send-backs, 0.78 send-backs per run, 1.89 findings per run, 0 reverted, 0 fixed within 14 days. Only 9 runs, which is weak evidence.

Seven runs took two rounds, and two took one. No run needed a third. The 0.78 is above the 0.56 that the last evaluation named as the reason to go to high. That 0.56, though, was per task with two review seats, and this is per run with one. The runs merged between 2026-12-04 and 2026-12-06, so their 14-day fix window has not closed yet. Across all 146 merged pull requests read, none was reverted and 20 were changed by a fix within 14 days (fix rate 0.14). Every design was drafted by claude: 9 runs, 14 review findings taken, none rejected, none missed. There is no agy design run to compare against yet. Median phase times were design 7.8 minutes, implement 15.7, review 10.2, merge 8.4 (only 6 runs) and finish 1.1. There were no decision waits.

123 record lines in an older format are not read at any level and count as no run: #434, #432, #429, #426, #424, #423, #422, #421, #411, #410, #407, #403, #402, #401, #400, #397, #396, #392, #391, #381, #380, #379, #377, #372, #371, #367, #366, #365, #364 (twice), #363, #358, #357, #354, #353, #352, #350, #349, #348, #347, #346, #344, #343, #340, #333, #331, #329, #327, #326, #325, #324, #322, #321, #320, #318, #317, #316, #307, #306, #305, #304, #300, #299, #298, #297, #295, #294, #292, #291, #290, #275, #274, #273, #270, #269, #267, #266, #265, #260, #253 (twice), #250, #249, #247, #246, #244, #243, #241, #240 (twice), #239, #238, #237, #228, #227, #225, #224, #221, #219, #218, #216, #214, #212, #211, #210, #205, #192, #191, #188, #187, #186, #185, #184, #182, #180, #179, #177, #172, #170, #168, #167, #166, #162.

## Express mode

Express mode is on. `/annetaan:ex-workflow` runs here: it asks only a question that cannot be taken back, files each answer it took as a `decision` issue, and merges its pull request into the default branch once the checks pass.

## When to look again

Evaluate again once the 14-day fix window has closed for these runs and more than ten runs stand at standard. Any of these would be the reason to go to high:

- a fix pull request or a revert that lands on one of these runs
- a run that needs a third round
- send-backs above one per run on the runs that cut across many skills, such as the express and ex-deps work
