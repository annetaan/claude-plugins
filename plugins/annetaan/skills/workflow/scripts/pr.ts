import { run } from "../../../scripts/command.ts";
import { start } from "../../../scripts/command-line.ts";
import { command, matching, optional, type Form } from "../../../scripts/pure/arguments.ts";
import { statusLine, stop, type Output } from "../../../scripts/status.ts";
import { located } from "../../../scripts/worktrees.ts";

const prInfo = (main: string, number: number): Readonly<Record<string, unknown>> => {
  const r = run(
    [
      "gh",
      "pr",
      "view",
      String(number),
      "--json",
      "number,state,url,title,headRefName,baseRefName,isCrossRepository",
    ],
    { cwd: main },
  );
  if (r.code !== 0) {
    stop("unknown", `cannot read pull request #${number}: ${r.stderr.trim()}`);
  }
  const p = JSON.parse(r.stdout) as {
    readonly number: number;
    readonly state: string;
    readonly url: string;
    readonly title: string;
    readonly headRefName: string;
    readonly baseRefName: string;
    readonly isCrossRepository: boolean;
  };
  const info = {
    number: p.number,
    url: p.url,
    title: p.title,
    head: p.headRefName,
    base: p.baseRefName,
  };
  if (p.state !== "OPEN") {
    stop("not-open", `pull request #${p.number} is ${p.state.toLowerCase()}`, { pr: info });
  }
  if (p.isCrossRepository) {
    stop(
      "fork",
      `pull request #${p.number} comes from a fork, and its branch cannot be pushed from here`,
      { pr: info },
    );
  }
  return info;
};

const lookup = (number: number | null): string => {
  const main = located();
  if (number !== null) {
    return statusLine({ status: "ok", pr: prInfo(main, number) });
  }
  const r = run(
    [
      "gh",
      "pr",
      "list",
      "--author",
      "@me",
      "--state",
      "open",
      "--limit",
      "100",
      "--json",
      "number,title,url,headRefName,baseRefName,mergeable",
    ],
    { cwd: main },
  );
  if (r.code !== 0) {
    stop("gh", `cannot list the open pull requests: ${r.stderr.trim()}`);
  }
  const listedPrs = JSON.parse(r.stdout) as readonly {
    readonly number: number;
    readonly title: string;
    readonly url: string;
    readonly headRefName: string;
    readonly baseRefName: string;
    readonly mergeable: string;
  }[];
  const candidates = listedPrs
    .filter((p) => p.mergeable === "CONFLICTING")
    .map((p) => ({
      number: p.number,
      title: p.title,
      url: p.url,
      head: p.headRefName,
      base: p.baseRefName,
    }))
    .toSorted((a, b) => a.number - b.number);
  return statusLine({ status: "pick", candidates });
};

const FORM: Form<Output> = {
  script: "pr",
  lead: `Every subcommand prints one JSON object with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.`,
  commands: {
    lookup: command({
      about: "The open pull request <number>, or the open pull requests of the user that conflict.",
      takes: {
        number: optional(
          matching(
            "<number>",
            (word) => (/^\d+$/.test(word) ? Number(word) : null),
            "a pull request number",
          ),
        ),
      },
      flags: {},
      run: ({ number }) => lookup(number),
    }),
  },
  tail: "",
};

start(import.meta.url, FORM);
