import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newestProposal,
  type OpenPull,
  proposalBranch,
  proposalName,
} from "../../plugins/annetaan/scripts/pure/proposal.ts";

const pull = (number: number, headRefName: string): OpenPull =>
  Object.freeze({ number, url: `https://github.com/o/r/pull/${number}`, headRefName });

test("newestProposal keeps <prefix>/* and takes the highest number", () => {
  const prs = Object.freeze([
    pull(3, "settings/a"),
    pull(5, "settings/b"),
    pull(9, "settings-2026-01-01-0000"),
    pull(7, "worktreeinclude/c"),
    pull(8, "settingsx/d"),
  ]);
  const before = JSON.stringify(prs);
  assert.deepEqual(newestProposal("settings", prs), {
    number: 5,
    url: "https://github.com/o/r/pull/5",
  });
  assert.deepEqual(newestProposal("worktreeinclude", prs), {
    number: 7,
    url: "https://github.com/o/r/pull/7",
  });
  assert.equal(newestProposal("doc", prs), null);
  assert.equal(newestProposal("settings", []), null);
  assert.equal(JSON.stringify(prs), before);
});

test("proposalBranch drops propose- and refuses other names", () => {
  assert.equal(
    proposalBranch("settings", "propose-2026-11-26-1837-2"),
    "settings/2026-11-26-1837-2",
  );
  assert.equal(
    proposalBranch("worktreeinclude", "propose-2026-11-26-1837"),
    "worktreeinclude/2026-11-26-1837",
  );
  for (const name of ["run-x", "propose-", "xpropose-a"]) {
    assert.equal(proposalBranch("settings", name), null, name);
  }
});

test("proposalName maps <prefix>/<rest> to propose-<rest> and refuses other branches", () => {
  assert.equal(
    proposalName("worktreeinclude", "worktreeinclude/2026-12-01-0940"),
    "propose-2026-12-01-0940",
  );
  for (const branch of [
    "worktreeinclude/",
    "worktreeincludex/a",
    "settings/a",
    "worktreeinclude",
  ]) {
    assert.equal(proposalName("worktreeinclude", branch), null, branch);
  }
  for (const name of ["propose-2026-12-01-0940", "propose-2026-12-01-0940-2"]) {
    const branch = proposalBranch("worktreeinclude", name);
    assert.notEqual(branch, null);
    assert.equal(proposalName("worktreeinclude", branch ?? ""), name);
  }
});
