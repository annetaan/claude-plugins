import { readFileSync } from "node:fs";
import { run } from "./command.ts";
import { start } from "./command-line.ts";
import { readOutcome, resumeArgs, startArgs } from "./pure/agy-agent.ts";
import { command, optional, required, text, type Form } from "./pure/arguments.ts";
import { statusLine, UsageError, type Output } from "./status.ts";

const readPrompt = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    throw new UsageError(
      `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
};

const answered = (cwd: string, vector: readonly string[]): string =>
  statusLine(readOutcome(run(["agy", ...vector], { cwd })));

const FORM: Form<Output> = {
  script: "agy-agent",
  lead: `Every subcommand prints one JSON object with "status" ok, unavailable or error, and exits 0.
Exit 1 means a usage error, or the prompt file cannot be read.`,
  commands: {
    start: command({
      about:
        "Run the Antigravity CLI agy on the prompt in <file>, in <dir>, with the preamble in front. --model names\nthe model agy runs, and without it agy uses its own setting.",
      takes: {},
      flags: {
        "--cwd": required(text("dir")),
        "--prompt-file": required(text("file")),
        "--model": optional(text("model")),
      },
      run: (given) =>
        answered(given["--cwd"], startArgs(readPrompt(given["--prompt-file"]), given["--model"])),
    }),
    resume: command({
      about: "Send the prompt in <file> to agy's conversation <id>, in <dir>.",
      takes: {},
      flags: {
        "--id": required(text("id")),
        "--cwd": required(text("dir")),
        "--prompt-file": required(text("file")),
      },
      run: (given) =>
        answered(given["--cwd"], resumeArgs(given["--id"], readPrompt(given["--prompt-file"]))),
    }),
  },
  tail: `How a skill runs one of its agents on agy, when runners.<role> of settings.sh show is agy:
  1. Write the prompt the Agent call would carry to a file, and run start with the <dir> and the file the skill
     names, in place of the Agent call, with run_in_background: true, waiting for its exit.
  2. ok: text is the agent's report. Keep conversationId for as long as the skill would keep the agent alive.
  3. unavailable or error from start: print one line, <role>: agy <status>: <reason>, then make the Agent call
     with its fallback. The rest of the skill talks to that agent with SendMessage.
  4. Each later turn the skill would send with SendMessage goes to a file of its own, numbered as the skill says,
     and through resume.
  5. unavailable or error from resume: quote reason and stop as the skill says for that turn.
  6. A non-zero exit of agy-agent.sh: quote its message and stop as the skill says.
  7. runners.<role> claude: make the Agent call with its fallback, and run nothing of agy.
  When the skill names a stop for a changed tree, keep the output of git status --porcelain in <dir> before each
  start and resume, and run it again after: a difference stops as the skill says, naming the paths.
  The level's model and effort are never passed to agy. A call whose printed entry has runner agy goes to start with
  the model of that entry as --model, and the skill says what follows unavailable or error in place of step 3.`,
};

start(import.meta.url, FORM);
