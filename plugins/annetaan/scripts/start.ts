import { worktreeList } from "./clone.ts";
import { run } from "./command.ts";
import { start } from "./command-line.ts";
import { command, present, type Form } from "./pure/arguments.ts";
import { requiredGh } from "./pure/gh-version.ts";
import { splitLines } from "./pure/text.ts";
import { statusLine, stop, type Output } from "./status.ts";
import { located } from "./worktrees.ts";

const check = (needsIssues: boolean): string => {
  const main = located();
  if (run(["git", "-C", main, "remote", "get-url", "origin"]).code !== 0) {
    stop("no-origin", "the clone has no remote named origin", { main });
  }
  const ghRun = run(["gh", "--version"]);
  if (ghRun.code === 127) {
    stop("gh", "gh is not installed", { main });
  }
  const gh = requiredGh(ghRun.stdout);
  if (gh.kind === "old") {
    return stop("gh", gh.message, { main });
  }
  const out = { main, gh: gh.version };
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    stop("gh-auth", `gh is not logged in: ${splitLines(auth.stderr.trim()).at(-1) ?? ""}`, out);
  }
  const view = run(
    ["gh", "repo", "view", "--json", "nameWithOwner,hasIssuesEnabled,defaultBranchRef"],
    {
      cwd: main,
    },
  );
  if (view.code !== 0) {
    stop("repo", `cannot read the repository on GitHub: ${view.stderr.trim()}`, out);
  }
  const repo = JSON.parse(view.stdout) as {
    readonly nameWithOwner: string;
    readonly hasIssuesEnabled: boolean;
    readonly defaultBranchRef?: { readonly name?: string } | null;
  };
  if (needsIssues && !repo.hasIssuesEnabled) {
    stop("issues-off", `issues are turned off in ${repo.nameWithOwner}`, out);
  }
  return statusLine({
    status: "ok",
    main,
    mainBranch: worktreeList(main)[0]?.branch ?? null,
    defaultBranch: repo.defaultBranchRef?.name ?? null,
    gh: out.gh,
  });
};

const FORM: Form<Output> = {
  script: "start",
  lead: `Every subcommand prints one JSON object with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.`,
  commands: {
    check: command({
      about:
        "Check the clone, gh and the repository, and with --issues that the repository has Issues turned on.",
      takes: {},
      flags: { "--issues": present },
      run: (given) => check(given["--issues"]),
    }),
  },
  tail: "",
};

start(import.meta.url, FORM);
