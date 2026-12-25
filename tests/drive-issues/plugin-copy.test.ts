import { after, test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  installedCopy,
  ownVersion,
  updated,
  type Installed,
} from "../../plugins/drive-issues/scripts/plugin-copy.ts";
import {
  autoUpdateOf,
  type JsonFile,
} from "../../plugins/drive-issues/scripts/pure/auto-update.ts";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "plugin-copy-")));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const copyAt = (name: string, version: string): string => {
  const dir = join(tmp, name);
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(dir, ".claude-plugin/plugin.json"),
    JSON.stringify({ name: "drive-issues", version }),
  );
  return dir;
};

test("ownVersion calls a copy in a directory named after its version released, and any other a working tree", () => {
  assert.deepEqual(ownVersion(copyAt("0.162.0", "0.162.0")), {
    version: "0.162.0",
    released: true,
  });
  for (const name of ["drive-issues", "0.161.0"]) {
    assert.deepEqual(ownVersion(copyAt(name, "0.162.0")), { version: "0.162.0", released: false });
  }
});

const MARKETPLACE = "annetaan";

const saying = (autoUpdate: unknown): JsonFile => ({
  kind: "read",
  value: { extraKnownMarketplaces: { [MARKETPLACE]: { autoUpdate } } },
});

const knownSaying = (autoUpdate: unknown): JsonFile => ({
  kind: "read",
  value: { [MARKETPLACE]: { autoUpdate } },
});

const MISSING: JsonFile = { kind: "missing" };

const UNREADABLE: JsonFile = { kind: "unreadable" };

test("autoUpdateOf takes the first place that says something, and off when none does", () => {
  const places = [0, 1, 2, 3, 4];
  const read = (files: readonly JsonFile[]): boolean =>
    autoUpdateOf(MARKETPLACE, files.slice(0, 4), files[4] ?? MISSING, {});
  const sayingAt = (at: number, flag: unknown): JsonFile =>
    at === 4 ? knownSaying(flag) : saying(flag);
  for (const first of places) {
    for (const flag of [true, false]) {
      const files = places.map((at): JsonFile => {
        if (at === first) {
          return sayingAt(at, flag);
        }
        return at < first ? sayingAt(at, undefined) : sayingAt(at, !flag);
      });
      assert.equal(read(files), flag, `${first} says ${flag}`);
    }
  }
  assert.equal(read(places.map(() => MISSING)), false);
  assert.equal(read(places.map((at) => sayingAt(at, "yes"))), false);
  for (const at of places) {
    const files = places.map((other): JsonFile =>
      other === at ? UNREADABLE : sayingAt(other, true),
    );
    assert.equal(read(files), at !== 0, `${at} is unreadable`);
    const alone = places.map((other): JsonFile => (other === at ? UNREADABLE : MISSING));
    assert.equal(read(alone), false);
  }
});

test("each environment variable that turns updates off does, and the one that forces them undoes it", () => {
  const read = (env: Readonly<Record<string, string>>): boolean =>
    autoUpdateOf(MARKETPLACE, [], knownSaying(true), env);
  assert.equal(read({}), true);
  for (const name of [
    "DISABLE_UPDATES",
    "DISABLE_AUTOUPDATER",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
  ]) {
    assert.equal(read({ [name]: "1" }), false, name);
    assert.equal(read({ [name]: "0" }), true, name);
    assert.equal(read({ [name]: "1", FORCE_AUTOUPDATE_PLUGINS: "1" }), true, name);
  }
});

const bin = join(tmp, "bin");
const main = join(tmp, "main");
const home = join(tmp, "home");
const config = join(tmp, "config");
const calls = join(tmp, "calls");
mkdirSync(bin);
writeFileSync(
  join(bin, "claude"),
  [
    "#!/bin/sh",
    `printf '%s\\n' "$PWD" "$@" > "${calls}"`,
    `cat "${tmp}/answer"`,
    `cat "${tmp}/stderr" >&2`,
    `exit "$(cat "${tmp}/code")"`,
    "",
  ].join("\n"),
);
chmodSync(join(bin, "claude"), 0o755);
process.env["PATH"] = `${bin}:${process.env["PATH"] ?? ""}`;
process.env["HOME"] = home;
for (const name of [
  "CLAUDE_CONFIG_DIR",
  "DISABLE_UPDATES",
  "DISABLE_AUTOUPDATER",
  "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
  "FORCE_AUTOUPDATE_PLUGINS",
]) {
  delete process.env[name];
}

const claudeSays = (stdout: string, code = 0, stderr = ""): void => {
  writeFileSync(join(tmp, "answer"), stdout);
  writeFileSync(join(tmp, "stderr"), stderr);
  writeFileSync(join(tmp, "code"), String(code));
  rmSync(calls, { force: true });
};

const written = (path: string, text: string): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

const cached = (version: string): string => copyAt(join("cache", version), version);
const plugin = cached("0.9.0");

const listed = (version: string, more: Readonly<Record<string, unknown>> = {}) => ({
  id: "drive-issues@annetaan",
  version,
  scope: "user",
  enabled: true,
  installPath: join(tmp, "cache", version),
  ...more,
});

