import { existsSync } from "node:fs";
import { join } from "node:path";
import { configDir, enabledPlugins } from "./plugin-copy.ts";
import { Failure } from "./status.ts";

const pluginDirs = (main: string, plugin: string): readonly string[] => {
  const listed = enabledPlugins(main);
  if ("error" in listed) {
    throw new Failure(`cannot read the installed plugins: ${listed.error}`);
  }
  return listed.plugins
    .filter(({ id }) => id.replace(/@[^@]*$/u, "") === plugin)
    .map(({ dir }) => dir);
};

export const skillFile = (main: string, skill: string): string | null => {
  const colon = skill.indexOf(":");
  const homes =
    colon === -1 ? [join(main, ".claude"), configDir()] : pluginDirs(main, skill.slice(0, colon));
  const name = skill.slice(colon + 1);
  return (
    homes.map((home) => join(home, "skills", name, "SKILL.md")).find((path) => existsSync(path)) ??
    null
  );
};
