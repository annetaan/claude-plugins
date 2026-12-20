import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { RunResult } from "./command.ts";

export type StatusObject = Readonly<Record<string, unknown>> & { readonly status: string };

export const statusLine = (fields: StatusObject): string => `${JSON.stringify(fields)}\n`;

export class Failure extends Error {}

export class Stopped extends Error {
  readonly fields: StatusObject;

  constructor(fields: StatusObject) {
    super(typeof fields["message"] === "string" ? fields["message"] : fields.status);
    this.fields = fields;
  }
}

export const stop = (
  reason: string,
  message: string,
  extra: Readonly<Record<string, unknown>> = {},
): never => {
  throw new Stopped({ status: "stop", reason, message, ...extra });
};

export class UsageError extends Error {}

export type Output = string | { readonly out: string; readonly code: number };

export type ExitCodes = { readonly usage: number; readonly failure: number };

const started = (url: string): boolean => {
  const argv1 = process.argv[1];
  if (argv1 === undefined) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(url)) === realpathSync(argv1);
  } catch {
    return false;
  }
};

export const ended = (
  name: string,
  usage: string,
  main: (args: readonly string[]) => Output,
  args: readonly string[],
  codes: ExitCodes = { usage: 1, failure: 1 },
): RunResult => {
  try {
    const output = main(args);
    return typeof output === "string"
      ? { code: 0, stdout: output, stderr: "" }
      : { code: output.code, stdout: output.out, stderr: "" };
  } catch (error) {
    if (error instanceof Stopped) {
      return { code: 0, stdout: statusLine(error.fields), stderr: "" };
    }
    if (error instanceof UsageError) {
      const reason = error.message === "" ? "" : `${name}: ${error.message}\n`;
      return {
        code: codes.usage,
        stdout: "",
        stderr: `${usage.endsWith("\n") ? usage : `${usage}\n`}${reason}`,
      };
    }
    if (error instanceof Failure) {
      return { code: codes.failure, stdout: "", stderr: `${name}: ${error.message}\n` };
    }
    throw error;
  }
};

export const entry = (
  url: string,
  name: string,
  usage: string,
  main: (args: readonly string[]) => Output,
  codes?: ExitCodes,
): void => {
  if (!started(url)) {
    return;
  }
  const result = ended(name, usage, main, process.argv.slice(2), codes);
  if (result.stdout !== "") {
    process.stdout.write(result.stdout);
  }
  if (result.stderr !== "") {
    process.stderr.write(result.stderr);
  }
  process.exitCode = result.code;
};