const installedAmong = (...entries: readonly unknown[]): Installed => {
  claudeSays(JSON.stringify(entries));
  mkdirSync(main, { recursive: true });
  return installedCopy(plugin, main);
};

const versionAmong = (...entries: readonly unknown[]): string | null => {
  const copy = installedAmong(...entries);
  return copy.kind === "installed" ? `${copy.scope} ${copy.version}` : null;
};

const callsMade = (): readonly string[] =>
  existsSync(calls) ? readFileSync(calls, "utf8").trimEnd().split("\n") : [];

test("installedCopy finds the highest enabled copy beside its own directory", () => {
  cached("0.10.0");
  assert.deepEqual(installedAmong(listed("0.9.0")), {
    kind: "installed",
    id: "drive-issues@annetaan",
    scope: "user",
    version: "0.9.0",
    dir: plugin,
    autoUpdate: false,
  });
  assert.deepEqual(callsMade(), [main, "plugin", "list", "--json"]);
  const project = listed("0.10.0", { scope: "project" });
  assert.equal(versionAmong(listed("0.9.0"), project), "project 0.10.0");
  assert.equal(versionAmong(project, listed("0.9.0")), "project 0.10.0");
  for (const passedOver of [
    { ...project, enabled: false },
    { ...project, installPath: copyAt("other/0.10.0", "0.10.0") },
    { ...project, installPath: join(tmp, "cache/0.11.0") },
    { ...project, version: "unknown" },
    null,
  ]) {
    assert.equal(versionAmong(passedOver, listed("0.9.0")), "user 0.9.0");
    assert.deepEqual(installedAmong(passedOver), { kind: "working-tree" });
  }
});

test("a list that cannot be read is said, and a working tree asks for none", () => {
  claudeSays("", 1, "no such command");
  assert.deepEqual(installedCopy(plugin, main), {
    kind: "unread",
    error: "exit 1: no such command",
  });
  claudeSays("{}");
  assert.deepEqual(installedCopy(plugin, main), { kind: "unread", error: "exit 0: {}" });
  claudeSays("[]");
  assert.deepEqual(installedCopy(copyAt("tree", "0.9.0"), main), { kind: "working-tree" });
  assert.deepEqual(callsMade(), []);
});

test("whether auto updates are on is read from the clone's settings, the user's and the known marketplaces, in that order", () => {
  const autoUpdate = (): boolean => {
    const copy = installedAmong(listed("0.9.0"));
    return copy.kind === "installed" && copy.autoUpdate;
  };
  const settings = (flag: boolean): string =>
    JSON.stringify({ extraKnownMarketplaces: { [MARKETPLACE]: { autoUpdate: flag } } });
  written(
    join(home, ".claude/plugins/known_marketplaces.json"),
    JSON.stringify({ [MARKETPLACE]: { autoUpdate: true } }),
  );
  assert.equal(autoUpdate(), true);
  written(join(home, ".claude/settings.json"), settings(false));
  assert.equal(autoUpdate(), false);
  written(join(main, ".claude/settings.json"), settings(true));
  assert.equal(autoUpdate(), true);
  written(join(main, ".claude/settings.local.json"), settings(false));
  assert.equal(autoUpdate(), false);
  written(join(main, ".claude/settings.local.json"), "{");
  assert.equal(autoUpdate(), false);
  rmSync(join(main, ".claude"), { recursive: true });
  process.env["CLAUDE_CONFIG_DIR"] = config;
  assert.equal(autoUpdate(), false);
  written(
    join(config, "plugins/known_marketplaces.json"),
    JSON.stringify({ [MARKETPLACE]: { autoUpdate: true } }),
  );
  assert.equal(autoUpdate(), true);
  delete process.env["CLAUDE_CONFIG_DIR"];
});

test("updated runs the update with the id and the scope alone, and says why one failed", () => {
  const copy = installedAmong(listed("0.9.0", { scope: "project" }));
  assert.ok(copy.kind === "installed");
  const said = (more: Readonly<Record<string, string>>): string =>
    `Checking\n${JSON.stringify({ command: "update", message: "said so", ...more })}\n`;
  for (const updateOutcome of ["updated", "up_to_date"]) {
    claudeSays(said({ outcome: "ok", updateOutcome }));
    assert.deepEqual(updated(copy, main), { error: null });
  }
  assert.deepEqual(callsMade(), [
    main,
    "plugin",
    "update",
    "drive-issues@annetaan",
    "--scope",
    "project",
    "--json",
  ]);
  claudeSays(said({ outcome: "failed" }), 1, "x");
  assert.deepEqual(updated(copy, main), { error: "said so" });
  claudeSays(said({ outcome: "failed" }));
  assert.deepEqual(updated(copy, main), { error: "said so" });
  claudeSays("no JSON");
  assert.deepEqual(updated(copy, main), { error: "exit 0: no JSON" });
  claudeSays("", 1, "broken");
  assert.deepEqual(updated(copy, main), { error: "exit 1: broken" });
});
