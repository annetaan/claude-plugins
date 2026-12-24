import { existsSync } from "node:fs";
import { join } from "node:path";
import { configDir, enabledPlugins } from "./plugin-copy.ts";
import { Failure } from "./status.ts";

type Plugins = Extract<ReturnType<typeof enabledPlugins>, { readonly plugins: unknown }>["plugins"];

const isOfPlugin = (skill: string): boolean => skill.includes(":");

const pluginsFor = (main: string, skills: readonly string[]): Plugins => {
  if (!skills.some(isOfPlugin)) {
    return [];
  }
  const listed = enabledPlugins(main);
  if ("error" in listed) {
    throw new Failure(`cannot read the installed plugins: ${listed.error}`);
  }
  return listed.plugins;
};

const fileAmong = (plugins: Plugins, main: string, skill: string): string | null => {
  const colon = skill.indexOf(":");
  const homes = isOfPlugin(skill)
    ? plugins
        .filter(({ id }) => id.replace(/@[^@]*$/u, "") === skill.slice(0, colon))
        .map(({ dir }) => dir)
    : [join(main, ".claude"), configDir()];
  const name = skill.slice(colon + 1);
  return (
    homes.map((home) => join(home, "skills", name, "SKILL.md")).find((path) => existsSync(path)) ??
    null
  );
};

export const skillFile = (main: string, skill: string): string | null =>
  fileAmong(pluginsFor(main, [skill]), main, skill);

export const installedSkills = (main: string, skills: readonly string[]): ReadonlySet<string> => {
  const plugins = pluginsFor(main, skills);
  return new Set(skills.filter((skill) => fileAmong(plugins, main, skill) !== null));
};
