import { gunzipSync, gzipSync } from "node:zlib";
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

const HIDDEN =
  /\n> To add it, run [^\n]*\n\n<!-- annetaan-figure 1 [a-z0-9-]+ gzip\+base64\n[A-Za-z0-9+/=]+\n-->/gu;

const MISSING = "> **Figure missing:** ";

const commandLine = (number: number | null): string =>
  `> To add it, run \`/annetaan:explain-decision add-image${number === null ? "" : ` #${number}`}\` on a machine with Google Chrome or Chromium.`;

const missingBlock = ({ name, alt, html }: Figure, number: number | null): string =>
  `${MISSING}${alt}\n${commandLine(number)}\n\n${markerOf(name)}\n${gzipSync(html).toString("base64")}\n-->`;

export const withFigures = (
  lines: readonly string[],
  figures: readonly Figure[],
  number: number | null,
): readonly string[] => {
  const fenced = fencedLines(lines);
  return lines.flatMap((line, n) => {
    const found = fenced.has(n + 1) ? null : figureLineOf(line);
    const figure = figures.find(({ name }) => name === found?.name);
    if (figure === undefined) {
      return [line];
    }
    return figure.why === null ? [imageLine(figure)] : missingBlock(figure, number).split("\n");
  });
};

export const leftUnuploaded = (body: string, figures: readonly Figure[]): readonly Figure[] => {
  const lines = body.split("\n");
  return figures.filter((figure) => figure.why === null && lines.includes(imageLine(figure)));
};

export const withMissingBlocks = (
  body: string,
  missing: readonly Figure[],
  number: number,
): string => {
  const blocks = new Map(
    missing.map((figure) => [imageLine(figure), missingBlock(figure, number)]),
  );
  return body
    .split("\n")
    .map((line) => blocks.get(line) ?? line)
    .join("\n");
};

export const withNumber = (body: string, figures: readonly Figure[], number: number): string =>
  figures
    .filter(({ why }) => why !== null)
    .reduce(
      (text, figure) =>
        text.replace(missingBlock(figure, null), () => missingBlock(figure, number)),
      body,
    );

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

export type MissingBlock = {
  readonly name: string;
  readonly alt: string;
  readonly encoded: string;
};

type Placed = MissingBlock & { readonly start: number; readonly end: number };

const MARKER = /^<!-- annetaan-figure 1 ([a-z0-9-]+) gzip\+base64$/u;

type Quote = { readonly from: number; readonly alt: string };

const quoteAbove = (lines: readonly string[], marker: number): Quote | null => {
  if (lines[marker - 1] !== "") {
    return null;
  }
  let from = marker - 2;
  while (lines[from]?.startsWith(">") === true && lines[from]?.startsWith(MISSING) === false) {
    from -= 1;
  }
  const line = lines[from];
  return line?.startsWith(MISSING) === true ? { from, alt: line.slice(MISSING.length) } : null;
};

const placedIn = (body: string): readonly Placed[] => {
  const raw = body.split("\n");
  const lines = raw.map((line) => line.replace(/\r$/u, ""));
  const fenced = fencedLines(lines);
  const startOf = (n: number): number =>
    raw.slice(0, n).reduce((length, line) => length + line.length + 1, 0);
  return lines.flatMap((line, n) => {
    const name = fenced.has(n + 1) ? undefined : MARKER.exec(line)?.[1];
    const encoded = lines[n + 1];
    if (name === undefined || encoded === undefined || lines[n + 2] !== "-->") {
      return [];
    }
    const quote = quoteAbove(lines, n) ?? { from: n, alt: name };
    return [
      {
        name,
        alt: quote.alt,
        encoded,
        start: startOf(quote.from),
        end: startOf(n + 2) + "-->".length,
      },
    ];
  });
};

export const missingBlocksIn = (body: string): readonly MissingBlock[] =>
  placedIn(body).map(({ name, alt, encoded }) => ({ name, alt, encoded }));

export const htmlOf = ({ encoded }: MissingBlock): string | null => {
  try {
    const html = gunzipSync(Buffer.from(encoded, "base64"), { maxOutputLength: MAX_FIGURE_BYTES });
    return html.length === 0 ? null : html.toString("utf8");
  } catch {
    return null;
  }
};

const placeOf = (body: string, { name, encoded }: MissingBlock): Placed | undefined =>
  placedIn(body).find((one) => one.name === name && one.encoded === encoded);

export const withPicture = (body: string, block: MissingBlock): string | null => {
  const placed = placeOf(body, block);
  return placed === undefined
    ? null
    : body.slice(0, placed.start) + imageLine(placed) + body.slice(placed.end);
};

export const showsPicture = (body: string, block: MissingBlock): boolean =>
  placeOf(body, block) === undefined &&
  !unfenced(body.split("\n")).some((line) => line.includes(`](${imagePath(block.name)})`));
