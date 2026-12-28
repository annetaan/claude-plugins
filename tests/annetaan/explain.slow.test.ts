import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  callsPath,
  fakes,
  statePath,
  titleIn,
  type Call,
  type FakeComment,
  type FakeIssue,
  type FakePull,
  type FakeState,
} from "./explain-fakes.ts";
import { fakeCommands } from "../helpers/fake-commands.ts";
import { EXPLANATION } from "../../plugins/annetaan/scripts/pure/comment-markers.ts";
import { decisionBody } from "../../plugins/annetaan/scripts/pure/decisions-file.ts";
import { EXPLANATION_VERSION } from "../../plugins/annetaan/skills/explain-decision/scripts/pure/instructions.ts";
import {
  gitEnvironment,
  gitWith,
  temporaryDirectory,
  type Env,
} from "../helpers/git-repository.ts";

const root = join(import.meta.dirname, "../..");
const script = join(root, "plugins/annetaan/skills/explain-decision/scripts/explain.sh");

const tmp = temporaryDirectory("explain");
const work = join(tmp, "work");
const origin = join(tmp, "origin.git");
const stateFile = statePath(tmp);
const callsFile = callsPath(tmp);

const commands = fakeCommands(
  tmp,
  join(import.meta.dirname, "explain-fakes.ts"),
  Object.keys(fakes),
);

const remark: FakeComment = {
  body: "a private remark",
  url: "https://github.com/o/r/issues/5#issuecomment-1",
  viewerDidAuthor: false,
};

const decision = (number: number, title = `Title ${number}`): FakeIssue => ({
  number,
  title,
  url: `https://github.com/o/r/issues/${number}`,
  state: "OPEN",
  body: `Body ${number}`,
  comments: [],
});

const madeIn = (pull: number, issue: FakeIssue): FakeIssue => ({
  ...issue,
  body: `${issue.body}\n\n## Where it landed\n\nPull request: #${pull}\n\n- \`a.ts\``,
});

