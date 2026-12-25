export type AgentState = "idle" | "working" | "blocked" | "done" | "error";

export type Role = "drive" | "run" | "deps";

export const ROLE_LABEL = "drive-issues.role";
export const ISSUE_LABEL = "drive-issues.issue";
export const CLONE_LABEL = "drive-issues.clone";

export type CoreDetail = {
  readonly address: string;
  readonly argv?: readonly string[];
  readonly created_ms: number;
  readonly pid?: number;
  readonly foreground?: { readonly name: string; readonly pid: number } | null;
  readonly state?: string;
  readonly status?: {
    readonly app?: string;
    readonly state?: AgentState | null;
    readonly kind?: string | null;
    readonly msg?: string;
  } | null;
  readonly status_ms?: number | null;
  readonly labels?: Readonly<Record<string, string>>;
};

export const roleOf = (detail: Pick<CoreDetail, "labels">): Role | null => {
  const role = detail.labels?.[ROLE_LABEL];
  return role === "drive" || role === "run" || role === "deps" ? role : null;
};

export const otherProgramOf = ({
  pid,
  foreground,
}: Pick<CoreDetail, "pid" | "foreground">): string | null =>
  foreground === undefined || foreground === null || foreground.pid === pid
    ? null
    : foreground.name;
