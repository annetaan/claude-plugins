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
    readonly app?: string;
    readonly state?: AgentState | null;
    readonly kind?: string | null;
    readonly msg?: string;
  } | null;
  readonly status_ms?: number | null;
  readonly labels?: Readonly<Record<string, string>>;
};

export const roleOf = (detail: CoreDetail): Role | null => {
  const role = detail.labels?.[ROLE_LABEL];
  return role === "drive" || role === "run" || role === "deps" ? role : null;
};
