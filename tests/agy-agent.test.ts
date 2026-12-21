import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  parseCommand,
  readOutcome,
  resumeArgs,
  startArgs,
  withPreamble,
} from "../plugins/annetaan/scripts/pure/agy-agent.ts";

const ID = "6f1c2d3e-4a5b-4c6d-8e7f-001122334455";

const PONG = {
  code: 0,
  stdout: `{"conversation_id":"${ID}","status":"SUCCESS","response":"pong\\n","num_turns":1,"finished_reason":"stop"}\n`,
  stderr: "",
};

const SIGNED_OUT = {
  code: 1,
  stdout:
    '{"conversation_id":"","status":"ERROR","response":"","error":"authentication failed or timed out","num_turns":0,"finished_reason":"error"}\n',
  stderr:
    "Sign in at https://example.com/signin\nWaiting for authentication (timeout 60s)...\nerror: authentication failed or timed out\n",
};

const DENIED = {
  code: 0,
  stdout: `{"conversation_id":"${ID}","status":"SUCCESS","response":"","denied_actions":[{"action":"write_file","display_name":"Edit"}],"num_turns":1}\n`,
  stderr:
    'jetski: no output produced — a tool required the "write_file" permission that headless mode cannot prompt for, so it was auto-denied.\n',
};

const UNKNOWN_CONVERSATION = {
  code: 1,
  stdout:
    '{"conversation_id":"00000000-0000-0000-0000-000000000000","status":"ERROR","response":"","error":"conversation \\"00000000-0000-0000-0000-000000000000\\" not found","finished_reason":"error"}\n',
  stderr:
    'AGY_ERROR: {"short_error":"conversation not found","status":"NOT_FOUND","retryable":false,"reason":"conversation_not_found"}\n',
};

const TIMEOUT = {
  code: 3,
  stdout: `{"conversation_id":"${ID}","status":"ERROR","response":"","error":"print timeout reached","finished_reason":"print_timeout"}\n`,
  stderr:
    'AGY_ERROR: {"short_error":"print timeout reached","status":"DEADLINE_EXCEEDED","retryable":false,"reason":"print_timeout"}\n',
};

const agyError = (status: string) => ({
  code: 1,
  stdout: `{"conversation_id":"${ID}","status":"ERROR","response":"","error":"agy said ${status}","finished_reason":"error"}\n`,
  stderr: `some log line\nAGY_ERROR: {"short_error":"x","status":"${status}","retryable":true,"reason":"r"}\n`,
});

const TAIL = ["--output-format", "json", "--sandbox", "--disable-slash-commands"];

test("startArgs and resumeArgs give the agy argument vector", () => {
  assert.deepEqual(startArgs("plan this"), ["-p", withPreamble("plan this"), ...TAIL]);
  assert.deepEqual(resumeArgs(ID, "answers"), ["-p", withPreamble("answers"), "-r", ID, ...TAIL]);
  assert.ok(!(startArgs("-x")[1] ?? "").startsWith("-"));
});

test("withPreamble puts the preamble in front of the prompt", () => {
  const prompt = "Read /a/b.md first.\nScratch: /tmp/s\n";
  const text = withPreamble(prompt);
  assert.ok(text.endsWith(`\n\n${prompt}`));
  const preamble = text.slice(0, -prompt.length - 2);
  assert.notEqual(preamble, "");
  for (const word of [
    "Read",
    "Grep",
    "Glob",
    "Bash",
    "Agent",
    "SendMessage",
    "AskUserQuestion",
    "Scratch:",
    "Work directory:",
  ]) {
    assert.ok(preamble.includes(word), word);
  }
});

test("parseCommand reads start and resume and names each usage problem", () => {
  const start = { kind: "start", cwd: "/r", promptFile: "/p.md" };
  assert.deepEqual(parseCommand(["start", "--cwd", "/r", "--prompt-file", "/p.md"]), start);
  assert.deepEqual(parseCommand(["start", "--prompt-file", "/p.md", "--cwd", "/r"]), start);
  const resume = { kind: "resume", id: ID, cwd: "/r", promptFile: "/p.md" };
  assert.deepEqual(
    parseCommand(["resume", "--id", ID, "--cwd", "/r", "--prompt-file", "/p.md"]),
    resume,
  );
  assert.deepEqual(
    parseCommand(["resume", "--prompt-file", "/p.md", "--cwd", "/r", "--id", ID]),
    resume,
  );
  const cases: readonly (readonly [readonly string[], string])[] = [
    [[], ""],
    [["check"], "unknown subcommand check"],
    [["start", "--cwd", "/r", "--prompt-file", "/p.md", "--mode", "plan"], "unknown flag --mode"],
    [["start", "--prompt-file", "/p.md", "--cwd"], "--cwd has no value"],
    [["start", "--cwd", "/r", "--cwd", "/s", "--prompt-file", "/p.md"], "--cwd given twice"],
    [["start", "--id", ID, "--cwd", "/r", "--prompt-file", "/p.md"], "unknown flag --id"],
    [["start", "--prompt-file", "/p.md"], "missing --cwd"],
    [["start", "--cwd", "/r"], "missing --prompt-file"],
    [["resume", "--cwd", "/r", "--prompt-file", "/p.md"], "missing --id"],
    [["resume", "--id", ID, "--prompt-file", "/p.md"], "missing --cwd"],
    [["resume", "--id", ID, "--cwd", "/r"], "missing --prompt-file"],
  ];
  for (const [args, problem] of cases) {
    assert.deepEqual(parseCommand(args), { kind: "usage", problem }, args.join(" "));
  }
});

