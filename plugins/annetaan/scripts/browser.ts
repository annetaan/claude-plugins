import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { run, saidBy, type RunResult } from "./command.ts";
import { isFile } from "./fs.ts";
import { Failure } from "./status.ts";
import { browserPaths } from "./pure/browser-paths.ts";
import {
  framedPage,
  isWholeDom,
  isWholeImage,
  MEASURING_HEIGHT,
  measurementOf,
  PAGE_WIDTH,
  pageUrl,
  SCALE,
  type Measurement,
} from "./pure/page.ts";

const LIMIT_MS = 60_000;

export type Page = {
  readonly program: string;
  readonly profile: string;
  readonly html: string;
};

const started = ({ program, profile, html }: Page, height: number, action: string): RunResult =>
  run(
    [
      program,
      "--headless",
      `--user-data-dir=${profile}`,
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--hide-scrollbars",
      `--force-device-scale-factor=${SCALE}`,
      `--window-size=${PAGE_WIDTH},${height}`,
      action,
      pageUrl(framedPage(html, height)),
    ],
    { cwd: profile, timeoutMs: LIMIT_MS },
  );

export const measurePage = (page: Page): Measurement => {
  const result = started(page, MEASURING_HEIGHT, "--dump-dom");
  if (!isWholeDom(result.stdout)) {
    throw new Failure(`the browser printed no whole page, ${saidBy(result)}`);
  }
  return measurementOf(result.stdout);
};

export const drawPage = (page: Page, height: number, image: string): void => {
  const result = started(page, height, `--screenshot=${image}`);
  if (!existsSync(image) || !isWholeImage(readFileSync(image, "hex"), height)) {
    throw new Failure(`the browser wrote no whole image, ${saidBy(result)}`);
  }
};

export const NO_BROWSER = "no Google Chrome or Chromium was found";

const isProgram = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return isFile(path);
  } catch {
    return false;
  }
};

export const findBrowser = (): string | null => {
  const chosen = process.env["ANNETAAN_CHROME"];
  const places =
    chosen === undefined ? browserPaths(homedir(), process.env["PATH"] ?? "") : [chosen];
  return places.find(isProgram) ?? null;
};
