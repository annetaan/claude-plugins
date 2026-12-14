import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { run, type RunResult } from "../../../scripts/command.ts";
import { Failure } from "../../../scripts/status.ts";
import {
  framedPage,
  isWholeDom,
  isWholeImage,
  pageUrl,
  SCALE,
  sizeOf,
  type Size,
} from "./pure/page.ts";

const LIMIT_MS = 60_000;
const CUT_OFF = 143;

export type Page = {
  readonly program: string;
  readonly dir: string;
  readonly html: string;
  readonly window: Size;
};

export const saidBy = (result: RunResult): string =>
  `${result.code === CUT_OFF ? "cut off at its time limit" : `exit ${result.code}`}: ${(result.stderr.trim() || result.stdout.trim()).slice(-500)}`;

const chrome = ({ program, dir, html, window }: Page, action: string): RunResult =>
  run(
    [
      program,
      "--headless",
      `--user-data-dir=${join(dir, "chrome")}`,
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--hide-scrollbars",
      `--force-device-scale-factor=${SCALE}`,
      `--window-size=${window.width},${window.height}`,
      action,
      pageUrl(framedPage(html, window)),
    ],
    { cwd: dir, timeoutMs: LIMIT_MS },
  );

export const measurePage = (page: Page): Size | null => {
  const result = chrome(page, "--dump-dom");
  if (!isWholeDom(result.stdout)) {
    throw new Failure(`Google Chrome printed no whole page, ${saidBy(result)}`);
  }
  return sizeOf(result.stdout);
};

export const drawPage = (page: Page, image: string): void => {
  const result = chrome(page, `--screenshot=${image}`);
  if (!existsSync(image) || !isWholeImage(readFileSync(image, "hex"), page.window)) {
    throw new Failure(`Google Chrome wrote no whole image, ${saidBy(result)}`);
  }
};
