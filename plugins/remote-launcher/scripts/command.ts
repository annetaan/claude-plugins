import { spawnSync } from "node:child_process";
import { constants } from "node:os";

export type RunResult = { readonly code: number; readonly stdout: string; readonly stderr: string };

const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

const decoded = (bytes: Buffer | null): string => (bytes === null ? "" : decoder.decode(bytes));

const signalCode = (signal: NodeJS.Signals): number => 128 + (constants.signals[signal] ?? 0);

export const run = (argv: readonly string[]): RunResult => {
  const [command, ...args] = argv;
  if (command === undefined) {
    return { code: 127, stdout: "", stderr: "no command given" };
  }
  const result = spawnSync(command, args, {
    input: "",
    maxBuffer: Infinity,
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (result.error !== undefined && result.status === null && result.signal === null) {
    return { code: 127, stdout: decoded(result.stdout), stderr: result.error.message };
  }
  const code = result.signal === null ? (result.status ?? 0) : signalCode(result.signal);
  return { code, stdout: decoded(result.stdout), stderr: decoded(result.stderr) };
};