const pull = (number: number, closes: FakePull["closes"]): FakePull => ({
  number,
  title: `Pull ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state: "MERGED",
  body: `What ${number} does`,
  closes,
});

const source = (number: number): FakeIssue => ({
  ...decision(number, `Source ${number}`),
  state: "CLOSED",
  comments: [remark],
});

const usual: FakeState = {
  ac: 0,
  source: "AC Power",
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
  writeFileSync(stateFile, JSON.stringify({ ...usual, ...more }));
  writeFileSync(callsFile, "");
};

const calls = (): readonly Call[] =>
  readFileSync(callsFile, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Call);

const base: Env = {
  ...gitEnvironment(tmp),
  GIT_CONFIG_GLOBAL: "/dev/null",
  ANNETAAN_CHROME: join(tmp, "bin/chrome"),
};
const env: Env = { ...base, ...commands.inProcess };
const executables: Env = { ...base, ...commands.asExecutables };

const { git } = gitWith(base);

const COMMITTED = {
  "repository/.gitattributes": "docs export-ignore\n",
  "repository/a.ts": "committed\n",
  "repository/docs/design.md": "# Design\n",
  "repository/link": "/etc/hosts",
};

git(tmp, "init", "-q", "--bare", "-b", "main", origin);
git(tmp, "init", "-q", "-b", "main", work);
mkdirSync(join(work, "docs"));
writeFileSync(join(work, ".gitattributes"), COMMITTED["repository/.gitattributes"]);
writeFileSync(join(work, "a.ts"), COMMITTED["repository/a.ts"]);
writeFileSync(join(work, "docs/design.md"), COMMITTED["repository/docs/design.md"]);
symlinkSync(COMMITTED["repository/link"], join(work, "link"));
git(work, "add", ".");
git(work, "commit", "-q", "-m", "init");
git(work, "remote", "add", "origin", origin);
git(work, "push", "-q", "origin", "main");
git(work, "checkout", "-q", "-b", "topic");
writeFileSync(join(work, "local.ts"), "committed on another branch\n");
git(work, "add", "local.ts");
git(work, "commit", "-q", "-m", "local");
writeFileSync(join(work, "a.ts"), "uncommitted\n");
writeFileSync(join(work, "staged.ts"), "staged\n");
git(work, "add", "staged.ts");
writeFileSync(join(work, "new.ts"), "untracked\n");

const ran = (args: readonly string[], from: Env = env, where = work) =>
  spawnSync(script, args, {
    cwd: where,
    env: from,
    encoding: "utf8",
    timeout: 60_000,
  });

const printed = (args: readonly string[], from: Env = env): Readonly<Record<string, unknown>> => {
  const result = ran(args, from);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Readonly<Record<string, unknown>>;
};

const numbers = (got: Readonly<Record<string, unknown>>): readonly number[] =>
  (got["explained"] as readonly FakeIssue[]).map((issue) => issue.number);

const step = (call: Call): string | null => {
  const said = call.args.join(" ");
  if (call.name === "claude" && said.includes("sonnet")) {
    return titleIn(call.files);
  }
  if (call.name !== "gh") {
    return null;
  }
  if (call.args[2] === "DELETE") {
    return `delete ${call.args[3]?.split("/").at(-1)}`;
  }
  return call.args[1] === "comment" ? `post ${call.args[2]}` : null;
};

const steps = (): readonly string[] => calls().flatMap((call) => step(call) ?? []);

test("check gives the count, the sleep value and the power source", () => {
  setup({ ac: 1, source: "Battery Power", issues: [decision(2), decision(1)] });
  assert.deepEqual(printed(["check"]), {
    status: "ready",
    left: 2,
    outdated: 0,
    leftover: 0,
    sleep: 1,
    power: "battery",
  });
  setup({});
  assert.deepEqual(printed(["check"]), {
    status: "none",
    left: 0,
    outdated: 0,
    leftover: 0,
    sleep: 0,
    power: "ac",
  });
});

test("check stops with the reason of the first check that fails", () => {
  const missing = { ...env, ANNETAAN_CHROME: join(tmp, "no-chrome") };
  const cases: readonly (readonly [string, Partial<FakeState>])[] = [
    ["macos", { ac: null, gh: "2.98.0", auth: false, repo: false }],
    ["gh", { gh: "2.98.0", auth: false, repo: false }],
    ["gh-auth", { auth: false, repo: false }],
    ["repo", { repo: false }],
    ["chrome", {}],
  ];
  for (const [reason, state] of cases) {
    setup(state);
    const got = printed(["check"], missing);
    assert.deepEqual([got["status"], got["reason"]], ["stop", reason]);
  }
});

test("run refuses while the Mac sleeps on AC power and issues are left", () => {
  setup({ ac: 1, issues: [decision(1)] });
  const got = printed(["run"]);
  assert.deepEqual([got["status"], got["reason"]], ["stop", "sleep"]);
  assert.deepEqual(steps(), []);
});

test("run explains the issues in order, reads no usage, and closes none", () => {
  setup({ issues: [decision(12, "risky move"), decision(4)] });
  assert.deepEqual(printed(["run"], executables), {
    status: "ok",
    explained: [
      {
        number: 4,
        title: "Title 4",
        url: "https://github.com/o/r/issues/4",
        choice: "Chosen in Title 4",
        alternative: "Instead of Title 4",
        replaced: false,
      },
      {
        number: 12,
        title: "risky move",
        url: "https://github.com/o/r/issues/12",
        choice: "Chosen in risky move",
        alternative: "Instead of risky move",
        replaced: false,
      },
    ],
    failed: [],
    deleted: 0,
    undeleted: [],
  });
  assert.deepEqual(steps(), [
    "Title 4",
    "post https://github.com/o/r/issues/4",
    "risky move",
    "post https://github.com/o/r/issues/12",
  ]);
  const all = calls();
  assert.deepEqual(
    all
      .filter((call) => call.name === "claude")
      .map((call) => (call.args.includes("sonnet") ? "sonnet" : call.args.join(" "))),
    ["sonnet", "sonnet"],
  );
  const post = all.find((call) => call.args[1] === "comment");
  assert.ok(post !== undefined);
  assert.deepEqual(post.args.slice(0, 4), [
    "issue",
    "comment",
    "https://github.com/o/r/issues/4",
    "--body-file",
  ]);
  assert.deepEqual(post.args.slice(5), [
    "--attach",
    "./explanation.png#Picture explanation of issue 4",
  ]);
  const written = all.find((call) => call.args.includes("sonnet"));
  assert.equal(written?.memoryOff, "1");
  assert.equal(written?.cwd, post.cwd);
  assert.equal(written?.args[written.args.indexOf("--tools") + 1], "Read,Glob,Grep,Write");
  assert.equal(written?.args[written.args.indexOf("--max-budget-usd") + 1], "2");
  for (const call of all.filter((one) => one.args.includes("-p"))) {
    assert.notEqual(call.cwd, work);
    assert.equal(call.args[call.args.indexOf("--setting-sources") + 1], "");
  }
  assert.ok(!all.some((call) => call.name === "gh" && call.args.includes("close")));
});

const sessionFiles = (): Readonly<Record<string, string>> =>
  calls().find((call) => call.name === "claude")?.files ?? {};

const decisionFile = (issue: FakeIssue): string =>
  `# #${issue.number} ${issue.title}\n\n${issue.url}\nState: OPEN\n\n${issue.body}\n`;

const failures = (): readonly string[] =>
  (printed(["run"])["failed"] as readonly { readonly message: string }[]).map(
    ({ message }) => message,
  );

test("the session gets the committed files of origin's default branch and the three kinds of material", () => {
  const issue = {
    ...madeIn(6, decision(7)),
    comments: [remark],
  };
  setup({
    issues: [issue],
    pulls: [pull(6, [{ repository: "o/r", number: 5 }])],
    sources: [source(5)],
  });
  assert.equal(printed(["check"])["left"], 1);
  const before = git(work, "status", "--short");
  assert.deepEqual(numbers(printed(["run"])), [7]);
  assert.equal(git(work, "status", "--short"), before);
  assert.equal(before, " M a.ts\nA  staged.ts\n?? new.ts\n");
  assert.deepEqual(sessionFiles(), {
    ...COMMITTED,
    "material/decision-issue.md": decisionFile(issue),
    "material/pull-request.md":
      "# #6 Pull 6\n\nhttps://github.com/o/r/pull/6\nState: MERGED\n\nWhat 6 does\n",
    "material/source-issue-5.md":
      "# #5 Source 5\n\nhttps://github.com/o/r/issues/5\nState: CLOSED\n\nBody 5\n",
  });
});

test("an issue in the seven parts of decisions.md reaches the session whole, with its pull request", () => {
  const entry = {
    title: "Session store: keep sessions in Redis",
    area: "infrastructure",
    parts: { Background: ["A deploy signs everyone out."], "Where it landed": ["- `a.ts`"] },
  };
  const issue = { ...decision(7, entry.title), body: decisionBody(entry, 6) };
  setup({ issues: [issue], pulls: [pull(6, [])] });
  assert.deepEqual(numbers(printed(["run"])), [7]);
  assert.equal(sessionFiles()["material/decision-issue.md"], decisionFile(issue));
  assert.match(sessionFiles()["material/pull-request.md"] ?? "", /^# #6 Pull 6\n/u);
});

test("a committed symlink is a plain file, and a file marked export-ignore is there", () => {
  setup({ issues: [decision(1)] });
  printed(["run"]);
  assert.equal(sessionFiles()["repository/link"], "/etc/hosts");
  assert.equal(sessionFiles()["repository/docs/design.md"], "# Design\n");
});

test("no filter, attribute or line end setting of the clone changes a file of the commit", () => {
  setup({ issues: [decision(1)] });
  const filtered = join(tmp, "filtered");
  const filteredOrigin = join(tmp, "filtered.git");
  git(tmp, "init", "-q", "--bare", "-b", "main", filteredOrigin);
  git(tmp, "init", "-q", "-b", "main", filtered);
  git(filtered, "remote", "add", "origin", filteredOrigin);
  writeFileSync(
    join(filtered, ".gitattributes"),
    "secret.env filter=my.crypt\nid.txt ident\ncrlf.txt text eol=crlf\n",
  );
  const committed = {
    "secret.env": "qmbjoufyu\n",
    "listed.env": "qmbjoufyu\n",
    "id.txt": "$Id$\n",
    "crlf.txt": "one\ntwo\n",
    "plain.txt": "one\ntwo\n",
  };
  for (const [name, text] of Object.entries(committed)) {
    writeFileSync(join(filtered, name), text);
  }
  git(filtered, "add", ".");
  git(filtered, "commit", "-q", "-m", "init");
  git(filtered, "push", "-q", "origin", "main");
  git(filtered, "config", "filter.my.crypt.smudge", "tr b-za a-z");
  git(filtered, "config", "filter.my.crypt.required", "true");
  git(filtered, "config", "filter.long.process", "false");
  git(filtered, "config", "filter.long.required", "true");
  git(filtered, "config", "core.autocrlf", "true");
  mkdirSync(join(filtered, ".git/info"), { recursive: true });
  writeFileSync(
    join(filtered, ".git/info/attributes"),
    "listed.env filter=my.crypt\nplain.txt filter=long\n",
  );
  assert.equal(ran(["run"], env, filtered).status, 0);
  const files = sessionFiles();
  for (const [name, text] of Object.entries(committed)) {
    assert.equal(files[`repository/${name}`], text, name);
  }
});

test("a repository with two paths that differ only in case is explained", () => {
  setup({ issues: [decision(1)] });
  const cased = join(tmp, "cased");
  const casedOrigin = join(tmp, "cased.git");
  git(tmp, "init", "-q", "--bare", "-b", "main", casedOrigin);
  git(tmp, "init", "-q", "-b", "main", cased);
  git(cased, "remote", "add", "origin", casedOrigin);
  writeFileSync(join(cased, "text"), "x\n");
  const blob = git(cased, "hash-object", "-w", "text").trim();
  for (const path of ["README.md", "readme.md", "docs", "Docs/a.md"]) {
    git(
      cased,
      "-c",
      "core.ignorecase=false",
      "update-index",
      "--add",
      "--cacheinfo",
      `100644,${blob},${path}`,
    );
  }
  git(cased, "commit", "-q", "-m", "init");
  git(cased, "push", "-q", "origin", "main");
  assert.deepEqual(numbers(JSON.parse(ran(["run"], env, cased).stdout)), [1]);
  assert.match(Object.keys(sessionFiles()).join(" "), /repository\/readme\.md/iu);
});

test("each issue gets the files origin's default branch holds at that time, from any directory of the clone", () => {
  setup({ issues: [decision(1)] });
  const next = join(tmp, "next");
  git(tmp, "clone", "-q", origin, next);
  const first = git(next, "rev-parse", "HEAD").trim();
  writeFileSync(join(next, "later.ts"), "pushed later\n");
  git(next, "add", "later.ts");
  git(next, "commit", "-q", "-m", "later");
  git(next, "push", "-q", "origin", "main");
  assert.equal(ran(["run"], env, join(work, "docs")).status, 0);
  assert.equal(sessionFiles()["repository/later.ts"], "pushed later\n");
  assert.equal(sessionFiles()["repository/a.ts"], "committed\n");
  git(next, "push", "-q", "--force", "origin", `${first}:main`);
});

test("an issue that names no pull request, or a number that is none, is explained without one", () => {
  for (const issue of [decision(1), madeIn(404, decision(1))]) {
    setup({ issues: [issue] });
    assert.deepEqual(numbers(printed(["run"])), [1]);
    assert.deepEqual(sessionFiles(), {
      ...COMMITTED,
      "material/decision-issue.md": decisionFile(issue),
    });
  }
});

test("a pull request that closes nothing gives no source issue", () => {
  setup({ issues: [madeIn(6, decision(1))], pulls: [pull(6, [])] });
  assert.deepEqual(numbers(printed(["run"])), [1]);
  assert.deepEqual(
    Object.keys(sessionFiles())
      .filter((path) => path.startsWith("material/"))
      .toSorted(),
    ["material/decision-issue.md", "material/pull-request.md"],
  );
});

test("a source issue of another repository is neither read nor named", () => {
  setup({
    issues: [madeIn(6, decision(1))],
    pulls: [
      pull(6, [
        { repository: "o/secret", number: 8 },
        { repository: "other/r", number: 9 },
      ]),
    ],
  });
  assert.deepEqual(numbers(printed(["run"])), [1]);
  const all = calls();
  assert.ok(
    !all.some((call) => call.name === "gh" && call.args.join(" ").startsWith("issue view")),
  );
  const session = all.find((call) => call.name === "claude");
  assert.doesNotMatch(
    JSON.stringify([session?.input, session?.files]),
    /secret|other\/r|source-issue-/u,
  );
});

test("material that cannot be read fails the issue and posts nothing", () => {
  const issues = [madeIn(6, decision(1))];
  const pulls = [pull(6, [{ repository: "o/r", number: 5 }])];
  for (const down of ["pr view", "issue view"] as const) {
    setup({ issues, pulls, sources: [source(5)], down });
    const messages = failures();
    assert.equal(messages.length, 1, down);
    assert.match(messages[0] ?? "", /error connecting to api\.github\.com/u, down);
    assert.deepEqual(steps(), [], down);
  }
  setup({ issues, pulls, sources: [source(5)] });
  git(work, "remote", "set-url", "origin", join(tmp, "gone.git"));
  const messages = failures();
  git(work, "remote", "set-url", "origin", origin);
  assert.equal(messages.length, 1);
  assert.match(messages[0] ?? "", /origin's default branch/u);
  assert.deepEqual(steps(), []);
});

test("the page is measured once and drawn at that height, from a URL that can read no file", () => {
  setup({ issues: [decision(1)] });
  printed(["run"]);
  const chromes = calls().filter((call) => call.name === "chrome");
  assert.equal(chromes.length, 2);
  const [measure, shot] = chromes;
  assert.ok(measure?.args.includes("--dump-dom"));
  assert.ok(shot?.args.some((arg) => arg.startsWith("--screenshot=")));
  assert.ok(shot?.args.includes("--window-size=480,900"));
  for (const call of [measure, shot]) {
    assert.ok(call?.args.includes("--host-resolver-rules=MAP * ~NOTFOUND"));
    const url = /^data:text\/html;charset=utf-8;base64,(.+)$/u.exec(call?.args.at(-1) ?? "");
    const page = Buffer.from(url?.[1] ?? "", "base64").toString("utf8");
    assert.match(page, /^<!DOCTYPE html>.*<iframe [^>]*srcdoc="/su);
  }
});

test("a Chrome that ends badly after its whole output fails no issue", () => {
  setup({ issues: [decision(1)], chromeExit: 2 });
  assert.deepEqual(printed(["run"])["failed"], []);
  assert.ok(steps().some((one) => one.startsWith("post")));
});

test("cut off or missing output of Chrome fails the issue, whatever Chrome exits with", () => {
  for (const chromeExit of [0, 2]) {
    for (const cuts of ["dom", "image", "no image"] as const) {
      setup({ issues: [decision(1)], chromeExit, cuts });
      const [failed] = printed(["run"])["failed"] as readonly { readonly message: string }[];
      assert.match(
        failed?.message ?? "",
        /the browser (?:printed|wrote) no whole/u,
        `${cuts}, exit ${chromeExit}`,
      );
      assert.ok(!steps().some((one) => one.startsWith("post")));
    }
  }
});

const callsOf = (name: string): readonly Call[] => calls().filter((call) => call.name === name);

const drawnSizes = (): readonly (string | undefined)[] =>
  callsOf("chrome")
    .filter((call) => call.args.some((arg) => arg.startsWith("--screenshot=")))
    .map((call) => call.args.find((arg) => arg.startsWith("--window-size=")));

test("a page that is not measurable fails the issue after one session and is posted nowhere", () => {
  for (const height of ["NaN", "0"]) {
    setup({ issues: [decision(1)], heights: [height] });
    assert.deepEqual(failures(), ["the page has no measurable height"], height);
    assert.deepEqual(steps(), ["Title 1"], height);
    assert.deepEqual(drawnSizes(), [], height);
  }
});

test("a too tall page that fits after one or two shortenings is posted with the answer of the last session", () => {
  for (const tall of [["9120"], ["9120", "8001"]]) {
    setup({ issues: [decision(1)], heights: [...tall, "7000"] });
    const got = printed(["run"]);
    const shorter = tall.map(() => ", shorter").join("");
    assert.deepEqual(got["failed"], []);
    assert.deepEqual(got["explained"], [
      {
        number: 1,
        title: "Title 1",
        url: "https://github.com/o/r/issues/1",
        choice: `Chosen in Title 1${shorter}`,
        alternative: `Instead of Title 1${shorter}`,
        replaced: false,
      },
    ]);
    const [first, ...shortenings] = callsOf("claude");
    assert.equal(first?.files["explanation.html"], undefined);
    assert.equal(shortenings.length, tall.length);
    for (const [n, session] of shortenings.entries()) {
      assert.ok(session.input.includes(`It is ${tall[n]} pixels tall`), session.input);
      assert.equal(session.cwd, first?.cwd);
      assert.equal(
        session.files["explanation.html"],
        `<!DOCTYPE html><title>t</title><p>Title 1${", shorter".repeat(n)}`,
      );
      assert.deepEqual(session.args, first?.args);
    }
    assert.deepEqual(drawnSizes(), ["--window-size=480,7000"]);
    assert.equal(steps().filter((one) => one.startsWith("post")).length, 1);
    const [posted] = (JSON.parse(readFileSync(stateFile, "utf8")) as FakeState).issues;
    assert.ok(
      posted?.comments[0]?.body.startsWith(
        `${EXPLANATION} Chosen in Title 1${shorter}\n\nInstead of Title 1${shorter}\n\n![`,
      ),
    );
  }
});

test("a page that never fits fails its issue after two shortenings, the run goes on, and a second run starts again", () => {
  setup({ issues: [decision(1), decision(2)], heights: ["9120", "8500", "8001", "900"] });
  const got = printed(["run"]);
  assert.deepEqual(numbers(got), [2]);
  assert.deepEqual(got["failed"], [
    {
      number: 1,
      title: "Title 1",
      url: "https://github.com/o/r/issues/1",
      message:
        "the page is still 8001 pixels tall after 2 shortenings, and an image holds at most 8000",
    },
  ]);
  assert.deepEqual(steps(), [
    "Title 1",
    "Title 1",
    "Title 1",
    "Title 2",
    "post https://github.com/o/r/issues/2",
  ]);
  assert.deepEqual(drawnSizes(), ["--window-size=480,900"]);
  writeFileSync(callsFile, "");
  assert.deepEqual(numbers(printed(["run"])), [1]);
  assert.equal(callsOf("claude")[0]?.files["explanation.html"], undefined);
  assert.deepEqual(steps(), ["Title 1", "post https://github.com/o/r/issues/1"]);
});

test("Chrome keeps its files outside the directory the sessions work in", () => {
  setup({ issues: [decision(1)], heights: ["9120", "900"] });
  printed(["run"]);
  const sessions = callsOf("claude").map((call) => basename(call.cwd));
  const profiles = callsOf("chrome").map(
    (call) => call.args.find((arg) => arg.startsWith("--user-data-dir=")) ?? "",
  );
  assert.equal(sessions.length, 2);
  assert.equal(profiles.length, 3);
  for (const profile of profiles) {
    assert.match(profile, /explain-decision-/u);
    assert.ok(!sessions.some((session) => profile.split("/").includes(session)), profile);
  }
});

test("a failed issue is reported and not tried again, and a second run skips what was posted", () => {
  setup({ issues: [decision(1, "broken"), decision(2)] });
  const first = printed(["run"]);
  assert.deepEqual(
    (first["explained"] as readonly FakeIssue[]).map((issue) => issue.number),
    [2],
  );
  const [failed, ...others] = first["failed"] as readonly { number: number; message: string }[];
  assert.deepEqual([failed?.number, others.length], [1, 0]);
  assert.match(failed?.message ?? "", /the model is down/u);
  assert.deepEqual(steps(), ["broken", "Title 2", "post https://github.com/o/r/issues/2"]);
  writeFileSync(callsFile, "");
  const second = printed(["run"]);
  assert.deepEqual(second["explained"], []);
  assert.deepEqual(steps(), ["broken"]);
});

test("0 issues are done with no reading and no explanation, whatever the Mac's sleep value", () => {
  setup({ ac: 1 });
  assert.deepEqual(printed(["run"]), {
    status: "ok",
    explained: [],
    failed: [],
    deleted: 0,
    undeleted: [],
  });
  assert.deepEqual(steps(), []);
});

const PRESENT = `annetaan 0.175.0 / explain-decision ${EXPLANATION_VERSION}`;
const OLDER = `annetaan 0.174.0 / explain-decision ${EXPLANATION_VERSION - 1}`;

const explanation = (id: number, last: string | null, viewerDidAuthor = true): FakeComment => ({
  body: `**[explain-decision]** a\n\nb\n\n![x](https://github.com/user-attachments/assets/1)\n${last === null ? "" : `\n${last}\n`}`,
  url: `https://github.com/o/r/issues/1#issuecomment-${id}`,
  viewerDidAuthor,
});

const holding = (number: number, ...comments: readonly FakeComment[]): FakeIssue => ({
  ...decision(number),
  comments,
});

const explainedAlready = (number: number): FakeIssue =>
  holding(number, explanation(number, PRESENT));

const commentsLeft = (): Readonly<Record<string, readonly number[]>> =>
  Object.fromEntries(
    (JSON.parse(readFileSync(stateFile, "utf8")) as FakeState).issues.map(
      ({ number, comments }) => [
        number,
        comments.map(({ url }) => Number(url.slice(url.lastIndexOf("-") + 1))),
      ],
    ),
  );

const change = (more: Partial<FakeState>): void => {
  const state = JSON.parse(readFileSync(stateFile, "utf8")) as FakeState;
  writeFileSync(stateFile, JSON.stringify({ ...state, ...more }));
  writeFileSync(callsFile, "");
};

const replacedIn = (got: Readonly<Record<string, unknown>>): readonly unknown[] =>
  (got["explained"] as readonly { number: number; replaced: boolean }[]).map(
    ({ number, replaced }) => [number, replaced],
  );

test("run explains a new issue, replaces an explanation with no or an older version, and leaves a present one", () => {
  setup({
    issues: [
      decision(1),
      holding(2, explanation(20, null)),
      holding(3, remark, explanation(30, OLDER)),
      explainedAlready(4),
    ],
  });
  const waiting = printed(["check"]);
  assert.deepEqual(
    [waiting["status"], waiting["left"], waiting["outdated"], waiting["leftover"]],
    ["ready", 3, 2, 0],
  );
  const got = printed(["run"]);
  assert.deepEqual(replacedIn(got), [
    [1, false],
    [2, true],
    [3, true],
  ]);
  assert.deepEqual([got["failed"], got["deleted"], got["undeleted"]], [[], 2, []]);
  assert.deepEqual(commentsLeft(), { 1: [900], 2: [901], 3: [1, 902], 4: [4] });
  const { version } = JSON.parse(
    readFileSync(join(root, "plugins/annetaan/.claude-plugin/plugin.json"), "utf8"),
  ) as { readonly version: string };
  const [posted] = (JSON.parse(readFileSync(stateFile, "utf8")) as FakeState).issues;
  assert.ok(
    posted?.comments[0]?.body.endsWith(
      `\n\nannetaan ${version} (working tree) / explain-decision ${EXPLANATION_VERSION}\n`,
    ),
  );
  assert.equal(printed(["check"])["status"], "none");
});

test("an explanation under the marker of another skill is no explanation: the issue waits, is explained, and the comment stays", () => {
  const present = explanation(10, PRESENT);
  const other = { ...present, body: present.body.replace(EXPLANATION, "**[other]**") };
  setup({ issues: [holding(1, other)] });
  const waiting = printed(["check"]);
  assert.deepEqual([waiting["left"], waiting["outdated"], waiting["leftover"]], [1, 0, 0]);
  const got = printed(["run"]);
  assert.deepEqual([replacedIn(got), got["deleted"]], [[[1, false]], 0]);
  assert.deepEqual(commentsLeft(), { 1: [10, 900] });
  assert.equal(printed(["check"])["status"], "none");
});

test("run from a copy in a directory named after its version writes that version alone, and from any other a working tree", () => {
  const annetaan = join(root, "plugins/annetaan");
  const { version } = JSON.parse(
    readFileSync(join(annetaan, ".claude-plugin/plugin.json"), "utf8"),
  ) as { readonly version: string };
  for (const [name, said] of [
    [version, version],
    ["0.0.1", `${version} (working tree)`],
  ] as const) {
    const copy = join(tmp, "cache", name);
    cpSync(annetaan, copy, { recursive: true });
    setup({ issues: [decision(1)] });
    const result = spawnSync(join(copy, "skills/explain-decision/scripts/explain.sh"), ["run"], {
      cwd: work,
      env,
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(result.status, 0, result.stderr);
    const [posted] = (JSON.parse(readFileSync(stateFile, "utf8")) as FakeState).issues;
    const body = posted?.comments[0]?.body ?? "";
    assert.ok(
      body.endsWith(`\n\nannetaan ${said} / explain-decision ${EXPLANATION_VERSION}\n`),
      body,
    );
  }
});

test("an old explanation is deleted only after the new one was posted", () => {
  setup({ issues: [holding(1, explanation(10, OLDER)), holding(2, explanation(20, null))] });
  printed(["run"]);
  assert.deepEqual(steps(), [
    "Title 1",
    "post https://github.com/o/r/issues/1",
    "delete 10",
    "Title 2",
    "post https://github.com/o/r/issues/2",
    "delete 20",
  ]);
});

test("a failed post leaves the old explanation, and a second run replaces it", () => {
  setup({ issues: [holding(1, explanation(10, OLDER))], down: "issue comment" });
  const first = printed(["run"]);
  assert.deepEqual(
    (first["failed"] as readonly FakeIssue[]).map(({ number }) => number),
    [1],
  );
  assert.deepEqual([first["explained"], first["deleted"]], [[], 0]);
  assert.deepEqual(commentsLeft(), { 1: [10] });
  change({ down: "nothing" });
  const second = printed(["run"]);
  assert.deepEqual([replacedIn(second), second["deleted"]], [[[1, true]], 1]);
  assert.deepEqual(commentsLeft(), { 1: [900] });
});

test("a comment that cannot be deleted is tried once and named, and the next run deletes it on a Mac that sleeps", () => {
  setup({
    issues: [holding(1, explanation(10, OLDER)), decision(2)],
    down: "api -X",
  });
  const first = printed(["run"]);
  assert.deepEqual(replacedIn(first), [
    [1, true],
    [2, false],
  ]);
  const [undeleted, ...others] = first["undeleted"] as readonly {
    number: number;
    url: string;
    message: string;
  }[];
  assert.deepEqual(
    [undeleted?.number, undeleted?.url, others.length, first["deleted"]],
    [1, "https://github.com/o/r/issues/1#issuecomment-10", 0, 0],
  );
  assert.match(undeleted?.message ?? "", /error connecting to api\.github\.com/u);
  assert.equal(steps().filter((one) => one === "delete 10").length, 1);
  change({ down: "nothing", ac: 1 });
  assert.deepEqual(printed(["check"]), {
    status: "ready",
    left: 0,
    outdated: 0,
    leftover: 1,
    sleep: 1,
    power: "ac",
  });
  assert.deepEqual(printed(["run"]), {
    status: "ok",
    explained: [],
    failed: [],
    deleted: 1,
    undeleted: [],
  });
  assert.deepEqual(commentsLeft(), { 1: [900], 2: [901] });
});

test("run '#2' redoes #2 only, though #2 has a present explanation, and leaves the leftovers of other issues", () => {
  setup({
    issues: [
      decision(1),
      explainedAlready(2),
      holding(3, explanation(30, OLDER), explanation(31, PRESENT)),
    ],
  });
  const waiting = printed(["check", "#2"]);
  assert.deepEqual([waiting["left"], waiting["outdated"], waiting["leftover"]], [1, 1, 0]);
  const got = printed(["run", "#2"]);
  assert.deepEqual([replacedIn(got), got["deleted"]], [[[2, true]], 1]);
  assert.deepEqual(steps(), ["Title 2", "post https://github.com/o/r/issues/2", "delete 2"]);
  assert.deepEqual(commentsLeft(), { 1: [], 2: [900], 3: [30, 31] });
});

test("an old explanation of another user is replaced by a new comment and stays", () => {
  setup({ issues: [holding(1, explanation(10, OLDER, false))] });
  const got = printed(["run"]);
  assert.deepEqual([replacedIn(got), got["deleted"]], [[[1, true]], 0]);
  assert.deepEqual(commentsLeft(), { 1: [10, 900] });
});

test("#9 that is not an open decision issue stops check and run with reason issue and posts nothing", () => {
  for (const command of ["check", "run"]) {
    setup({ issues: [decision(1)] });
    const got = printed([command, "#9"]);
    assert.deepEqual([got["status"], got["reason"]], ["stop", "issue"], command);
    assert.match(String(got["message"]), /#9 is not an open issue labelled decision/u);
    assert.deepEqual(steps(), [], command);
  }
});

test("limit takes the newest with latest and the oldest without it, and check counts what it takes", () => {
  setup({ issues: [decision(3), explainedAlready(9), decision(1), decision(5)] });
  assert.deepEqual(numbers(printed(["run", "limit=1", "latest"])), [5]);
  setup({ issues: [decision(3), explainedAlready(9), decision(1), decision(5)] });
  assert.deepEqual(numbers(printed(["run", "limit=2"])), [1, 3]);
  setup({ issues: [decision(3), explainedAlready(9), decision(1)] });
  assert.deepEqual(printed(["check", "limit=5"])["left"], 2);
  assert.deepEqual(printed(["check", "all"])["left"], 2);
});

test("an unknown argument or a refused selection is a usage error", () => {
  setup({});
  for (const args of [
    ["check", "x"],
    ["check", "limit=0"],
    ["check", "#1", "#2"],
    ["run", "x"],
    ["run", "limit=05"],
    ["run", "latest"],
    ["run", "all", "limit=2"],
    ["run", "#1", "old"],
    ["close"],
  ]) {
    const result = ran(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(
      result.stderr,
      args[0] === "run" ? /^usage: explain\.sh run / : /^usage: explain\.sh check /u,
      args.join(" "),
    );
  }
  assert.deepEqual(calls(), []);
});
