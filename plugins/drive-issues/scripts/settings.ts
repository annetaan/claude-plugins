import { run } from "./command.ts";
import { parseSettings, SETTINGS_PATH, type DriveSettings } from "./pure/settings-file.ts";

export const settingsAt = (top: string, ref: string): DriveSettings => {
  const shown = run(["git", "-C", top, "show", `${ref}:${SETTINGS_PATH}`]);
  return parseSettings(shown.code === 0 ? shown.stdout : null);
};
