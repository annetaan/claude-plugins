import { statSync } from "node:fs";
import type { RunResult } from "./command.ts";
import { callOf, helpOf, usageOf, type Form, type Kind, type Read } from "./pure/arguments.ts";
import { ended, entry, UsageError, type ExitCodes, type Output } from "./status.ts";

export const settled = <T>(read: Read<T>): T => {
  if ("problem" in read) {
    throw new UsageError(read.problem);
  }
  return read.value;
};

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

export const existingFile = (name: string): Kind<string> => ({
  shown: `<${name}>`,
  read: (path) => (isFile(path) ? { value: path } : { problem: `no such file: ${path}` }),
});

const outputOf = (form: Form<Output>, words: readonly string[]): Output =>
  words.length === 1 && (words[0] === "--help" || words[0] === "-h")
    ? helpOf(form)
    : settled(callOf(form, words)).run();

export const called = (
  form: Form<Output>,
  words: readonly string[],
  codes?: ExitCodes,
): RunResult =>
  ended(form.script, usageOf(form, words), (given) => outputOf(form, given), words, codes);

export const start = (url: string, form: Form<Output>, codes?: ExitCodes): void => {
  const words = process.argv.slice(2);
  entry(url, form.script, usageOf(form, words), (given) => outputOf(form, given), codes);
};
