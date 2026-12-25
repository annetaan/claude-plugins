import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  begun,
  evidenceFile,
  flowJson,
  git,
  gives,
  passes,
  read,
  setup,
  FROM_ISSUE,
  write,
  wt,
} from "./flow-fixtures.ts";

const before = (): void => {
  setup();
  write(
    join(wt, "guide.md"),
    "# Guide\n\n## Old step\n\nRun `flow.sh old-cmd` with `kept`.\n\n## Same\n",
  );
  write(
    join(wt, "docs/other.md"),
    "See **Old step** in `guide.md`; run `flow.sh\nold-cmd` and `kept`.\n",
  );
  write(join(wt, "tool.sh"), "old-cmd) ;;\nkept) ;;\n");
  git(wt, "add", "-A");
  git(wt, "commit", "-q", "-m", "docs");
};

const change = (): void => {
  write(join(wt, "guide.md"), "# Guide\n\n## New step\n\nRun `flow.sh new-cmd`.\n\n## Same\n");
};

const HITS = [
  {
    name: "Old step",
    path: "docs/other.md",
    line: 1,
    text: "See **Old step** in `guide.md`; run `flow.sh",
  },
  {
    name: "flow.sh old-cmd",
    path: "docs/other.md",
    line: 1,
    text: "See **Old step** in `guide.md`; run `flow.sh old-cmd` and `kept`.",
  },
];

test("mentions finds the md lines that still name what the run's diff removed", () => {
  before();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  change();
  const d = flowJson("mentions", wt);
  assert.deepEqual(d, {
    status: "ok",
    names: ["Old step", "flow.sh old-cmd"],
    hits: HITS,
    file: join(workdir, "mentions.json"),
  });
  assert.deepEqual(JSON.parse(read(d.file)), HITS);
});

test("mentions with nothing removed finds nothing", () => {
  before();
  begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const d = flowJson("mentions", wt);
  assert.deepEqual([d.names, d.hits], [[], []]);
});

test("mentions stops without a run", () => {
  before();
  assert.equal(flowJson("mentions", wt).reason, "no-run");
});

test("an evidence file judges each path and name mentions found", () => {
  before();
  const workdir = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const evidence = join(workdir, "review/task-1-evidence.md");
  evidenceFile(evidence);
  passes(evidence, "evidence");
  change();
  flowJson("mentions", wt);
  assert.ok(existsSync(join(workdir, "mentions.json")));
  const [reason] = gives(evidence, ["mentions"]);
  assert.match(reason?.fix ?? "", /## Mentions/u);
  appendFileSync(
    evidence,
    "\n## Mentions\n\n- `docs/other.md` `Old step`: fixed: points at **New step**\n",
  );
  gives(evidence, ["mentions"]);
  appendFileSync(evidence, "- `docs/other.md` `flow.sh old-cmd`: unchanged\n");
  gives(evidence, ["mentions"]);
  write(
    evidence,
    read(evidence).replace(
      "`flow.sh old-cmd`: unchanged\n",
      "`flow.sh old-cmd`: unchanged: it names the command the old release keeps\n",
    ),
  );
  passes(evidence, "evidence");
});

test("mentions reads no line inside a code fence as a heading", () => {
  before();
  write(join(wt, "setup.md"), "# Setup\n\n```sh\n# install the deps\npnpm install\n```\n");
  write(join(wt, "notes.md"), "Do not install the deps twice.\n");
  git(wt, "add", "-A");
  git(wt, "commit", "-q", "-m", "setup");
  begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  write(join(wt, "setup.md"), "# Setup\n\n```sh\npnpm install\n```\n");
  const d = flowJson("mentions", wt);
  assert.deepEqual([d.names, d.hits], [[], []]);
});
