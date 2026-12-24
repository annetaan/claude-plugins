import { environment, run, saidBy, wasCutOff } from "./command.ts";
import { refusalOf, structuredOf } from "./pure/claude-answer.ts";

export type Asked = {
  readonly flags: readonly string[];
  readonly schema: string;
  readonly prompt: string;
  readonly cwd: string;
  readonly timeoutMs: number;
};

export const askClaude = ({
  flags,
  schema,
  prompt,
  cwd,
  timeoutMs,
}: Asked): { readonly answer: unknown } | { readonly failure: string } => {
  const result = run(
    [
      "claude",
      "-p",
      ...flags,
      "--strict-mcp-config",
      "--setting-sources",
      "",
      "--no-session-persistence",
      "--json-schema",
      schema,
      "--output-format",
      "json",
    ],
    {
      cwd,
      input: prompt,
      env: environment({ CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" }),
      timeoutMs,
    },
  );
  if (wasCutOff(result)) {
    return { failure: saidBy({ ...result, stdout: "" }) };
  }
  const answer = structuredOf(result.stdout);
  if (answer === null) {
    return { failure: refusalOf(result.stdout) ?? saidBy(result) };
  }
  return result.code === 0 ? { answer } : { failure: saidBy(result) };
};
