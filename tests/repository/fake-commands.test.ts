import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { RunResult } from "../../plugins/annetaan/scripts/command.ts";
import { fakeCommands } from "../helpers/fake-commands.ts";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "fake-commands-")));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});
const elsewhere = join(tmp, "elsewhere");
mkdirSync(elsewhere);

const fakesModule = join(tmp, "fakes.mjs");
writeFileSync(
  fakesModule,
  `export const fakes = {
  told: ({ args, input, cwd, env }) => ({
    code: 3,
    stdout: JSON.stringify({ args, input, cwd, own: env.OWN ?? null, dir: env.FAKE_DIR }),
    stderr: "told on stderr",
  }),
  pid: () => ({ code: 0, stdout: String(process.pid), stderr: "" }),
  held: () => ({ code: 0, stdout: "before the hold", stderr: "", holdMs: 60000 }),
};
`,
);

const caller = join(tmp, "caller.mjs");
const command = pathToFileURL(
  join(import.meta.dirname, "../../plugins/annetaan/scripts/command.ts"),
).href;
writeFileSync(
  caller,
  `import { environment, run } from ${JSON.stringify(command)};
const { argv, own, ...options } = JSON.parse(process.argv[2]);
const result = run(argv, { ...options, ...(own === undefined ? {} : { env: environment(own) }) });
process.stdout.write(JSON.stringify({ pid: process.pid, result }));
`,
);

const commands = fakeCommands(tmp, fakesModule, ["told", "pid", "held"]);

type Asked = {
  readonly argv: readonly string[];
  readonly input?: string;
  readonly cwd?: string;
  readonly timeoutMs?: number;
  readonly own?: Readonly<Record<string, string>>;
};

const started = (asked: Asked, env: Readonly<Record<string, string>>) =>
  spawnSync(process.execPath, [caller, JSON.stringify(asked)], {
    cwd: tmp,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });

const called = (
  asked: Asked,
  env: Readonly<Record<string, string>>,
): { readonly pid: number; readonly result: RunResult } => {
  const ran = started(asked, env);
  assert.equal(ran.status, 0, ran.stderr);
  return JSON.parse(ran.stdout) as { readonly pid: number; readonly result: RunResult };
};

test("a fake answers in the caller's own process, and in another one as an executable", () => {
  const inside = called({ argv: ["pid"] }, commands.inProcess);
  assert.equal(inside.result.stdout, String(inside.pid));
  const outside = called({ argv: ["pid"] }, commands.asExecutables);
  assert.match(outside.result.stdout, /^[0-9]+$/u);
  assert.notEqual(outside.result.stdout, String(outside.pid));
});

test("both ways give the same code, stdout and stderr for stdin, a working directory and a variable of the call", () => {
  const asked: Asked = {
    argv: ["told", "--flag", "two words"],
    input: "typed in\n",
    cwd: elsewhere,
    own: { OWN: "of this call" },
  };
  const inside = called(asked, commands.inProcess).result;
  assert.deepEqual(inside, {
    code: 3,
    stdout: JSON.stringify({
      args: ["--flag", "two words"],
      input: "typed in\n",
      cwd: elsewhere,
      own: "of this call",
      dir: tmp,
    }),
    stderr: "told on stderr",
  });
  assert.deepEqual(called(asked, commands.asExecutables).result, inside);
});

test("an absolute path into bin is answered in process", () => {
  const { pid, result } = called({ argv: [join(tmp, "bin/pid")] }, commands.inProcess);
  assert.equal(result.stdout, String(pid));
});

test("a command is not faked when bin is off the PATH, of the process or of the call", () => {
  const path = process.env["PATH"] ?? "";
  assert.equal(called({ argv: ["pid"] }, { ...commands.inProcess, PATH: path }).result.code, 127);
  assert.equal(called({ argv: ["pid"], own: { PATH: path } }, commands.inProcess).result.code, 127);
});

test("a command that is no fake starts for real", () => {
  const { result } = called({ argv: ["cat"], input: "through" }, commands.inProcess);
  assert.deepEqual(result, { code: 0, stdout: "through", stderr: "" });
});

test("holdMs throws in process, and keeps an executable until its time limit after its output", () => {
  const inside = started({ argv: ["held"] }, commands.inProcess);
  assert.notEqual(inside.status, 0);
  assert.match(inside.stderr, /held holds its process/u);
  const outside = called({ argv: ["held"], timeoutMs: 5_000 }, commands.asExecutables).result;
  assert.deepEqual([outside.code, outside.stdout], [143, "before the hold"]);
});

test("a fake started as a process is refused and recorded when its environment answers in process", () => {
  assert.deepEqual(commands.strays(), []);
  const { result } = called(
    { argv: ["pid"] },
    { ...commands.inProcess, NODE_OPTIONS: "", BUN_OPTIONS: "" },
  );
  assert.deepEqual([result.code, result.stdout], [1, ""]);
  assert.match(result.stderr, /^pid was started as a process/u);
  assert.deepEqual(commands.strays(), ["pid"]);
});