test("readOutcome reads a SUCCESS with a response as ok", () => {
  assert.deepEqual(readOutcome(PONG), { status: "ok", conversationId: ID, text: "pong\n" });
});

test("readOutcome reads a signed-out run, UNAUTHENTICATED, RESOURCE_EXHAUSTED and spawn code 127 as unavailable", () => {
  assert.deepEqual(readOutcome(SIGNED_OUT), {
    status: "unavailable",
    reason: "authentication failed or timed out",
  });
  for (const status of ["UNAUTHENTICATED", "RESOURCE_EXHAUSTED"]) {
    assert.deepEqual(readOutcome(agyError(status)), {
      status: "unavailable",
      reason: `agy said ${status}`,
    });
  }
  assert.deepEqual(readOutcome({ code: 127, stdout: "", stderr: "spawnSync agy ENOENT" }), {
    status: "unavailable",
    reason: "spawnSync agy ENOENT",
  });
});

test("readOutcome reads every other failure as error", () => {
  assert.deepEqual(readOutcome(DENIED), { status: "error", reason: "denied: write_file" });
  assert.deepEqual(readOutcome(UNKNOWN_CONVERSATION), {
    status: "error",
    reason: 'conversation "00000000-0000-0000-0000-000000000000" not found',
  });
  assert.deepEqual(readOutcome(TIMEOUT), { status: "error", reason: "print timeout reached" });
  for (const status of ["UNAVAILABLE", "PERMISSION_DENIED"]) {
    assert.deepEqual(readOutcome(agyError(status)), {
      status: "error",
      reason: `agy said ${status}`,
    });
  }
  assert.deepEqual(
    readOutcome({
      code: 0,
      stdout: `{"conversation_id":"${ID}","status":"SUCCESS","response":"  \\n"}`,
      stderr: "",
    }),
    { status: "error", reason: "agy gave an empty response" },
  );
  assert.deepEqual(
    readOutcome({ code: 2, stdout: "panic: oh no\n", stderr: "  boom\n  at  main\n" }),
    { status: "error", reason: "boom at main" },
  );
  assert.deepEqual(readOutcome({ code: 1, stdout: '{"status":"WHAT"}', stderr: "" }), {
    status: "error",
    reason: "agy exited 1 with no output",
  });
  assert.deepEqual(
    readOutcome({
      code: 1,
      stdout: `{"conversation_id":"${ID}","status":"ERROR","response":"","error":" "}`,
      stderr: "AGY_ERROR: not json\nreal trouble\n",
    }),
    { status: "error", reason: "AGY_ERROR: not json real trouble" },
  );
});

const script = join(import.meta.dirname, "../plugins/annetaan/scripts/agy-agent.sh");

