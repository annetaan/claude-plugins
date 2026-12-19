import { run } from "./command.ts";
import { heldAlone, issueRunBy, type CoreDetail } from "./pure/drive-terminal.ts";
import { Failure } from "./status.ts";

export const driveIssue = (): number | null => {
  const self = process.env["HC_TERMINAL_ID"];
  if (self === undefined || self === "") {
    return null;
  }
  const result = run(["hc", "get", "--json", self]);
  if (result.code !== 0) {
    throw new Failure(`hc get ${self} failed: ${result.stderr.trim()}`);
  }
  return issueRunBy(JSON.parse(result.stdout) as CoreDetail);
};

const readApi = <T>(main: string, path: string): T => {
  const result = run(["gh", "api", path], { cwd: main });
  if (result.code !== 0) {
    throw new Failure(`gh api ${path} failed: ${result.stderr.trim()}`);
  }
  return JSON.parse(result.stdout) as T;
};

export const stillHeld = (main: string, repo: string, n: number): boolean => {
  const { login } = readApi<{ readonly login: string }>(main, "user");
  const issue = readApi<{
    readonly assignees: readonly { readonly login: string }[];
    readonly labels: readonly { readonly name: string }[];
  }>(main, `repos/${repo}/issues/${n}`);
  return heldAlone(
    {
      assignees: issue.assignees.map((assignee) => assignee.login),
      labels: issue.labels.map((label) => label.name),
    },
    login,
  );
};
