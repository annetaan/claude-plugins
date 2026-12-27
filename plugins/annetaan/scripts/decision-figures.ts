import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { drawPage, findBrowser, measurePage, NO_BROWSER } from "./browser.ts";
import { run } from "./command.ts";
import { Failure } from "./status.ts";
import { inTemporary } from "./temporary.ts";
import {
  FIGURES,
  imagePath,
  leftUnuploaded,
  withinLimit,
  withMissingBlocks,
  withNumber,
  type Figure,
  type FigureLine,
} from "./pure/figures.ts";
import { createdIssue, createdUrl } from "./pure/github-issue.ts";
import { MAX_HEIGHT } from "./pure/page.ts";
import { squeeze } from "./pure/text.ts";

const DRAWING_SECONDS = 180;

export const failureOf = (work: () => void): string | null => {
  try {
    work();
    return null;
  } catch (error) {
    if (error instanceof Failure) {
      return squeeze(error.message);
    }
    throw error;
  }
};

export const drawFigure = (program: string, html: string, image: string): void => {
  inTemporary("annetaan-figure-", (profile) => {
    const page = { program, profile, html };
    const measured = measurePage(page);
    if (measured.kind === "not measurable") {
      throw new Failure("the page has no measurable height");
    }
    if (measured.kind === "too tall") {
      throw new Failure(
        `the page is ${measured.height} pixels tall, and an image holds at most ${MAX_HEIGHT}`,
      );
    }
    drawPage(page, measured.height, image);
  });
};

export const drawFigures = (workdir: string, lines: readonly FigureLine[]): readonly Figure[] => {
  if (lines.length === 0) {
    return [];
  }
  const program = findBrowser();
  const start = performance.now();
  return lines.map((line) => {
    const html = readFileSync(join(workdir, FIGURES, `${line.name}.html`), "utf8");
    const image = join(workdir, imagePath(line.name));
    rmSync(image, { force: true });
    if (program === null) {
      return { ...line, html, why: NO_BROWSER };
    }
    if (performance.now() - start > DRAWING_SECONDS * 1000) {
      return { ...line, html, why: `drawing stopped after ${DRAWING_SECONDS} seconds` };
    }
    return {
      ...line,
      html,
      why: failureOf(() => {
        drawFigure(program, html, image);
      }),
    };
  });
};

export type Kind = "issue" | "pr";

export const readBody = (
  kind: Kind,
  url: string,
  cwd: string,
): { readonly body: string } | { readonly failure: string } => {
  const viewed = run(["gh", kind, "view", url, "--json", "body"], { cwd });
  return viewed.code === 0
    ? (JSON.parse(viewed.stdout) as { readonly body: string })
    : { failure: `${url} could not be read back: ${squeeze(viewed.stderr)}` };
};

type Publication = {
  readonly wt: string;
  readonly workdir: string;
  readonly kind: Kind;
  readonly args: readonly string[];
  readonly figures: readonly Figure[];
  readonly write: (figures: readonly Figure[]) => string;
};

export type Published = {
  readonly stdout: string;
  readonly figures: readonly Figure[];
  readonly body: string;
};

const failedAs = (
  figures: readonly Figure[],
  failed: readonly Figure[],
  why: string,
): readonly Figure[] =>
  figures.map((figure) => (failed.includes(figure) ? { ...figure, why } : figure));

const finished = (
  { wt, kind, figures }: Publication,
  url: string,
  sent: string,
  uploadError: string | null,
): Omit<Published, "stdout"> => {
  const read = readBody(kind, url, wt);
  if ("failure" in read) {
    const drawn = figures.filter(({ why }) => why === null);
    return {
      figures:
        uploadError === null
          ? figures
          : failedAs(figures, drawn, `the upload failed (${uploadError}), and ${read.failure}`),
      body: sent,
    };
  }
  const { body } = read;
  const left = uploadError === null ? [] : leftUnuploaded(body, figures);
  const { number } = createdIssue(url);
  const whole = withinLimit(withMissingBlocks(withNumber(body, figures, number), left, number));
  if (whole === body) {
    return { figures, body };
  }
  const edited = run(["gh", kind, "edit", url, "--body-file", "-"], { cwd: wt, input: whole });
  return edited.code === 0
    ? { figures: failedAs(figures, left, `the upload failed: ${uploadError}`), body: whole }
    : {
        figures: failedAs(
          figures,
          left,
          `the upload failed (${uploadError}), and ${url} could not be edited: ${squeeze(edited.stderr)}`,
        ),
        body,
      };
};

export const publish = (publication: Publication): Published | { readonly failure: string } => {
  const { wt, workdir, kind, args, figures, write } = publication;
  const drawn = figures.filter(({ why }) => why === null);
  const body = write(figures);
  const result = run(
    [
      "gh",
      kind,
      ...args,
      "--body-file",
      "-",
      ...drawn.flatMap(({ name }) => ["--attach", imagePath(name)]),
    ],
    { cwd: drawn.length === 0 ? wt : workdir, input: body },
  );
  const url = createdUrl(result.stdout);
  if (result.code === 0) {
    const numbered =
      url === null || withNumber(body, figures, createdIssue(url).number) === body
        ? { figures, body }
        : finished(publication, url, body, null);
    return { stdout: result.stdout, ...numbered };
  }
  if (drawn.length === 0) {
    return { failure: result.stderr.trim() };
  }
  const said = squeeze(result.stderr);
  return url === null
    ? publish({ ...publication, figures: failedAs(figures, drawn, `the upload failed: ${said}`) })
    : { stdout: result.stdout, ...finished(publication, url, body, said) };
};
