import { createHash } from "node:crypto";
import type { AgentState } from "../../../../scripts/pure/drive-terminal.ts";
import type { Percent } from "../../../../scripts/pure/room.ts";
import type { LeftIssue } from "./deal.ts";
import type { DriveTerminal, Start } from "./herdr.ts";
import type { Wait } from "./pick.ts";
import type { ReturnOutcome } from "./return-comment.ts";

export type Listing = {
  readonly kind: DriveTerminal["kind"];
  readonly issue: number | null;
  readonly url: string | null;
  readonly terminal: string;
};

export type Started = Start & { readonly terminal: string; readonly session: string };

export type Returned = Listing & { readonly outcome: ReturnOutcome };

export type Going = Listing & { readonly status: AgentState | "none" };

export type Merged = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly closes: readonly string[];
  readonly decisions: readonly string[];
};

export type Decision = { readonly number: number; readonly title: string; readonly url: string };

export type Digest = {
  readonly since: string;
  readonly merged: readonly Merged[];
  readonly decisions: readonly Decision[];
  readonly waits: readonly Wait[];
};

export type HeldWhy =
  | {
      readonly reason: "usage";
      readonly until: string;
      readonly fiveHour: Percent | null;
      readonly sevenDay: Percent;
    }
  | { readonly reason: "unread"; readonly until: string };

type Shown = { readonly number: number; readonly url: string };

type Events = {
  readonly closed: readonly Listing[];
  readonly returned: readonly Returned[];
  readonly superseded: readonly Listing[];
};

export type Report =
  | ({
      readonly status: "going";
      readonly runs: number;
      readonly started: readonly Started[];
      readonly left: readonly LeftIssue[];
    } & Events & { readonly going: readonly Going[]; readonly dashboard: Shown })
  | ({
      readonly status: "waiting";
      readonly runs: number;
      readonly left: readonly LeftIssue[];
    } & Events & { readonly dashboard: Shown })
  | ({ readonly status: "held"; readonly runs: number; readonly keep: number } & HeldWhy &
      Events & { readonly going: readonly Going[]; readonly dashboard: Shown })
  | ({ readonly status: "idle"; readonly runs: number; readonly started: readonly [] } & Events & {
        readonly dashboard: Shown;
        readonly digest: Digest;
      });

const stateOf = (report: Report): unknown => {
  switch (report.status) {
    case "going":
    case "waiting":
      return { status: report.status, left: report.left };
    case "held":
      return {
        status: report.status,
        reason: report.reason,
        keep: report.keep,
        until: report.reason === "usage" ? report.until : null,
      };
    case "idle":
      return {
        status: report.status,
        merged: report.digest.merged,
        decisions: report.digest.decisions,
        waits: report.digest.waits,
      };
  }
};

export const reportKeyOf = (report: Report): string =>
  createHash("sha256")
    .update(JSON.stringify(stateOf(report)))
    .digest("hex");

export const hasEvents = (report: Report): boolean =>
  report.closed.length > 0 ||
  report.returned.length > 0 ||
  report.superseded.length > 0 ||
  (report.status === "going" && report.started.length > 0);
