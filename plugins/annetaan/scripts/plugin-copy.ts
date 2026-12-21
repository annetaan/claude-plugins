import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { PluginVersion } from "./pure/version.ts";

export const ownVersion = (plugin: string): PluginVersion => {
  const { version } = JSON.parse(
    readFileSync(join(plugin, ".claude-plugin/plugin.json"), "utf8"),
  ) as { readonly version: string };
  return { version, released: basename(plugin) === version };
};
