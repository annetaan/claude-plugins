export const PAGE_WIDTH = 480;
export const SCALE = 2;
export const MEASURING_HEIGHT = 200;
export const MAX_HEIGHT = 8000;

const MEASURE = `onload = () => {
  const page = document.querySelector("iframe").contentDocument;
  document.title = String(Math.max(page.documentElement.scrollHeight, page.body === null ? 0 : page.body.scrollHeight));
};`;

const attribute = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

export const framedPage = (html: string, height: number): string =>
  `<!DOCTYPE html><title></title><style>body{margin:0}iframe{border:0;display:block}</style><script>${MEASURE}</script><iframe sandbox="allow-same-origin" width="${PAGE_WIDTH}" height="${height}" srcdoc="${attribute(html)}"></iframe>`;

export const pageUrl = (html: string): string =>
  `data:text/html;charset=utf-8;base64,${Buffer.from(html).toString("base64")}`;

export type Measurement =
  | { readonly kind: "fits"; readonly height: number }
  | { readonly kind: "too tall"; readonly height: number }
  | { readonly kind: "not measurable" };

export const measurementOf = (dom: string): Measurement => {
  const height = Number(/<title>(\d+)<\/title>/u.exec(dom)?.[1] ?? 0);
  if (height === 0) {
    return { kind: "not measurable" };
  }
  return { kind: height <= MAX_HEIGHT ? "fits" : "too tall", height };
};

export const isWholeDom = (dom: string): boolean =>
  /<title>[^<]+<\/title>/u.test(dom) && dom.trimEnd().endsWith("</html>");

const PNG_HEAD = "89504e470d0a1a0a0000000d49484452";
const PNG_END = "0000000049454e44ae426082";

const hexOf = (side: number): string => (side * SCALE).toString(16).padStart(8, "0");

export const isWholeImage = (pngHex: string, height: number): boolean =>
  pngHex.startsWith(`${PNG_HEAD}${hexOf(PAGE_WIDTH)}${hexOf(height)}`) && pngHex.endsWith(PNG_END);

export const DRAWING_RULES = `Build the drawings so that they hold together at this width:
- Boxes, lanes and tables are HTML laid out with grid or flex, so that their text wraps inside them. Arrows, lines and icons are inline SVG between or beside them. Do not draw a whole diagram as one SVG: a box that holds words is always HTML.
- The only text inside an SVG is a short label beside a line. It does not wrap, so make its room fit the words, and leave at least 6px between its letters, the tails of g and y among them, and every box and line: at 16px a Latin letter takes about 9px and a Japanese character 16px.
- An arrow between two boxes is a drawn line with a head, not a typed character such as →. It touches the two boxes it joins and crosses no text. Boxes side by side that arrows leave downwards fill the height of their row, so that no arrow starts in the empty space under a shorter box. In lanes, an arrow starts at a box in its own lane: where the lane has no box just before it, draw one there.
- An arrow is a statement, so follow each one from its start to its end before you finish. It leaves the box of the step or the question it comes from, and the answers to a question all leave the box of that question, never the box of another answer. In lanes, a step is joined to the next one in the same lane too.
- At most three columns of boxes stand side by side. In a grid, give every box and every arrow its grid-column and grid-row, so that none slides into another cell. A narrow column between boxes holds arrows and their labels only, never a box.
- Text with a border or a background is a box of its own, with display: block, inline-block, flex or grid. On an inline element the border splits where the line breaks.

The page becomes one still image read on a phone:
- one column, ${PAGE_WIDTH} CSS pixels wide, as tall as it needs up to ${MAX_HEIGHT} pixels, with no text smaller than 16px

These ways of writing break the picture. Use none of them:
- a height that follows the window: vh units, or height: 100% on html and body
- a box that scrolls or clips what it holds: any overflow other than visible, a fixed or maximum height on a box that holds text, line-clamp, content-visibility
- something that hides or closes text: a closed details, a form field, opacity: 0, position: fixed
- text the page does not hold as text: words written by CSS content, list markers or quotes, and words inside a picture
- pictures and fonts loaded from elsewhere: url() in CSS (a background, a mask, a filter), a web font, img, canvas, SVG image, use, textPath and feImage. Pictures are HTML boxes, inline SVG or emoji only
- one box drawn over the text of another: a negative margin, a position that moves a box onto another, an opaque shape over a label in an SVG
- text outside its own box: a shape or label outside the viewBox of its SVG, a foreignObject smaller than its text, text pushed off the left edge
- motion: a script, an animation, a transition`;
