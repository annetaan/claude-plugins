import { test } from "node:test";
import assert from "node:assert/strict";
import { browserPaths } from "../../plugins/annetaan/scripts/pure/browser-paths.ts";

test("browserPaths gives the macOS places, those under the home directory, then the Linux names in each directory of the PATH", () => {
  assert.deepEqual(browserPaths("/home/me", "/usr/local/bin::/usr/bin"), [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/home/me/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/home/me/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/local/bin/google-chrome",
    "/usr/local/bin/google-chrome-stable",
    "/usr/local/bin/chromium",
    "/usr/local/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]);
});
