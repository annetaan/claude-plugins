import { existsSync, readFileSync } from "node:fs";
import { run, saidBy, type RunResult } from "../../../scripts/command.ts";
import { Failure } from "../../../scripts/status.ts";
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
} from "./pure/explanation.ts";

const LIMIT_MS = 60_000;

export type Page = {
  readonly program: string;
  readonly profile: string;
  readonly html: string;
};

const chrome = ({ program, profile, html }: Page, height: number, action: string): RunResult =>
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
  const result = chrome(page, MEASURING_HEIGHT, "--dump-dom");
  if (!isWholeDom(result.stdout)) {
    throw new Failure(`Google Chrome printed no whole page, ${saidBy(result)}`);
  }
  return measurementOf(result.stdout);
};

export const drawPage = (page: Page, height: number, image: string): void => {
  const result = chrome(page, height, `--screenshot=${image}`);
  if (!existsSync(image) || !isWholeImage(readFileSync(image, "hex"), height)) {
    throw new Failure(`Google Chrome wrote no whole image, ${saidBy(result)}`);
  }
};
