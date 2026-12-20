import {
  accessSync,
  constants,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename, delimiter, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export type FakeCall = {
  readonly args: readonly string[];
  readonly input: string;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
};

export type FakeAnswer = {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly holdMs?: number;
};

export type Fake = (call: FakeCall) => FakeAnswer;
export type Fakes = Readonly<Record<string, Fake>>;

export type FakeCommands = {
  readonly inProcess: Readonly<Record<string, string>>;
  readonly asExecutables: Readonly<Record<string, string>>;
};

const answerOf = (fakes: Fakes, name: string, call: FakeCall): FakeAnswer => {
  const fake = fakes[name];
  if (fake === undefined) {
    throw new Error(`the fakes module answers no ${name}`);
  }
  return fake(call);
};

export const fakeCommands = (
  dir: string,
  module: string,
  names: readonly string[],
): FakeCommands => {
  const bin = join(dir, "bin");
  const mains = join(dir, "fake-mains");
  mkdirSync(bin, { recursive: true });
  mkdirSync(mains, { recursive: true });
  const imports = (helper: string): string =>
    [
      `import { ${helper} } from ${JSON.stringify(import.meta.url)};`,
      `import { fakes } from ${JSON.stringify(pathToFileURL(module).href)};`,
      "",
    ].join("\n");
  const preload = join(dir, "fake-preload.mjs");
  writeFileSync(
    preload,
    `${imports("answerInProcess")}answerInProcess(${JSON.stringify(bin)}, fakes);\n`,
  );
  for (const name of names) {
    const main = join(mains, `${name}.mjs`);
    writeFileSync(
      main,
      `${imports("answerAsExecutable")}answerAsExecutable(fakes, ${JSON.stringify(name)});\n`,
    );
    writeFileSync(
      join(bin, name),
      `#!/usr/bin/env bash\nexec '${process.execPath}' '${main}' "$@"\n`,
      { mode: 0o755 },
    );
  }
  const asExecutables = {
    PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
    FAKE_DIR: dir,
  };
  return {
    asExecutables,
    inProcess: {
      ...asExecutables,
      NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
      BUN_OPTIONS: `--preload=${preload}`,
    },
  };
};

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const resolved = (command: string, path: string): string | undefined =>
  command.includes("/")
    ? command
    : path
        .split(delimiter)
        .map((dir) => join(dir, command))
        .find(isExecutable);

type SpawnOptions = {
  readonly cwd?: string;
  readonly input?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
};

export const answerInProcess = (bin: string, fakes: Fakes): void => {
  const childProcess = process.getBuiltinModule("node:child_process");
  const start = childProcess.spawnSync;
  const spawnSync = (command: string, args: readonly string[], options: SpawnOptions) => {
    const env = options.env ?? process.env;
    const file = resolved(command, env["PATH"] ?? "");
    if (file === undefined || dirname(file) !== bin) {
      return start(command, args, options);
    }
    const name = basename(file);
    const answer = answerOf(fakes, name, {
      args,
      input: options.input ?? "",
      cwd: realpathSync(options.cwd ?? process.cwd()),
      env,
    });
    if (answer.holdMs !== undefined) {
      throw new Error(`${name} holds its process, so it has to be started as an executable`);
    }
    return {
      status: answer.code,
      signal: null,
      stdout: Buffer.from(answer.stdout),
      stderr: Buffer.from(answer.stderr),
    };
  };
  Object.assign(childProcess, { spawnSync });
  syncBuiltinESMExports();
};

export const answerAsExecutable = (fakes: Fakes, name: string): void => {
  const answer = answerOf(fakes, name, {
    args: process.argv.slice(2),
    input: readFileSync(0, "utf8"),
    cwd: process.cwd(),
    env: process.env,
  });
  process.stdout.write(answer.stdout);
  process.stderr.write(answer.stderr);
  process.exitCode = answer.code;
  if (answer.holdMs !== undefined) {
    setTimeout(() => {}, answer.holdMs);
  }
};
