import { run } from "./command.ts";
import { runOk } from "./open-issues.ts";
import {
  lowestKept,
  resolveDashboard,
  type DashboardComment,
  type KeptDashboard,
} from "./pure/dashboards.ts";
import { splitLines } from "./pure/text.ts";
import { Failure } from "./status.ts";

export type DashboardSpec = {
  readonly label: string;
  readonly title: string;
  readonly color: string;
  readonly description: string;
  readonly marker: string;
  readonly body: string;
};

export type Dashboard = { readonly number: number; readonly url: string; readonly body: string };

const gh = (args: readonly string[]): string => runOk(["gh", ...args]);

const parsed = <T>(text: string, what: string): T => {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Failure(`${what} did not print JSON: ${text.trim()}`);
  }
};

const jsonLines = <T>(text: string, what: string): readonly T[] =>
  text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => parsed<T>(line, what));

export const labelEnsured = (name: string, color: string, description: string): void => {
  const result = run([
    "gh",
    "label",
    "create",
    name,
    "--color",
    color,
    "--description",
    description,
  ]);
  if (result.code !== 0 && !result.stderr.includes("already exists")) {
    throw new Failure(`cannot create the label ${name}: ${result.stderr.trim()}`);
  }
};

const dashboardNumbers = (
  full: string,
  label: string,
  state: "open" | "closed",
): readonly number[] =>
  jsonLines<number>(
    gh([
      "api",
      "--paginate",
      `repos/${full}/issues?labels=${label}&state=${state}&per_page=100`,
      "--jq",
      ".[] | select(.pull_request == null) | .number",
    ]),
    "gh api issues",
  );

export const lowestOpenDashboard = (full: string, label: string): number | null => {
  const open = dashboardNumbers(full, label, "open");
  return open.length === 0 ? null : Math.min(...open);
};

const numberIn = (created: string): number =>
  Number.parseInt(
    (splitLines(created.trim()).at(-1) ?? "").replace(/\/+$/, "").split("/").at(-1) ?? "",
    10,
  );

const keptNumbers = (full: string, spec: DashboardSpec): KeptDashboard => {
  const open = dashboardNumbers(full, spec.label, "open");
  const found = resolveDashboard(
    open,
    open.length > 0 ? [] : dashboardNumbers(full, spec.label, "closed"),
  );
  if ("keep" in found) {
    return found;
  }
  if (found.action === "reopen") {
    gh(["issue", "reopen", String(found.number)]);
    return { keep: found.number, close: [] };
  }
  labelEnsured(spec.label, spec.color, spec.description);
  const created = numberIn(
    gh(["issue", "create", "--title", spec.title, "--label", spec.label, "--body", spec.body]),
  );
  return lowestKept(created, dashboardNumbers(full, spec.label, "open"));
};

export const keptDashboard = (full: string, spec: DashboardSpec): Dashboard => {
  const kept = keptNumbers(full, spec);
  for (const n of kept.close) {
    gh([
      "issue",
      "close",
      String(n),
      "--reason",
      "not planned",
      "--comment",
      `${spec.marker} Closed as a duplicate of #${kept.keep}.`,
    ]);
  }
  return parsed<Dashboard>(
    gh(["issue", "view", String(kept.keep), "--json", "number,url,body"]),
    "gh issue view",
  );
};

type RawComment = {
  readonly id: number;
  readonly login: string;
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
};

export const commentsOf = (full: string, n: number): readonly DashboardComment[] =>
  jsonLines<RawComment>(
    gh([
      "api",
      "--paginate",
      `repos/${full}/issues/${n}/comments`,
      "--jq",
      ".[] | {id, login: .user.login, body, created_at, updated_at}",
    ]),
    "gh api comments",
  ).map((c) => ({
    id: c.id,
    login: c.login,
    body: c.body,
    createdAtMs: Date.parse(c.created_at),
    updatedAtMs: Date.parse(c.updated_at),
  }));

export const commentPosted = (full: string, n: number, body: string): number =>
  Number(
    gh(["api", `repos/${full}/issues/${n}/comments`, "-f", `body=${body}`, "--jq", ".id"]).trim(),
  );

export const commentEdited = (full: string, id: number, body: string): void => {
  gh(["api", "-X", "PATCH", `repos/${full}/issues/comments/${id}`, "-f", `body=${body}`]);
};

export const commentDeleted = (full: string, id: number): void => {
  const result = run(["gh", "api", "-X", "DELETE", `repos/${full}/issues/comments/${id}`]);
  if (result.code !== 0 && !result.stderr.includes("HTTP 404")) {
    throw new Failure(`gh api -X DELETE comment ${id}: ${result.stderr.trim()}`);
  }
};

export const bodyOf = (n: number): string =>
  parsed<Pick<Dashboard, "body">>(
    gh(["issue", "view", String(n), "--json", "body"]),
    "gh issue view",
  ).body;

export const bodyEdited = (full: string, n: number, body: string): string =>
  gh([
    "api",
    "-X",
    "PATCH",
    `repos/${full}/issues/${n}`,
    "-f",
    `body=${body}`,
    "--jq",
    ".html_url",
  ]).trim();
