import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  callsPath,
  fakes,
  statePath,
  type Call,
  type FakeIssue,
  type FakePull,
  type FakeState,
} from "./explain-fakes.ts";
import { fakeCommands } from "../helpers/fake-commands.ts";
import { withFigures } from "../../plugins/annetaan/scripts/pure/figures.ts";
import { framedPage } from "../../plugins/annetaan/scripts/pure/page.ts";
import { gitEnvironment, temporaryDirectory, type Env } from "../helpers/git-repository.ts";

const script = join(
  import.meta.dirname,
  "../../plugins/annetaan/skills/explain-decision/scripts/explain.sh",
);

const tmp = temporaryDirectory("add-image");
const work = join(tmp, "work");
mkdirSync(work);

const commands = fakeCommands(
  tmp,
  join(import.meta.dirname, "explain-fakes.ts"),
  Object.keys(fakes),
);

const env: Env = {
  ...gitEnvironment(tmp),
  ANNETAAN_CHROME: join(tmp, "bin/chrome"),
  ...commands.inProcess,
};

const usual: FakeState = {
  ac: null,
  source: "",
  gh: "2.101.0",
  auth: true,
  repo: true,
  heights: [],
  chromeExit: 0,
  cuts: "nothing",
  issues: [],
  pulls: [],
  sources: [],
  nextComment: 900,
  down: "nothing",
};

const setup = (more: Partial<FakeState>): void => {
  writeFileSync(statePath(tmp), JSON.stringify({ ...usual, ...more }));
  writeFileSync(callsPath(tmp), "");
};

const state = (): FakeState => JSON.parse(readFileSync(statePath(tmp), "utf8")) as FakeState;

