import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

process.env["TZ"] = "Asia/Tokyo";

const root = join(import.meta.dirname, "..");
const script = join(root, "plugins/annetaan/skills/spare-run/scripts/spare.sh");

const tmp = mkdtempSync(join(tmpdir(), "spare-run-"));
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
appendFileSync(${JSON.stringify(callsFile)}, "claude\\n");
const now = Math.floor(Date.now() / 1000);
const window = (used, resetsIn) => ({ utilization: used / 100, resetsAt: now + resetsIn, status: "allowed" });
process.stdout.write(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: {
  five_hour: state.fiveUsed === null ? undefined : window(state.fiveUsed, 3600),
  seven_day: window(state.weekUsed, 3 * 86400),
} } }) + "\\n");
`,
);
writeFileSync(
  join(bin, "claude"),
  `#!/usr/bin/env bash\nexec '${process.execPath}' '${join(tmp, "claude.mjs")}' "$@"\n`,
  { mode: 0o755 },
);

const env = {
  ...process.env,
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  LC_ALL: "en_US.UTF-8",
  LANG: "en_US.UTF-8",
};

const setup = (fiveUsed: number | null, weekUsed: number): void => {
  writeFileSync(stateFile, JSON.stringify({ fiveUsed, weekUsed }));
  writeFileSync(callsFile, "");
};

const readings = (): number => readFileSync(callsFile, "utf8").split("\n").length - 1;

test("wait --keep 5 with room prints the room line after one reading", () => {
  setup(10, 10);
  const result = spawnSync(script, ["wait", "--keep", "5"], {
    cwd: work,
    env,
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const line = JSON.parse(result.stdout) as Readonly<Record<string, unknown>>;
  assert.deepEqual([line["status"], line["keep"]], ["room", 5]);
  assert.ok(line["fiveHour"] !== undefined && line["sevenDay"] !== undefined);
  assert.equal(readings(), 1);
});

const firstWait = async (): Promise<{ readonly said: string; readonly out: string }> => {
  const child = spawn(script, ["wait", "--keep", "5"], { cwd: work, env });
  let out = "";
  child.stdout.on("data", (chunk: Buffer) => {
    out += String(chunk);
  });
  let said = "";
  for await (const chunk of child.stderr) {
    said += String(chunk);
    if (said.includes("\n")) {
      break;
    }
  }
  child.kill();
  return { said, out };
};

test("wait on a plan with no 5-hour limit goes by the 7-day window alone", async () => {
  setup(null, 10);
  const result = spawnSync(script, ["wait", "--keep", "5"], {
    cwd: work,
    env,
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const line = JSON.parse(result.stdout) as Readonly<Record<string, unknown>>;
  assert.deepEqual([line["status"], line["fiveHour"]], ["room", null]);
  setup(null, 80);
  const { said, out } = await firstWait();
  assert.match(said, /^no room \(7-day 80%\): waiting until /u);
  assert.equal(out, "");
});

test("wait with no room says why, waits at most an hour and prints nothing on stdout", async () => {
  setup(10, 80);
  const before = Date.now();
  const { said, out } = await firstWait();
  const found = /^no room \(5-hour 10%, 7-day 80%\): waiting until (.+)\n$/u.exec(said);
  assert.ok(found !== null, said);
  const until = Date.parse(found[1] ?? "");
  assert.ok(until > before - 1000 && until <= Date.now() + 60 * 60_000, found[1]);
  assert.equal(out, "");
});

test("a bad --keep, no argument or an unknown subcommand is a usage error with no reading", () => {
  setup(10, 10);
  for (const args of [[], ["nope"], ["wait", "--keep", "x"], ["wait", "--keep", "101"]]) {
    const result = spawnSync(script, args, { cwd: work, env, encoding: "utf8" });
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: spare\.sh wait/u);
  }
  assert.equal(readings(), 0);
});

const git = (args: readonly string[]): string => {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const keepList = (): readonly string[] => {
  const text = readFileSync(join(root, "plugins/annetaan/skills/spare-run/SKILL.md"), "utf8");
  const section =
    /\*\*When the skill is in the keep list below\*\*[^\n]*\n(?:[^\n]+\n)*\n((?:- `[^`]+`\n)+)/u.exec(
      text,
    )?.[1];
  assert.ok(section !== undefined, "spare-run's SKILL.md has no keep list");
  return [...section.matchAll(/^- `([^`]+)`$/gmu)].map((found) => found[1] ?? "");
};

test("the keep list names every skill whose scripts run room.sh, and each mentions keep=", () => {
  const listed = git(["grep", "--untracked", "-l", "room.sh", "--", "plugins/*/skills/*/scripts/*"])
    .split("\n")
    .filter((path) => path !== "")
    .map((path) => /^plugins\/([^/]+)\/skills\/([^/]+)\//u.exec(path))
    .flatMap((found) => (found === null ? [] : [`${found[1]}:${found[2]}`]))
    .filter((skill) => skill !== "annetaan:spare-run");
  const keeps = keepList();
  assert.ok(listed.length > 0);
  for (const skill of new Set(listed)) {
    assert.ok(keeps.includes(skill), `${skill} runs room.sh and is not in spare-run's keep list`);
  }
  for (const skill of keeps) {
    const [plugin, name] = skill.split(":");
    const file = join(root, "plugins", plugin ?? "", "skills", name ?? "", "SKILL.md");
    assert.match(readFileSync(file, "utf8"), /keep=/u, relative(root, dirname(file)));
  }
});
