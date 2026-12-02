import { readFileSync } from "node:fs";
import { run } from "./command.ts";
import { parseCommand, readOutcome, resumeArgs, startArgs } from "./pure/agy-agent.ts";
import { entry, statusLine, UsageError } from "./status.ts";

const USAGE = `usage: agy-agent.sh start --cwd <dir> --prompt-file <file>              run the Antigravity CLI agy on the prompt
                                                                       in <file>, in <dir>, with the preamble in front
       agy-agent.sh resume --id <id> --cwd <dir> --prompt-file <file>  send the prompt in <file> to agy's conversation
                                                                       <id>, in <dir>
Every subcommand prints one JSON object with "status" ok, unavailable or error, and exits 0.
Exit 1 means a usage error, or the prompt file cannot be read.
`;

const readPrompt = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    throw new UsageError(
      `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
};

const main = (args: readonly string[]): string => {
  const command = parseCommand(args);
  if (command.kind === "usage") {
    throw new UsageError(command.problem);
  }
  const prompt = readPrompt(command.promptFile);
  const vector = command.kind === "start" ? startArgs(prompt) : resumeArgs(command.id, prompt);
  return statusLine(readOutcome(run(["agy", ...vector], { cwd: command.cwd })));
};

entry(import.meta.url, "agy-agent", USAGE, main);
