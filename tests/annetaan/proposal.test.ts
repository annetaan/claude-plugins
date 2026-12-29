import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newestProposal,
  type OpenPull,
  proposalBranch,
} from "../../plugins/annetaan/skills/settings/scripts/pure/proposal.ts";

const pull = (number: number, headRefName: string): OpenPull =>
  Object.freeze({ number, url: `https://github.com/o/r/pull/${number}`, headRefName });

test("newestProposal keeps <prefix>/* and takes the highest number", () => {
  const prs = Object.freeze([
    pull(3, "settings/a"),
    pull(5, "settings/b"),
    pull(9, "settings-2026-01-01-0000"),
    pull(7, "notes/c"),
    pull(8, "settingsx/d"),
  ]);
  const before = JSON.stringify(prs);
  assert.deepEqual(newestProposal("settings", prs), {
    number: 5,
    url: "https://github.com/o/r/pull/5",
  });
  assert.deepEqual(newestProposal("notes", prs), {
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
  assert.equal(proposalBranch("notes", "propose-2026-11-26-1837"), "notes/2026-11-26-1837");
  for (const name of ["run-x", "propose-", "xpropose-a"]) {
    assert.equal(proposalBranch("settings", name), null, name);
  }
});