const calls = (): readonly Call[] =>
  readFileSync(callsPath(tmp), "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Call);

const edits = (): readonly string[] =>
  calls()
    .filter(({ name, args }) => name === "gh" && args[1] === "edit")
    .map(({ args }) => args.join(" "));

const drawings = (): readonly Call[] => calls().filter(({ name }) => name === "chrome");

const ran = (args: readonly string[], from: Env = env) =>
  spawnSync(script, ["add-image", ...args], {
    cwd: work,
    env: from,
    encoding: "utf8",
    timeout: 60_000,
  });

const printed = (
  args: readonly string[] = [],
  from: Env = env,
): Readonly<Record<string, unknown>> => {
  const result = ran(args, from);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Readonly<Record<string, unknown>>;
};

const HTML = "<p>前 & 後</p>\n";

const block = (name: string, number: number): string =>
  withFigures(
    [`![The ${name}](./figures/${name}.html)`],
    [{ name, alt: `The ${name}`, html: HTML, why: "no browser" }],
    number,
  ).join("\n");

const bodyOf = (number: number, names: readonly string[]): string =>
  `Before\n\n${names.map((name) => `${block(name, number)}\n\n`).join("")}After\n`;

const filledOf = (names: readonly string[]): string =>
  `Before\n\n${names.map((name) => `![The ${name}](https://github.com/user-attachments/assets/1)\n\n`).join("")}After\n`;

const issue = (number: number, names: readonly string[]): FakeIssue => ({
  number,
  title: `Title ${number}`,
  url: `https://github.com/o/r/issues/${number}`,
  state: "OPEN",
  body: bodyOf(number, names),
  comments: [],
});

const pull = (number: number, names: readonly string[]): FakePull => ({
  number,
  title: `Title ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state: "MERGED",
  body: bodyOf(number, names),
  closes: [],
});

const entry = ({ number, title, url }: Omit<FakeIssue, "comments">, figure: string) => ({
  number,
  title,
  url,
  figure: `The ${figure}`,
});

const NOTHING = { status: "ok", added: [], failed: [] };

test("add-image fills every block of every open decision issue, lowest number first, and a second run does nothing", () => {
  const nine = issue(9, ["one", "two"]);
  const four = issue(4, ["one"]);
  setup({ issues: [nine, issue(5, []), four] });
  assert.deepEqual(printed(), {
    status: "ok",
    added: [entry(four, "one"), entry(nine, "one"), entry(nine, "two")],
    failed: [],
  });
  assert.deepEqual(
    state().issues.map(({ body }) => body),
    [filledOf(["one", "two"]), filledOf([]), filledOf(["one"])],
  );
  assert.deepEqual(edits(), [
    `issue edit ${four.url} --body-file - --attach ./figures/one.png`,
    `issue edit ${nine.url} --body-file - --attach ./figures/one.png`,
    `issue edit ${nine.url} --body-file - --attach ./figures/two.png`,
  ]);
  writeFileSync(callsPath(tmp), "");
  assert.deepEqual(printed(), NOTHING);
  assert.deepEqual([edits(), drawings()], [[], []]);
});

test("add-image #<n> fills a merged pull request through gh pr edit and an issue with any state through gh issue edit", () => {
  const seven = pull(7, ["one"]);
  const closed: FakeIssue = { ...issue(3, ["one"]), state: "CLOSED" };
  setup({ issues: [issue(4, ["one"])], pulls: [seven], sources: [closed] });
  assert.deepEqual(printed(["#7"]), { ...NOTHING, added: [entry(seven, "one")] });
  assert.deepEqual(printed(["#3"]), { ...NOTHING, added: [entry(closed, "one")] });
  assert.deepEqual(edits(), [
    `pr edit ${seven.url} --body-file - --attach ./figures/one.png`,
    `issue edit ${closed.url} --body-file - --attach ./figures/one.png`,
  ]);
  assert.equal(state().pulls[0]?.body, filledOf(["one"]));
  assert.equal(state().sources[0]?.body, filledOf(["one"]));
  assert.equal(state().issues[0]?.body, bodyOf(4, ["one"]));
});

test("a failed upload fails that figure alone, leaves its block as it was, and the next run fills it", () => {
  const four = issue(4, ["one", "two"]);
  setup({ issues: [four], refusedUploads: ["./figures/one.png"] });
  const first = ran([]);
  assert.deepEqual(JSON.parse(first.stdout), {
    status: "ok",
    added: [entry(four, "two")],
    failed: [{ ...entry(four, "one"), why: "failed to upload ./figures/one.png" }],
  });
  assert.deepEqual(first.stderr.trim().split("\n"), [
    "#4 The one: failed: failed to upload ./figures/one.png",
    "#4 The two: added",
  ]);
  assert.equal(
    state().issues[0]?.body,
    bodyOf(4, ["one", "two"]).replace(
      block("two", 4),
      "![The two](https://github.com/user-attachments/assets/1)",
    ),
  );
  setup({ issues: state().issues });
  assert.deepEqual(printed(), { ...NOTHING, added: [entry(four, "one")] });
  assert.equal(state().issues[0]?.body, filledOf(["one", "two"]));
});

test("text edited while a figure is drawn stays, and a block that went away meanwhile causes no edit", () => {
  const four = issue(4, ["one"]);
  setup({ issues: [four], editedMeanwhile: { url: four.url, from: "After", to: "Edited" } });
  assert.deepEqual(printed(), { ...NOTHING, added: [entry(four, "one")] });
  assert.equal(state().issues[0]?.body, filledOf(["one"]).replace("After", "Edited"));
  setup({
    issues: [four],
    editedMeanwhile: { url: four.url, from: block("one", 4), to: "a picture" },
  });
  assert.deepEqual(printed(), NOTHING);
  assert.equal(drawings().length, 2);
  assert.deepEqual(edits(), []);
});

test("an edit that reports no error and leaves the block in the body fails its figure", () => {
  const four = issue(4, ["one"]);
  setup({ issues: [four], dropsEdits: true });
  const why = `gh reported no error, but ${four.url} does not show the picture`;
  assert.deepEqual(printed(), { ...NOTHING, failed: [{ ...entry(four, "one"), why }] });
  assert.equal(edits().length, 1);
});

test("a damaged block or a page that cannot be drawn fails its figure with no edit, and the others go on", () => {
  const four = issue(4, ["one", "two"]);
  const damaged: FakeIssue = {
    ...four,
    body: four.body.replace(/(one gzip\+base64\n).*/u, "$1damaged"),
  };
  setup({ issues: [damaged] });
  assert.deepEqual(printed(), {
    status: "ok",
    added: [entry(four, "two")],
    failed: [{ ...entry(four, "one"), why: "its hidden HTML is damaged, empty or too long" }],
  });
  setup({ issues: [four], heights: ["8001"] });
  assert.deepEqual(printed(), {
    status: "ok",
    added: [entry(four, "two")],
    failed: [
      {
        ...entry(four, "one"),
        why: "the page is 8001 pixels tall, and an image holds at most 8000",
      },
    ],
  });
  assert.equal(edits().length, 1);
});

test("add-image calls no pmset, on a machine where pmset would stop check, and the browser gets no network and a frame that runs no script", () => {
  setup({ issues: [issue(4, ["one"])] });
  assert.equal((printed()["added"] as readonly unknown[]).length, 1);
  assert.deepEqual(
    calls().filter(({ name }) => name !== "gh" && name !== "chrome"),
    [],
  );
  assert.equal(drawings().length, 2);
  for (const { args } of drawings()) {
    assert.ok(args.includes("--host-resolver-rules=MAP * ~NOTFOUND"), args.join(" "));
    const page = Buffer.from(args.at(-1)?.split("base64,")[1] ?? "", "base64").toString("utf8");
    const height = Number(/ height="([0-9]+)"/u.exec(page)?.[1]);
    assert.equal(page, framedPage(HTML, height));
    assert.ok(page.includes('<iframe sandbox="allow-same-origin" '), page);
  }
});

test("add-image stops with the reason of the first check that fails", () => {
  const missing = { ...env, ANNETAAN_CHROME: join(tmp, "no-chrome") };
  const cases: readonly (readonly [string, Partial<FakeState>, Env])[] = [
    ["gh", { gh: "2.98.0", auth: false, repo: false }, missing],
    ["gh-auth", { auth: false, repo: false }, missing],
    ["repo", { repo: false }, missing],
    ["chrome", {}, missing],
    ["issue", {}, env],
  ];
  for (const [reason, more, from] of cases) {
    setup({ issues: [issue(4, ["one"])], ...more });
    const got = printed(["#6"], from);
    assert.deepEqual([got["status"], got["reason"]], ["stop", reason]);
    if (reason === "issue") {
      assert.equal(got["message"], "#6 cannot be read: no issue 6");
    }
    assert.deepEqual([edits(), drawings()], [[], []]);
  }
});

test("any other word, or a second one, is a usage error with no call", () => {
  setup({});
  for (const args of [["5"], ["all"], ["#0"], ["#1", "#2"]]) {
    const result = ran(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: explain\.sh add-image \[#<n>\]\n/u);
  }
  assert.deepEqual(calls(), []);
});
