import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { Fake, FakeAnswer, FakeCall, Fakes } from "../helpers/fake-commands.ts";

export const statePath = (dir: string): string => join(dir, "state.json");
export const callsPath = (dir: string): string => join(dir, "calls.log");

export type FakeComment = {
  readonly body: string;
  readonly url: string;
  readonly viewerDidAuthor: boolean;
};

export type FakeIssue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly body: string;
  readonly comments: readonly FakeComment[];
};

export type FakePull = Omit<FakeIssue, "comments"> & {
  readonly closes: readonly { readonly repository: string; readonly number: number }[];
};

export type FakeState = {
  readonly ac: number | null;
  readonly source: string;
  readonly gh: string;
  readonly auth: boolean;
  readonly repo: boolean;
  readonly heights: readonly string[];
  readonly chromeExit: number;
  readonly cuts: "nothing" | "dom" | "image" | "no image";
  readonly issues: readonly FakeIssue[];
  readonly pulls: readonly FakePull[];
  readonly sources: readonly FakeIssue[];
  readonly nextComment: number;
  readonly down: "nothing" | "pr view" | "issue view" | "issue comment" | "api -X";
  readonly refusedUploads?: readonly string[];
  readonly dropsEdits?: boolean;
  readonly editedMeanwhile?: { readonly url: string; readonly from: string; readonly to: string };
};

export type Call = {
  readonly name: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly input: string;
  readonly memoryOff: string | null;
  readonly files: Readonly<Record<string, string>>;
};

const LINK = "a symlink";

const filesUnder = (dir: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((found) => {
      const path = join(found.parentPath, found.name);
      return found.isDirectory()
        ? []
        : [[relative(dir, path), found.isSymbolicLink() ? LINK : readFileSync(path, "utf8")]];
    }),
  );

const dirOf = (call: FakeCall): string => call.env["FAKE_DIR"] ?? "";

