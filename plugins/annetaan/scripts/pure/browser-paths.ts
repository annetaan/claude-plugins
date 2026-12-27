import { delimiter, join } from "node:path";

const APPS = [
  "Google Chrome.app/Contents/MacOS/Google Chrome",
  "Chromium.app/Contents/MacOS/Chromium",
];

const COMMANDS = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];

export const browserPaths = (home: string, path: string): readonly string[] => [
  ...["/Applications", join(home, "Applications")].flatMap((dir) =>
    APPS.map((app) => join(dir, app)),
  ),
  ...path
    .split(delimiter)
    .filter((dir) => dir !== "")
    .flatMap((dir) => COMMANDS.map((command) => join(dir, command))),
];
