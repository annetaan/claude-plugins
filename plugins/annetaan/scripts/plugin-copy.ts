import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { run, saidBy } from "./command.ts";
import { autoUpdateOf, type JsonFile } from "./pure/auto-update.ts";
import { field, parseJson } from "./pure/pr-checks.ts";
import { compareVersions, versionOf, type PluginVersion } from "./pure/version.ts";

export const ownVersion = (plugin: string): PluginVersion => {
  const { version } = JSON.parse(
    readFileSync(join(plugin, ".claude-plugin/plugin.json"), "utf8"),
  ) as { readonly version: string };
  return { version, released: basename(plugin) === version };
};

export type Installed =
  | {
      readonly kind: "installed";
      readonly id: string;
      readonly scope: string;
      readonly version: string;
      readonly dir: string;
      readonly autoUpdate: boolean;
    }
  | { readonly kind: "working-tree" }
  | { readonly kind: "unread"; readonly error: string };

type InstalledPlugin = Installed & { readonly kind: "installed" };

const LIST_LIMIT_MS = 60_000;

export const UPDATE_LIMIT_MS = 3 * 60_000;

const MANAGED_SETTINGS =
  process.platform === "darwin"
    ? "/Library/Application Support/ClaudeCode/managed-settings.json"
    : "/etc/claude-code/managed-settings.json";

const jsonAt = (path: string): JsonFile => {
  if (!existsSync(path)) {
    return { kind: "missing" };
  }
  try {
    return { kind: "read", value: JSON.parse(readFileSync(path, "utf8")) };
  } catch {
    return { kind: "unreadable" };
  }
};

const autoUpdates = (id: string, main: string): boolean => {
  const config = process.env["CLAUDE_CONFIG_DIR"] ?? join(process.env["HOME"] ?? "", ".claude");
  return autoUpdateOf(
    id.slice(id.lastIndexOf("@") + 1),
    [
      MANAGED_SETTINGS,
      join(main, ".claude/settings.local.json"),
      join(main, ".claude/settings.json"),
      join(config, "settings.json"),
    ].map(jsonAt),
    jsonAt(join(config, "plugins/known_marketplaces.json")),
    process.env,
  );
};

const siblingOf = (plugin: string, dir: string): boolean =>
  existsSync(dir) && dirname(realpathSync(dir)) === dirname(realpathSync(plugin));

export const installedCopy = (plugin: string, main: string): Installed => {
  if (!ownVersion(plugin).released) {
    return { kind: "working-tree" };
  }
  const result = run(["claude", "plugin", "list", "--json"], {
    cwd: main,
    timeoutMs: LIST_LIMIT_MS,
  });
  const listed = parseJson(result.stdout);
  if (result.code !== 0 || !Array.isArray(listed)) {
    return { kind: "unread", error: saidBy(result) };
  }
  const [highest] = listed
    .flatMap((entry: unknown) => {
      const [id, scope, text, dir] = ["id", "scope", "version", "installPath"].map((key) =>
        field(entry, key),
      );
      const version = typeof text === "string" ? versionOf(text) : null;
      return field(entry, "enabled") === true &&
        typeof id === "string" &&
        typeof scope === "string" &&
        typeof dir === "string" &&
        version !== null &&
        siblingOf(plugin, dir)
        ? [{ id, scope, dir, version }]
        : [];
    })
    .toSorted((a, b) => compareVersions(b.version, a.version));
  return highest === undefined
    ? { kind: "working-tree" }
    : {
        kind: "installed",
        id: highest.id,
        scope: highest.scope,
        version: highest.version.join("."),
        dir: highest.dir,
        autoUpdate: autoUpdates(highest.id, main),
      };
};

export const updated = (
  { id, scope }: InstalledPlugin,
  main: string,
): { readonly error: string | null } => {
  const result = run(["claude", "plugin", "update", id, "--scope", scope, "--json"], {
    cwd: main,
    timeoutMs: UPDATE_LIMIT_MS,
  });
  const answer = parseJson(result.stdout.trim().split("\n").at(-1) ?? "");
  if (result.code === 0 && field(answer, "outcome") === "ok") {
    return { error: null };
  }
  const message = field(answer, "message");
  return { error: typeof message === "string" ? message : saidBy(result) };
};
