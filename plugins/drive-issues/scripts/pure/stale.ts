import type { DepsRecord } from "./deps-record.ts";
import type { SkillEntry } from "./drive-settings.ts";
import { needsLabel } from "./skill-labels.ts";

type Judgeable = {
  readonly inSet: boolean;
  readonly labels: readonly string[];
  readonly fingerprint: string;
  readonly record: Pick<DepsRecord, "fingerprint"> | null;
};

export const isJudged = ({
  record,
  fingerprint,
}: Pick<Judgeable, "record" | "fingerprint">): boolean => record?.fingerprint === fingerprint;

export const isStale = (issue: Judgeable, skills: readonly SkillEntry[]): boolean =>
  issue.inSet && (!isJudged(issue) || needsLabel(issue.labels, skills));