const opened = (name: string, call: FakeCall, files: Call["files"] = {}): FakeState => {
  const recorded: Call = {
    name,
    args: call.args,
    cwd: call.cwd,
    input: call.input,
    memoryOff: call.env["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] ?? null,
    files,
  };
  appendFileSync(callsPath(dirOf(call)), `${JSON.stringify(recorded)}\n`);
  return JSON.parse(readFileSync(statePath(dirOf(call)), "utf8")) as FakeState;
};

const save = (call: FakeCall, state: FakeState): void => {
  writeFileSync(statePath(dirOf(call)), JSON.stringify(state));
};

const printed = (stdout: string): FakeAnswer => ({ code: 0, stdout, stderr: "" });
const json = (value: unknown): FakeAnswer => printed(`${JSON.stringify(value)}\n`);
const failed = (message: string): FakeAnswer => ({ code: 1, stdout: "", stderr: `${message}\n` });

const withBody = (state: FakeState, url: string, change: (body: string) => string): FakeState => {
  const changed = <T extends { readonly url: string; readonly body: string }>(one: T): T =>
    one.url === url ? { ...one, body: change(one.body) } : one;
  return {
    ...state,
    issues: state.issues.map(changed),
    pulls: state.pulls.map(changed),
    sources: state.sources.map(changed),
  };
};

const pmset: Fake = (call) => {
  const state = opened("pmset", call);
  const said = call.args.join(" ");
  if (said === "-g custom") {
    const onAc =
      state.ac === null ? "" : `AC Power:\n displaysleep 180\n sleep                ${state.ac}\n`;
    return printed(`Battery Power:\n sleep                1\n${onAc}`);
  }
  if (said === "-g batt") {
    return printed(`Now drawing from '${state.source}'\n -InternalBattery-0\t100%\n`);
  }
  return failed(`unexpected pmset ${said}`);
};

const isPng = (file: string): boolean =>
  readFileSync(file).subarray(1, 4).equals(Buffer.from("PNG"));

const gh: Fake = (call) => {
  const state = opened("gh", call);
  const { args } = call;
  const said = args.join(" ");
  const valueOf = (flag: string): string => args[args.indexOf(flag) + 1] ?? "";
  if (said === "--version") {
    return printed(`gh version ${state.gh} (2026-09-15)\n`);
  }
  if (said === "auth status") {
    return state.auth ? printed("") : failed("You are not logged into any GitHub hosts.");
  }
  if (said === "repo view --json nameWithOwner") {
    return state.repo ? json({ nameWithOwner: "o/r" }) : failed("no git remotes found");
  }
  if (args[0] === "issue" && args[1] === "list") {
    return json(state.issues);
  }
  if (state.down === `${args[0]} ${args[1]}`) {
    return failed("error connecting to api.github.com");
  }
  if (args[0] === "pr" && args[1] === "view") {
    const pull = state.pulls.find((one) => [String(one.number), one.url].includes(args[2] ?? ""));
    if (pull === undefined) {
      return failed(
        `GraphQL: Could not resolve to a PullRequest with the number of ${args[2]}. (repository.pullRequest)`,
      );
    }
    const { closes, ...shown } = pull;
    return json({
      ...shown,
      closingIssuesReferences: closes.map(({ repository, number }) => {
        const [login, name] = repository.split("/");
        const url = `https://github.com/${repository}/issues/${number}`;
        return { number, url, repository: { name, owner: { login } } };
      }),
    });
  }
  if (args[0] === "issue" && args[1] === "view") {
    const source = [...state.sources, ...state.issues, ...state.pulls].find((one) =>
      [String(one.number), one.url].includes(args[2] ?? ""),
    );
    return source === undefined ? failed(`no issue ${args[2]}`) : json(source);
  }
  if (args[1] === "edit") {
    const url = args[2] ?? "";
    const image = valueOf("--attach");
    const known = args[0] === "pr" ? state.pulls : [...state.issues, ...state.sources];
    if (!known.some((one) => one.url === url) || !isPng(resolve(call.cwd, image))) {
      return failed(`cannot edit ${url} with ${image}`);
    }
    if (state.refusedUploads?.includes(image) === true) {
      return failed(`failed to upload ${image}`);
    }
    const body = call.input.replace(image, "https://github.com/user-attachments/assets/1");
    if (state.dropsEdits !== true) {
      save(
        call,
        withBody(state, url, () => body),
      );
    }
    return printed(`${url}\n`);
  }
  if (args[0] === "issue" && args[1] === "comment") {
    const text = readFileSync(resolve(call.cwd, valueOf("--body-file")), "utf8");
    const [image = ""] = valueOf("--attach").split("#");
    if (!isPng(resolve(call.cwd, image))) {
      return failed("no image");
    }
    const body = text.replace(image, "https://github.com/user-attachments/assets/1");
    save(call, {
      ...state,
      nextComment: state.nextComment + 1,
      issues: state.issues.map((issue) => {
        const url = `${issue.url}#issuecomment-${state.nextComment}`;
        return issue.url === args[2]
          ? { ...issue, comments: [...issue.comments, { body, url, viewerDidAuthor: true }] }
          : issue;
      }),
    });
    return printed("");
  }
  const id = /^api -X DELETE repos\/o\/r\/issues\/comments\/(\d+)$/u.exec(said)?.[1];
  if (id !== undefined) {
    save(call, {
      ...state,
      issues: state.issues.map((issue) => ({
        ...issue,
        comments: issue.comments.filter(({ url }) => !url.endsWith(`#issuecomment-${id}`)),
      })),
    });
    return printed("");
  }
  return failed(`unexpected gh ${said}`);
};

export const titleIn = (files: Call["files"]): string =>
  /^# #\d+ (.*)/u.exec(files["material/decision-issue.md"] ?? "")?.[1] ?? "";

const claude: Fake = (call) => {
  const files = filesUnder(call.cwd);
  opened("claude", call, files);
  const said = call.args.join(" ");
  if (said.includes("--model sonnet")) {
    const title = titleIn(files);
    if (title.includes("broken")) {
      return failed("the model is down");
    }
    const before = files["explanation.html"];
    const page =
      before === undefined ? `<!DOCTYPE html><title>t</title><p>${title}` : `${before}, shorter`;
    writeFileSync(join(call.cwd, "explanation.html"), page);
    return json({
      structured_output: {
        verdict: before !== undefined || title.includes("risky") ? "look" : "close",
        line: `Because of ${page.slice(page.indexOf("<p>") + 3)}`,
      },
    });
  }
  return failed(`unexpected claude ${said}`);
};

const pngOf = (width: number, height: number): Buffer => {
  const size = Buffer.alloc(8);
  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
    size,
    Buffer.from("08020000000000000000000000", "hex"),
    Buffer.from("49454e44ae426082", "hex"),
  ]);
};

const chrome: Fake = (call) => {
  const state = opened("chrome", call);
  const ended = (stdout: string): FakeAnswer => ({
    code: state.chromeExit,
    stdout,
    stderr:
      state.chromeExit === 0 ? "" : "Teardown watchdog expired; recording dump and terminating.",
  });
  const valueOf = (flag: string): string | undefined =>
    call.args.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1);
  if (call.args.includes("--dump-dom")) {
    const [height = "900", ...later] = state.heights;
    save(call, { ...state, heights: later });
    const dom = `<html><head><title>${height}</title></head></html>`;
    return ended(state.cuts === "dom" ? dom.slice(0, -9) : dom);
  }
  const shot = valueOf("--screenshot");
  if (shot === undefined) {
    return failed(`unexpected chrome ${call.args.join(" ")}`);
  }
  if (state.cuts !== "no image") {
    const png = pngOf(960, Number(valueOf("--window-size")?.split(",")[1]) * 2);
    writeFileSync(resolve(call.cwd, shot), state.cuts === "image" ? png.subarray(0, -6) : png);
  }
  const edit = state.editedMeanwhile;
  if (edit !== undefined) {
    save(
      call,
      withBody(state, edit.url, (body) => body.replace(edit.from, edit.to)),
    );
  }
  return ended("");
};

export const fakes: Fakes = { pmset, gh, claude, chrome };
