import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Fake, FakeAnswer, FakeCall, Fakes } from "./fake-commands.ts";

export const statePath = (dir: string): string => join(dir, "state.json");
export const callsPath = (dir: string): string => join(dir, "calls.log");

export type FakeIssue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string;
  readonly comments: readonly { readonly body: string }[];
};

export type FakeState = {
  readonly ac: number | null;
  readonly source: string;
  readonly gh: string;
  readonly auth: boolean;
  readonly repo: boolean;
  readonly eli5: boolean;
  readonly height: string;
  readonly chromeExit: number;
  readonly cuts: "nothing" | "dom" | "image" | "no image";
  readonly issues: readonly FakeIssue[];
};

export type Call = {
  readonly name: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly input: string;
  readonly memoryOff: string | null;
};

const dirOf = (call: FakeCall): string => call.env["FAKE_DIR"] ?? "";

const opened = (name: string, call: FakeCall): FakeState => {
  const recorded: Call = {
    name,
    args: call.args,
    cwd: call.cwd,
    input: call.input,
    memoryOff: call.env["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] ?? null,
  };
  appendFileSync(callsPath(dirOf(call)), `${JSON.stringify(recorded)}\n`);
  return JSON.parse(readFileSync(statePath(dirOf(call)), "utf8")) as FakeState;
};

const printed = (stdout: string): FakeAnswer => ({ code: 0, stdout, stderr: "" });
const json = (value: unknown): FakeAnswer => printed(`${JSON.stringify(value)}\n`);
const failed = (message: string): FakeAnswer => ({ code: 1, stdout: "", stderr: `${message}\n` });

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
  if (args[0] === "issue" && args[1] === "comment") {
    const text = readFileSync(resolve(call.cwd, valueOf("--body-file")), "utf8");
    const [image = ""] = valueOf("--attach").split("#");
    if (!isPng(resolve(call.cwd, image))) {
      return failed("no image");
    }
    const body = text.replace(image, "https://github.com/user-attachments/assets/1");
    writeFileSync(
      statePath(dirOf(call)),
      JSON.stringify({
        ...state,
        issues: state.issues.map((issue) =>
          issue.url === args[2] ? { ...issue, comments: [...issue.comments, { body }] } : issue,
        ),
      }),
    );
    return printed("");
  }
  return failed(`unexpected gh ${said}`);
};

const claude: Fake = (call) => {
  const state = opened("claude", call);
  const said = call.args.join(" ");
  if (said === "plugin list --json") {
    return json([
      { id: "other@x", installPath: "/x" },
      ...(state.eli5 ? [{ id: "eli5@claude-community", installPath: "/plugins/eli5" }] : []),
    ]);
  }
  if (said.includes("--model sonnet")) {
    const title = /# (?<title>.*)/u.exec(call.input)?.groups?.["title"] ?? "";
    if (title.includes("broken")) {
      return failed("the model is down");
    }
    writeFileSync(join(call.cwd, "explanation.html"), `<!DOCTYPE html><title>t</title><p>${title}`);
    return json({
      structured_output: {
        verdict: title.includes("risky") ? "look" : "close",
        line: `Because of ${title}`,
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
    const dom = `<html><head><title>${state.height}</title></head></html>`;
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
  return ended("");
};

export const fakes: Fakes = { pmset, gh, claude, chrome };
