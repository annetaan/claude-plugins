import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const script = join(root, "plugins/annetaan/skills/explain-decision/scripts/explain.sh");

const tmp = mkdtempSync(join(tmpdir(), "explain-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});
const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
const work = join(tmp, "work");
for (const dir of [bin, fake, work]) {
  mkdirSync(dir);
}
const stateFile = join(fake, "state.json");
const callsFile = join(fake, "calls.log");

const fakeBin = (name: string, body: string): void => {
  writeFileSync(
    join(fake, `${name}.mjs`),
    `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const said = args.join(" ");
const state = JSON.parse(readFileSync(${JSON.stringify(stateFile)}, "utf8"));
const save = () => writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(state));
const out = (value) => process.stdout.write(JSON.stringify(value) + "\\n");
const fail = (message) => { process.stderr.write(message + "\\n"); process.exit(1); };
const input = ${name === "claude"} && said.includes("sonnet") ? readFileSync(0, "utf8") : "";
appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ name: ${JSON.stringify(name)}, args, cwd: process.cwd(), input, memoryOff: process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY ?? null }) + "\\n");
${body}
`,
  );
  writeFileSync(
    join(bin, name),
    `#!/usr/bin/env bash\nexec '${process.execPath}' '${join(fake, `${name}.mjs`)}' "$@"\n`,
    { mode: 0o755 },
  );
};

fakeBin(
  "pmset",
  `if (said === "-g custom") {
  process.stdout.write("Battery Power:\\n sleep                1\\n" + (state.ac === null ? "" : "AC Power:\\n displaysleep 180\\n sleep                " + state.ac + "\\n"));
} else if (said === "-g batt") {
  process.stdout.write("Now drawing from '" + state.source + "'\\n -InternalBattery-0\\t100%\\n");
} else fail("unexpected pmset " + said);`,
);

fakeBin(
  "gh",
  `if (said === "--version") {
  process.stdout.write("gh version " + state.gh + " (2026-09-15)\\n");
} else if (said === "auth status") {
  if (!state.auth) fail("You are not logged into any GitHub hosts.");
} else if (said === "repo view --json nameWithOwner") {
  if (!state.repo) fail("no git remotes found");
  out({ nameWithOwner: "o/r" });
} else if (args[0] === "issue" && args[1] === "list") {
  out(state.issues);
} else if (args[0] === "issue" && args[1] === "comment") {
  const body = readFileSync(args[args.indexOf("--body-file") + 1], "utf8");
  const [image] = args[args.indexOf("--attach") + 1].split("#");
  if (!readFileSync(image).subarray(1, 4).equals(Buffer.from("PNG"))) fail("no image");
  const issue = state.issues.find((i) => i.url === args[2]);
  issue.comments.push({ body: body.replace(image, "https://github.com/user-attachments/assets/1") });
  save();
} else fail("unexpected gh " + said);`,
);

fakeBin(
  "claude",
  `if (said === "plugin list --json") {
  out(state.eli5 ? [{ id: "other@x", installPath: "/x" }, { id: "eli5@claude-community", installPath: "/plugins/eli5" }] : [{ id: "other@x", installPath: "/x" }]);
} else if (said.includes("--model sonnet")) {
  const title = /# (.*)/.exec(input)[1];
  if (title.includes("broken")) fail("the model is down");
  writeFileSync("explanation.html", "<!DOCTYPE html><title>t</title><p>" + title);
  out({ structured_output: { verdict: title.includes("risky") ? "look" : "close", line: "Because of " + title } });
} else fail("unexpected claude " + said);`,
);

fakeBin(
  "chrome",
  `const shot = args.find((a) => a.startsWith("--screenshot="));
const height = Number(args.find((a) => a.startsWith("--window-size=")).split(",")[1]);
process.exitCode = state.chromeExit;
if (state.chromeExit !== 0) process.stderr.write("Teardown watchdog expired; recording dump and terminating.");
if (args.includes("--dump-dom")) {
  const dom = "<html><head><title>" + state.height + "</title></head></html>";
  process.stdout.write(state.cuts === "dom" ? dom.slice(0, -9) : dom);
}
else if (shot !== undefined) {
  const size = Buffer.alloc(8);
  size.writeUInt32BE(960, 0);
  size.writeUInt32BE(height * 2, 4);
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), size, Buffer.from("08020000000000000000000000" + "49454e44ae426082", "hex")]);
  if (state.cuts !== "no image") writeFileSync(shot.slice("--screenshot=".length), state.cuts === "image" ? png.subarray(0, -6) : png);
}
else fail("unexpected chrome " + said);`,
);

type FakeIssue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string;
  readonly comments: readonly { readonly body: string }[];
};

const decision = (number: number, title = `Title ${number}`): FakeIssue => ({
  number,
  title,
  url: `https://github.com/o/r/issues/${number}`,
  body: `Body ${number}`,
  comments: [],
});

const usual = {
  ac: 0 as number | null,
  source: "AC Power",
  gh: "2.101.0",
  auth: true,
  repo: true,
  eli5: true,
  height: "900",
  chromeExit: 0,
  cuts: "nothing" as "nothing" | "dom" | "image" | "no image",
  issues: [] as readonly FakeIssue[],
};

const setup = (more: Partial<typeof usual>): void => {
  writeFileSync(stateFile, JSON.stringify({ ...usual, ...more }));
  writeFileSync(callsFile, "");
};

type Call = {
  readonly name: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly input: string;
  readonly memoryOff: string | null;
};

const calls = (): readonly Call[] =>
  readFileSync(callsFile, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Call);

const env = {
  ...process.env,
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  EXPLAIN_CHROME: join(bin, "chrome"),
};

const ran = (args: readonly string[], more: Readonly<Record<string, string>> = {}) =>
  spawnSync(script, args, {
    cwd: work,
    env: { ...env, ...more },
    encoding: "utf8",
    timeout: 60_000,
  });

const printed = (
  args: readonly string[],
  more: Readonly<Record<string, string>> = {},
): Readonly<Record<string, unknown>> => {
  const result = ran(args, more);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Readonly<Record<string, unknown>>;
};

const step = (call: Call): string | null => {
  const said = call.args.join(" ");
  if (call.name === "claude" && said.includes("sonnet")) {
    return /# (.*)/u.exec(call.input)?.[1] ?? "";
  }
  return call.name === "gh" && call.args[1] === "comment" ? `post ${call.args[2]}` : null;
};

const steps = (): readonly string[] => calls().flatMap((call) => step(call) ?? []);

test("check gives the count, the sleep value and the power source", () => {
  setup({ ac: 1, source: "Battery Power", issues: [decision(2), decision(1)] });
  assert.deepEqual(printed(["check"]), { status: "ready", left: 2, sleep: 1, power: "battery" });
  setup({});
  assert.deepEqual(printed(["check"]), { status: "none", left: 0, sleep: 0, power: "ac" });
});

test("check stops with the reason of the first check that fails", () => {
  const missing = { EXPLAIN_CHROME: join(tmp, "no-chrome") };
  const cases: readonly (readonly [string, Partial<typeof usual>])[] = [
    ["macos", { ac: null, gh: "2.98.0", auth: false, repo: false, eli5: false }],
    ["gh", { gh: "2.98.0", auth: false, repo: false, eli5: false }],
    ["gh-auth", { auth: false, repo: false, eli5: false }],
    ["repo", { repo: false, eli5: false }],
    ["eli5", { eli5: false }],
    ["chrome", {}],
  ];
  for (const [reason, state] of cases) {
    setup(state);
    const got = printed(["check"], missing);
    assert.deepEqual([got["status"], got["reason"]], ["stop", reason]);
    if (reason === "eli5") {
      assert.match(
        String(got["message"]),
        /claude plugin marketplace add anthropics\/claude-plugins-community\nclaude plugin install eli5@claude-community$/u,
      );
    }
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
  assert.deepEqual(printed(["run"]), {
    status: "done",
    explained: [
      {
        number: 4,
        title: "Title 4",
        url: "https://github.com/o/r/issues/4",
        verdict: "close",
        line: "Because of Title 4",
      },
      {
        number: 12,
        title: "risky move",
        url: "https://github.com/o/r/issues/12",
        verdict: "look",
        line: "Because of risky move",
      },
    ],
    failed: [],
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
    ["plugin list --json", "sonnet", "sonnet"],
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
  assert.equal(written?.args[written.args.indexOf("--plugin-dir") + 1], "/plugins/eli5");
  for (const call of all.filter((one) => one.args.includes("-p"))) {
    assert.notEqual(call.cwd, work);
    assert.equal(call.args[call.args.indexOf("--setting-sources") + 1], "");
  }
  assert.ok(!all.some((call) => call.name === "gh" && call.args.includes("close")));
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
        /Google Chrome (?:printed|wrote) no whole/u,
        `${cuts}, exit ${chromeExit}`,
      );
      assert.ok(!steps().some((one) => one.startsWith("post")));
    }
  }
});

test("a page with no height an image can hold is posted on no issue", () => {
  for (const height of ["NaN", "0", "8001"]) {
    setup({ issues: [decision(1)], height });
    const [failed] = printed(["run"])["failed"] as readonly { readonly message: string }[];
    assert.match(failed?.message ?? "", /no height an image can hold/u, height);
    assert.ok(!steps().some((one) => one.startsWith("post")), height);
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
  assert.deepEqual(printed(["run"]), { status: "done", explained: [], failed: [] });
  assert.deepEqual(steps(), []);
});

const numbers = (got: Readonly<Record<string, unknown>>): readonly number[] =>
  (got["explained"] as readonly FakeIssue[]).map((issue) => issue.number);

const explainedAlready = (number: number): FakeIssue => ({
  ...decision(number),
  comments: [
    {
      body: "**[explain-decisions]** Safe to close: a\n\n![x](https://github.com/user-attachments/assets/1)",
    },
  ],
});

test("run '#2' explains and posts on #2 only, though #2 already has an explanation", () => {
  setup({ issues: [decision(1), explainedAlready(2), decision(3)] });
  assert.deepEqual(printed(["check", "#2"])["left"], 1);
  assert.deepEqual(numbers(printed(["run", "#2"])), [2]);
  assert.deepEqual(steps(), ["Title 2", "post https://github.com/o/r/issues/2"]);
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
    ["run", "--keep", "5"],
    ["run", "--hours", "22-7"],
    ["run", "keep=5"],
    ["run", "hours=22-7"],
    ["run", "x"],
    ["run", "limit=05"],
    ["run", "latest"],
    ["run", "all", "limit=2"],
    ["run", "#1", "old"],
    ["close"],
  ]) {
    const result = ran(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /^usage: explain\.sh check/u);
  }
  assert.deepEqual(calls(), []);
});
