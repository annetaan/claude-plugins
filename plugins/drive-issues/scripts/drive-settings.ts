import { run } from "./command.ts";
import { parseSettings, SETTINGS_PATH, type DriveSettings } from "./pure/drive-settings.ts";

export const fileAt = (top: string, ref: string): string | null => {
  const shown = run(["git", "-C", top, "show", `${ref}:${SETTINGS_PATH}`]);
  return shown.code === 0 ? shown.stdout : null;
};

export const settingsAt = (top: string, ref: string): DriveSettings =>
  parseSettings(fileAt(top, ref));
