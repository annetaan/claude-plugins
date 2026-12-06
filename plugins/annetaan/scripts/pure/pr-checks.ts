export type JsonObject = Readonly<Record<string, unknown>>;

export type RuleFacts = {
  readonly ruleset: readonly unknown[] | null;
  readonly protected: unknown;
  readonly classic: JsonObject | null;
  readonly codeowners: boolean;
  readonly view: JsonObject;
};

export type MergeRules = {
  readonly selfMerge: "ok" | "unknown";
  readonly blockedBy: readonly string[];
  readonly requiredChecks: "yes" | "no" | "unknown";
  readonly mergeMethod: string | null;
};

export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const field = (value: unknown, key: string): unknown =>
  isObject(value) ? value[key] : undefined;

const truthy = (value: unknown): boolean =>
  !(
    value === undefined ||
    value === null ||
    value === false ||
    value === 0 ||
    value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    (isObject(value) && Object.keys(value).length === 0)
  );

const count = (value: unknown): number => (typeof value === "number" ? value : 0);

const METHODS: readonly (readonly [string, string])[] = [
  ["squash", "squashMergeAllowed"],
  ["merge", "mergeCommitAllowed"],
  ["rebase", "rebaseMergeAllowed"],
];

export const mergeRules = (facts: RuleFacts): MergeRules => {
  const rulesRead = facts.ruleset !== null;
  const rules = (facts.ruleset ?? []).map((rule) => (isObject(rule) ? rule : {}));
  const types = rules.map((rule) => rule["type"]);
  const prs = rules
    .filter((rule) => rule["type"] === "pull_request")
    .map((rule) => (isObject(rule["parameters"]) ? rule["parameters"] : {}));
  const classic = facts.classic !== null && truthy(facts.classic) ? facts.classic : null;
  const blockedBy = [
    ...(prs.some((p) => count(p["required_approving_review_count"]) > 0) ? ["rule-approvals"] : []),
    ...(facts.codeowners && prs.some((p) => truthy(p["require_code_owner_review"]))
      ? ["rule-code-owners"]
      : []),
    ...(types.includes("merge_queue") ? ["merge-queue"] : []),
    ...(classic !== null && count(classic["requiredApprovingReviewCount"]) > 0
      ? ["classic-approvals"]
      : []),
    ...(classic !== null && facts.codeowners && truthy(classic["requiresCodeOwnerReviews"])
      ? ["classic-code-owners"]
      : []),
  ];
  const classicKnown = facts.protected === false || facts.classic !== null;
  const known = rulesRead && classicKnown;
  const requiredChecks =
    types.includes("required_status_checks") ||
    (classic !== null && truthy(classic["requiresStatusChecks"]))
      ? "yes"
      : known
        ? "no"
        : "unknown";
  let methods = METHODS.filter(([, flag]) => truthy(facts.view[flag])).map(([method]) => method);
  if (types.includes("required_linear_history")) {
    methods = methods.filter((m) => m !== "merge");
  }
  for (const p of prs) {
    const allowed = p["allowed_merge_methods"];
    if (Array.isArray(allowed) && allowed.length > 0) {
      methods = methods.filter((m) => allowed.includes(m));
    }
  }
  return {
    selfMerge: known ? "ok" : "unknown",
    blockedBy,
    requiredChecks,
    mergeMethod: methods[0] ?? null,
  };
};

export type Check = { readonly name: string; readonly bucket: string; readonly link: string };

export type Verdict = "fail" | "pending" | "pass";

export const verdict = (checks: readonly Check[]): Verdict =>
  checks.some((c) => c.bucket === "fail" || c.bucket === "cancel")
    ? "fail"
    : checks.some((c) => c.bucket === "pending")
      ? "pending"
      : "pass";

const DRIVER_MARGIN_MS = 5 * 60 * 1000;

export type DeadlineFacts = {
  readonly start: number;
  readonly settleStart: number;
  readonly ceilingSeconds: number;
  readonly driverMs: string | undefined;
};

export const settleDeadline = (facts: DeadlineFacts): number => {
  const ceiling = facts.settleStart + facts.ceilingSeconds * 1000;
  const driver =
    facts.driverMs !== undefined && /^\d+$/u.test(facts.driverMs) ? Number(facts.driverMs) : 0;
  return driver > 0 ? Math.min(ceiling, facts.start + driver - DRIVER_MARGIN_MS) : ceiling;
};

const MERGE_FLAGS: readonly string[] = ["--wait", "--ceiling"];

export const mergeFlags = (rest: readonly string[]): Readonly<Record<string, string>> | null => {
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i] ?? "";
    const value = rest[i + 1];
    if (value === undefined || !MERGE_FLAGS.includes(flag) || flag in flags) {
      return null;
    }
    flags[flag] = value;
  }
  return flags;
};

export const checkList = (rows: unknown): readonly Check[] | null => {
  if (!Array.isArray(rows)) {
    return null;
  }
  const checks: Check[] = [];
  for (const row of rows) {
    if (!isObject(row) || typeof row["name"] !== "string" || typeof row["bucket"] !== "string") {
      return null;
    }
    const link = row["link"];
    checks.push({
      name: row["name"],
      bucket: row["bucket"],
      link: typeof link === "string" ? link : "",
    });
  }
  return checks;
};
