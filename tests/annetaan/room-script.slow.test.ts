import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const script = join(root, "plugins/annetaan/scripts/room.sh");

const tmp = mkdtempSync(join(tmpdir(), "room-script-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});
const bin = join(tmp, "bin");
const work = join(tmp, "work");
for (const dir of [bin, work]) {
  mkdirSync(dir);
}
const stateFile = join(tmp, "state.json");
const callsFile = join(tmp, "calls.log");

writeFileSync(
  join(tmp, "claude.mjs"),
  `import { appendFileSync, readFileSync } from "node:fs";
const state = JSON.parse(readFileSync(${JSON.stringify(stateFile)}, "utf8"));
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ args, cwd: process.cwd() }) + "\\n");
const now = Math.floor(Date.now() / 1000);
const window = (used, resetsIn) => ({ utilization: used / 100, resetsAt: now + resetsIn, status: "allowed" });
process.stdout.write(JSON.stringify({ type: "system", subtype: "init" }) + "\\n");
if (state.event) {
  process.stdout.write(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: {
    five_hour: { none: undefined, broken: {} , read: window(state.fiveUsed, 3600) }[state.five],
    seven_day: window(state.weekUsed, 86400),
  } } }) + "\\n");
}
process.exitCode = state.exit;
`,
);
writeFileSync(
  join(bin, "claude"),
  `#!/usr/bin/env bash\nexec '${process.execPath}' '${join(tmp, "claude.mjs")}' "$@"\n`,
  { mode: 0o755 },
);

const usual = {
  event: true,
  five: "read" as "read" | "none" | "broken",
  fiveUsed: 10,
  weekUsed: 10,
  exit: 0,
};

type Call = { readonly args: readonly string[]; readonly cwd: string };

const ran = (args: readonly string[], more: Partial<typeof usual> = {}) => {
  writeFileSync(stateFile, JSON.stringify({ ...usual, ...more }));
  writeFileSync(callsFile, "");
  return spawnSync(script, args, {
    cwd: work,
    env: { ...process.env, PATH: `${bin}:${process.env["PATH"] ?? ""}` },
    encoding: "utf8",
    timeout: 60_000,
  });
};

const checked = (
  more: Partial<typeof usual> = {},
  args: readonly string[] = ["check"],
): Readonly<Record<string, unknown>> => {
  const before = Date.now();
  const result = ran(args, more);
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.split("\n").filter((line) => line !== "");
  assert.equal(lines.length, 1, result.stdout);
  const line = JSON.parse(lines[0] ?? "") as Readonly<Record<string, unknown>>;
  return { ...line, before };
};

const calls = (): readonly Call[] =>
  readFileSync(callsFile, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Call);

const isWindow = (value: unknown, usedPercent: number): void => {
  const window = value as { readonly usedPercent: unknown; readonly resetsAt: unknown };
  assert.equal(window.usedPercent, usedPercent);
  assert.equal(new Date(String(window.resetsAt)).toISOString(), window.resetsAt);
};

test("check prints room with both windows, from a claude call outside the caller's directory", () => {
  const line = checked();
  assert.deepEqual([line["status"], line["keep"]], ["room", 10]);
  isWindow(line["fiveHour"], 10);
  isWindow(line["sevenDay"], 10);
  const [call, ...others] = calls();
  assert.equal(others.length, 0);
  assert.ok(call !== undefined);
  assert.notEqual(call.cwd, work);
  assert.equal(call.args[call.args.indexOf("--setting-sources") + 1], "");
  assert.deepEqual(call.args.slice(0, 4), ["-p", "Reply with: ok", "--model", "haiku"]);
});

test("check --keep 0 prints the keep it was given", () => {
  const line = checked({}, ["check", "--keep", "0"]);
  assert.deepEqual([line["status"], line["keep"]], ["room", 0]);
});

test("check waits for usage when the 7-day window is over its line", () => {
  const line = checked({ weekUsed: 85 });
  assert.deepEqual([line["status"], line["reason"]], ["wait", "usage"]);
  assert.ok(Date.parse(String(line["until"])) > Number(line["before"]));
  isWindow(line["fiveHour"], 10);
  isWindow(line["sevenDay"], 85);
});

test("check on a plan with no 5-hour limit prints fiveHour null, with room and without", () => {
  const room = checked({ five: "none", weekUsed: 84 });
  assert.equal(room["status"], "room");
  const waits = checked({ five: "none", weekUsed: 85 });
  assert.deepEqual([waits["status"], waits["reason"]], ["wait", "usage"]);
  for (const [line, used] of [
    [room, 84],
    [waits, 85],
  ] as const) {
    assert.ok("fiveHour" in line);
    assert.equal(line["fiveHour"], null);
    isWindow(line["sevenDay"], used);
  }
});

test("check waits 10 minutes when no usage can be read", () => {
  for (const more of [{ event: false }, { exit: 1 }, { five: "broken" }] as const) {
    const line = checked(more);
    assert.deepEqual(Object.keys(line).toSorted(), ["before", "keep", "reason", "status", "until"]);
    assert.deepEqual([line["status"], line["reason"]], ["wait", "unread"]);
    const ahead = Date.parse(String(line["until"])) - Number(line["before"]);
    assert.ok(ahead >= 10 * 60_000 && ahead < 11 * 60_000, `${ahead} ms ahead`);
  }
});

test("no argument, an unknown subcommand or a bad or extra argument is a usage error", () => {
  for (const args of [
    [],
    ["check", "x"],
    ["nope"],
    ["check", "--keep", "101"],
    ["check", "--keep", "x"],
    ["check", "--keep"],
  ]) {
    const result = ran(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: room\.sh check/u);
  }
  assert.deepEqual(calls(), []);
});
