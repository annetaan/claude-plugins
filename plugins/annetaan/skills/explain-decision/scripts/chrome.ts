import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { run, type RunResult } from "../../../scripts/command.ts";
import { Failure } from "../../../scripts/status.ts";
import {
  framedPage,
  heightOf,
  isWholeDom,
  isWholeImage,
  MEASURING_HEIGHT,
  PAGE_WIDTH,
  pageUrl,
  SCALE,
} from "./pure/explanation.ts";

const LIMIT_MS = 60_000;
const CUT_OFF = 143;

export type Page = {
  readonly program: string;
  readonly dir: string;
  readonly html: string;
};

export const saidBy = (result: RunResult): string =>
  `${result.code === CUT_OFF ? "cut off at its time limit" : `exit ${result.code}`}: ${(result.stderr.trim() || result.stdout.trim()).slice(-500)}`;

const chrome = ({ program, dir, html }: Page, height: number, action: string): RunResult =>
  run(
    [
      program,
      "--headless",
      `--user-data-dir=${join(dir, "chrome")}`,
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--hide-scrollbars",
      `--force-device-scale-factor=${SCALE}`,
      `--window-size=${PAGE_WIDTH},${height}`,
      action,
      pageUrl(framedPage(html, height)),
    ],
    { cwd: dir, timeoutMs: LIMIT_MS },
  );

export const measurePage = (page: Page): number | null => {
  const result = chrome(page, MEASURING_HEIGHT, "--dump-dom");
  if (!isWholeDom(result.stdout)) {
    throw new Failure(`Google Chrome printed no whole page, ${saidBy(result)}`);
  }
  return heightOf(result.stdout);
};

export const drawPage = (page: Page, height: number, image: string): void => {
  const result = chrome(page, height, `--screenshot=${image}`);
  if (!existsSync(image) || !isWholeImage(readFileSync(image, "hex"), height)) {
    throw new Failure(`Google Chrome wrote no whole image, ${saidBy(result)}`);
  }
};