const tmp = mkdtempSync(join(tmpdir(), "agy-agent-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
const work = join(tmp, "work dir");
const nodeOnly = join(tmp, "node-only");
for (const dir of [bin, fake, work, nodeOnly]) {
  mkdirSync(dir, { recursive: true });
}

writeFileSync(
  join(bin, "agy"),
  [
    "#!/usr/bin/env bash",
    `FAKE='${fake}'`,
    'printf \'%s\\0\' "$@" >"$FAKE/args"',
    'pwd -P >"$FAKE/pwd"',
    'cat "$FAKE/stdout"',
    'cat "$FAKE/stderr" >&2',
    'exit "$(cat "$FAKE/code")"',
    "",
  ].join("\n"),
);
chmodSync(join(bin, "agy"), 0o755);
symlinkSync(process.execPath, join(nodeOnly, basename(process.execPath)));

const promptFile = join(tmp, "prompt.md");
const PROMPT = "-- Plan the request.\nScratch: /tmp/x\n";
writeFileSync(promptFile, PROMPT);

const env: Readonly<NodeJS.ProcessEnv> = {
  ...process.env,
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
};

type Ran = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

const agyAgent = (
  args: readonly string[],
  output: Readonly<{ code: number; stdout: string; stderr: string }>,
  runEnv: Readonly<NodeJS.ProcessEnv> = env,
): Ran => {
  rmSync(join(fake, "args"), { force: true });
  rmSync(join(fake, "pwd"), { force: true });
  writeFileSync(join(fake, "stdout"), output.stdout);
  writeFileSync(join(fake, "stderr"), output.stderr);
  writeFileSync(join(fake, "code"), String(output.code));
  const result = spawnSync(script, args, { cwd: tmp, env: runEnv, encoding: "utf8" });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

const recordedArgs = (): readonly string[] | null =>
  existsSync(join(fake, "args"))
    ? readFileSync(join(fake, "args"), "utf8").split("\0").slice(0, -1)
    : null;

const recordedDir = (): string => readFileSync(join(fake, "pwd"), "utf8").trim();

const printed = (ran: Ran): unknown => {
  assert.equal(ran.code, 0, ran.stderr);
  const lines = ran.stdout.split("\n");
  assert.equal(lines.length, 2, ran.stdout);
  assert.equal(lines[1], "");
  return JSON.parse(lines[0] ?? "");
};

const START = ["start", "--cwd", work, "--prompt-file", promptFile];

test("start runs agy in --cwd and prints its result", () => {
  const cases: readonly (readonly [
    Readonly<{ code: number; stdout: string; stderr: string }>,
    unknown,
  ])[] = [
    [PONG, { status: "ok", conversationId: ID, text: "pong\n" }],
    [SIGNED_OUT, { status: "unavailable", reason: "authentication failed or timed out" }],
    [DENIED, { status: "error", reason: "denied: write_file" }],
  ];
  for (const [output, result] of cases) {
    const ran = agyAgent(START, output);
    assert.deepEqual(printed(ran), result);
    assert.deepEqual(recordedArgs(), startArgs(PROMPT));
    assert.equal(recordedDir(), realpathSync(work));
  }
});

test("resume passes -r with the id and prints its result", () => {
  const args = ["resume", "--prompt-file", promptFile, "--id", ID, "--cwd", work];
  const cases: readonly (readonly [
    Readonly<{ code: number; stdout: string; stderr: string }>,
    unknown,
  ])[] = [
    [PONG, { status: "ok", conversationId: ID, text: "pong\n" }],
    [
      UNKNOWN_CONVERSATION,
      { status: "error", reason: 'conversation "00000000-0000-0000-0000-000000000000" not found' },
    ],
  ];
  for (const [output, result] of cases) {
    const ran = agyAgent(args, output);
    assert.deepEqual(printed(ran), result);
    assert.deepEqual(recordedArgs(), resumeArgs(ID, PROMPT));
    assert.equal(recordedDir(), realpathSync(work));
  }
});

test("start prints unavailable when agy is not on PATH", () => {
  const ran = agyAgent(START, PONG, { ...process.env, PATH: `${nodeOnly}:/usr/bin:/bin` });
  const result = printed(ran);
  assert.ok(typeof result === "object" && result !== null);
  assert.ok("status" in result && "reason" in result);
  assert.equal(result.status, "unavailable");
  assert.ok(typeof result.reason === "string");
  assert.match(result.reason, /\bagy\b/u);
  assert.equal(recordedArgs(), null);
});

test("usage errors exit 1 with usage on stderr and run no agy", () => {
  const cases: readonly (readonly [readonly string[], string])[] = [
    [["start", "--cwd", work], "agy-agent: missing --prompt-file"],
    [
      ["start", "--cwd", work, "--prompt-file", join(tmp, "no-such.md")],
      `agy-agent: cannot read ${join(tmp, "no-such.md")}: ENOENT`,
    ],
  ];
  for (const [args, problem] of cases) {
    const ran = agyAgent(args, PONG);
    assert.equal(ran.code, 1, ran.stderr);
    assert.equal(ran.stdout, "");
    assert.ok(ran.stderr.startsWith("usage:"), ran.stderr);
    assert.ok(ran.stderr.includes(problem), ran.stderr);
    assert.equal(recordedArgs(), null);
  }
});

test("--help exits 0 and gives how a skill runs an agent on agy, and runs no agy", () => {
  for (const flag of ["--help", "-h"]) {
    const ran = agyAgent([flag], PONG);
    assert.equal(ran.code, 0, ran.stderr);
    assert.equal(ran.stderr, "");
    assert.equal(recordedArgs(), null);
    for (const shown of [
      "usage: agy-agent.sh start --cwd <dir> --prompt-file <file>",
      "agy-agent.sh resume --id <id> --cwd <dir> --prompt-file <file>",
      "runners.<role>",
      "run_in_background: true",
      "conversationId",
      "<role>: agy <status>: <reason>",
      "fallback",
      "SendMessage",
      "When the skill names a stop for a changed tree, keep the output of git status --porcelain",
      "model and effort",
    ]) {
      assert.ok(ran.stdout.includes(shown), shown);
    }
  }
});

const markdown = (dir: string): readonly string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".md"))
    .map((file) => join(dir, file));

test("the agy launch steps live only in agy-agent.sh --help", () => {
  const plugin = join(import.meta.dirname, "../plugins/annetaan");
  const copies = markdown(plugin).flatMap((file) => {
    const text = readFileSync(file, "utf8").replace(/\s+/gu, " ");
    return ["agy-agent.sh start --cwd", "agy-agent.sh resume --id", "agy <status>: <reason>"]
      .filter((step) => text.includes(step))
      .map((step) => `${file}: ${step}`);
  });
  assert.deepEqual(copies, []);
});
