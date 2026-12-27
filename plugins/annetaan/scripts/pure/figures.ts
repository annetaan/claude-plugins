import { gzipSync } from "node:zlib";
import { fencedLines } from "./fences.ts";

export const FIGURES = "figures";
export const MAX_FIGURES = 3;
export const MAX_FIGURE_BYTES = 8000;
export const MAX_BODY_LENGTH = 65_000;

export type FigureLine = { readonly name: string; readonly alt: string };

export type Figure = FigureLine & { readonly html: string; readonly why: string | null };

export type MissingFigure = { readonly figure: string; readonly why: string };

const FIGURE_LINE = /^!\[([^[\]]+)\]\(\.\/figures\/([a-z0-9-]+)\.html\)$/u;

const figureLineOf = (line: string): FigureLine | null => {
  const [, alt, name] = FIGURE_LINE.exec(line) ?? [];
  return alt === undefined || name === undefined ? null : { name, alt };
};

const unfenced = (lines: readonly string[]): readonly string[] => {
  const fenced = fencedLines(lines);
  return lines.filter((_, n) => !fenced.has(n + 1));
};

export const figuresIn = (lines: readonly string[]): readonly FigureLine[] =>
  unfenced(lines).flatMap((line) => figureLineOf(line) ?? []);

export const holdsOtherImage = (lines: readonly string[]): boolean =>
  unfenced(lines).some((line) => line.includes("![") && figureLineOf(line) === null);

const MERMAID = /^ {0,3}(?:`{3,}|~{3,})\s*mermaid\b/iu;

export const holdsMermaid = (lines: readonly string[]): boolean =>
  lines.some(
    (line, n) => MERMAID.test(line) && !fencedLines([...lines.slice(0, n), ""]).has(n + 1),
  );

export const imagePath = (name: string): string => `./${FIGURES}/${name}.png`;

const imageLine = ({ name, alt }: FigureLine): string => `![${alt}](${imagePath(name)})`;

const markerOf = (name: string): string => `<!-- annetaan-figure 1 ${name} gzip+base64`;

const HIDDEN = /\n\n<!-- annetaan-figure 1 [a-z0-9-]+ gzip\+base64\n[A-Za-z0-9+/=]+\n-->/gu;

const missingBlock = ({ name, alt, html }: Figure): string =>
  `> **Figure missing:** ${alt}\n\n${markerOf(name)}\n${gzipSync(html).toString("base64")}\n-->`;

export const withFigures = (
  lines: readonly string[],
  figures: readonly Figure[],
): readonly string[] => {
  const fenced = fencedLines(lines);
  return lines.flatMap((line, n) => {
    const found = fenced.has(n + 1) ? null : figureLineOf(line);
    const figure = figures.find(({ name }) => name === found?.name);
    if (figure === undefined) {
      return [line];
    }
    return figure.why === null ? [imageLine(figure)] : missingBlock(figure).split("\n");
  });
};

export const leftUnuploaded = (body: string, figures: readonly Figure[]): readonly Figure[] => {
  const lines = body.split("\n");
  return figures.filter((figure) => figure.why === null && lines.includes(imageLine(figure)));
};

export const withMissingBlocks = (body: string, missing: readonly Figure[]): string => {
  const blocks = new Map(missing.map((figure) => [imageLine(figure), missingBlock(figure)]));
  return body
    .split("\n")
    .map((line) => blocks.get(line) ?? line)
    .join("\n");
};

export const withinLimit = (body: string): string =>
  body.length > MAX_BODY_LENGTH ? body.replace(HIDDEN, "") : body;

export const missingIn = (figures: readonly Figure[], body: string): readonly MissingFigure[] => {
  const lines = body.split("\n");
  return figures.flatMap((figure) => {
    if (figure.why === null) {
      return [];
    }
    const leftOut = !lines.includes(markerOf(figure.name)) && !lines.includes(imageLine(figure));
    return [
      {
        figure: figure.alt,
        why: leftOut
          ? `${figure.why}, and its HTML was left out because the body would be too long for GitHub`
          : figure.why,
      },
    ];
  });
};

const UPLOADED = /(!\[[^\]]*\])\(https?:\/\/[^)\s]*\)/gu;
const DRAWN = /(!\[[^\]]*\])\(\.\/figures\/[a-z0-9-]+\.png\)/gu;

export const showsTheSame = (written: string, published: string): boolean =>
  written.replace(DRAWN, "$1()").replace(UPLOADED, "$1()") === published.replace(UPLOADED, "$1()");
