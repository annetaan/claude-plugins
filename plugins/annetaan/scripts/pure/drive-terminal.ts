export type AgentState = "idle" | "working" | "blocked" | "done" | "error";

export type Role = "drive" | "run" | "deps";

export const ROLE_LABEL = "annetaan.ex-drive";
export const ISSUE_LABEL = "annetaan.ex-drive.issue";

export type CoreDetail = {
  readonly address: string;
  readonly argv?: readonly string[];
  readonly created_ms: number;
  readonly state?: string;
  readonly status?: {
    readonly state?: AgentState | null;
    readonly kind?: string | null;
    readonly msg?: string;
  } | null;
  readonly status_ms?: number | null;
  readonly turn?: number;
  readonly labels?: Readonly<Record<string, string>>;
};

export const roleOf = (detail: CoreDetail): Role | null => {
  const role = detail.labels?.[ROLE_LABEL];
  return role === "drive" || role === "run" || role === "deps" ? role : null;
};

export const issueRunBy = (detail: CoreDetail): number | null => {
  const issue = detail.labels?.[ISSUE_LABEL];
  return roleOf(detail) === "run" && issue !== undefined ? Number(issue) : null;
};

export type HeldView = {
  readonly assignees: readonly string[];
  readonly labels: readonly string[];
};

export const heldAlone = (issue: HeldView, login: string): boolean =>
  issue.assignees.length === 1 &&
  issue.assignees[0]?.toLowerCase() === login.toLowerCase() &&
  issue.labels.includes("driving") &&
  (!issue.labels.includes("doing") || issue.labels.includes("project"));
