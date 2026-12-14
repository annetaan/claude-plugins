export const PAGE_WIDTH = 480;
const MAX_SIDE = 8000;
export const SCALE = 2;

export type Size = { readonly width: number; readonly height: number };

export const FIRST_SIZE: Size = { width: PAGE_WIDTH, height: 200 };

const REFUSED = [
  "script,iframe,object,embed,marquee,select,input,textarea",
  "img,picture,canvas,video,audio,image,use,textPath,switch",
  "details:not([open]),dialog:not([open]),meta[http-equiv=refresh i]",
  "animate,animateMotion,animateTransform,set",
].join();

const MEASURE = `
const sizeOfWhole = (page) => {
  const body = page.querySelector("body");
  const inBody = [...body.querySelectorAll("*")];
  const styleOf = (element, pseudo) => getComputedStyle(element, pseudo);
  const isSvg = (element) => element.ownerSVGElement !== undefined;
  const isDrawn = ({ rect }) => rect.width > 0 && rect.height > 0;
  const isOutside = ({ rect }, box) =>
    rect.right <= box.left || rect.left >= box.right || rect.bottom <= box.top || rect.top >= box.bottom;
  const isCut = ({ rect, slack }, box) =>
    rect.left < box.left - slack ||
    rect.right > box.right + slack ||
    rect.top < box.top - slack ||
    rect.bottom > box.bottom + slack;
  const upFrom = (element) =>
    element === null || element === page ? [] : [element, ...upFrom(element.parentElement)];

  const bodyIsWindow = styleOf(page).overflowX === "visible" && styleOf(page).overflowY === "visible";
  const clips = (element) => {
    const { display, overflowX, overflowY, contain } = styleOf(element);
    if (element === body && bodyIsWindow) return false;
    if (isSvg(element)) return /^(svg|foreignObject)$/.test(element.localName) && overflowX !== "visible";
    return display !== "inline" && (overflowX !== "visible" || overflowY !== "visible" || /paint|strict|content/.test(contain));
  };
  const isForScreenReaders = (element) =>
    upFrom(element).some((one) => !isSvg(one) && clips(one) && one.clientWidth <= 1 && one.clientHeight <= 1);

  const walker = page.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const holder = node.parentElement;
    if (/[^\\s\\u200b-\\u200f\\u2060\\ufe0f\\ufeff]/.test(node.data) && holder.closest("style,title,desc,metadata,rp") === null && !isForScreenReaders(holder))
      texts.push({ node, holder });
  }
  const rectsOf = ({ node, holder }) => {
    const range = page.ownerDocument.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].map((rect) => ({ rect, slack: rect.height / 4, holder })).filter(isDrawn);
  };
  const textRects = texts.flatMap(rectsOf);
  const isPicture = (element) =>
    isSvg(element) && element.closest("defs,clipPath,mask,symbol,pattern,marker,linearGradient,radialGradient,filter,style,title,desc,metadata") === null;
  const isShape = (element) =>
    isPicture(element) && /^(path|rect|circle|ellipse|line|polyline|polygon|text)$/.test(element.localName);
  const boxes = inBody
    .filter((element) => (!isSvg(element) || isPicture(element)) && !isForScreenReaders(element))
    .map((element) => ({
      rect: element.getBoundingClientRect(),
      slack: isPicture(element) ? 1 : Infinity,
      holder: element.parentElement,
    }))
    .filter(isDrawn);
  const all = [...textRects, ...boxes];

  const boxOf = (element) => (styleOf(element).display === "contents" ? boxOf(element.parentElement) : element);
  const isShown = (element) =>
    styleOf(element).visibility === "visible" &&
    boxOf(element).checkVisibility() &&
    upFrom(element).every((one) => styleOf(one).display !== "none" && styleOf(one).opacity > 0.1);
  const isUnseen = (text) => !isShown(text.holder) || rectsOf(text).length === 0;
  const hidesOverflow = (element) => {
    const slack = Math.max(1, parseFloat(styleOf(element).fontSize) / 4);
    return (
      !isSvg(element) &&
      clips(element) &&
      !isForScreenReaders(element) &&
      (element.scrollHeight > element.clientHeight + slack || element.scrollWidth > element.clientWidth + slack)
    );
  };
  const isMasked = (element) => {
    const style = styleOf(element);
    return (
      (style.clip !== "auto" ||
        style.clipPath !== "none" ||
        style.maskImage !== "none" ||
        style.webkitMaskBoxImageSource !== "none" ||
        style.backfaceVisibility === "hidden" ||
        style.mixBlendMode !== "normal" ||
        /opacity|blur|url/.test(style.filter)) &&
      (isSvg(element) || element.childElementCount > 0 || element.textContent.trim() !== "") &&
      !isForScreenReaders(element)
    );
  };
  const skipsPart = (element) => {
    const style = styleOf(element);
    return (
      style.contentVisibility !== "visible" ||
      style.webkitLineClamp !== "none" ||
      style.webkitTextSecurity !== "none" ||
      style.visibility === "collapse" ||
      (isShape(element) && !isShown(element))
    );
  };
  const hidesPart = (element) =>
    (element !== page && hidesOverflow(element)) || isMasked(element) || skipsPart(element);
  const followsWindow = (element) => styleOf(element).position === "fixed";
  const moves = (element) =>
    [undefined, "::before", "::after"].some((pseudo) => styleOf(element, pseudo).animationName !== "none");
  const isCutOff = (content) =>
    content.rect.right <= 0 ||
    content.rect.bottom <= 0 ||
    content.rect.left < -content.slack ||
    content.rect.top < -content.slack ||
    upFrom(content.holder).some((around) => {
      const box = around.getBoundingClientRect();
      return clips(around) && (isOutside(content, box) || isCut(content, box));
    });

  const alphaOf = (color) => {
    if (color === "none" || color === "transparent") return 0;
    const parts = /^rgba\\(.*, ([\\d.]+)\\)$/.exec(color) ?? /\\/ ([\\d.]+)\\)$/.exec(color);
    return parts === null ? 1 : Number(parts[1]);
  };
  const paints = (style) =>
    style.webkitBackgroundClip !== "text" && (alphaOf(style.backgroundColor) >= 0.5 || style.backgroundImage !== "none");
  const isOver = (element, holder) => {
    const style = styleOf(element);
    if (isSvg(element))
      return !/^(svg|text|tspan|foreignObject)$/.test(element.localName) && alphaOf(style.fill) * style.fillOpacity * style.opacity >= 0.5;
    return !element.contains(holder) && style.opacity >= 0.5 && paints(style);
  };
  const isPlaced = (element) => styleOf(element).position !== "static";
  const layerOf = (style) => Number(style.zIndex) || 0;
  const isUnderPseudo = (x, y, element, holder) =>
    ["::before", "::after"].some((pseudo) => {
      const style = styleOf(element, pseudo);
      if (style.content === "none" || style.position !== "absolute" || style.opacity < 0.5 || !paints(style)) return false;
      const base = upFrom(element).find(isPlaced) ?? page;
      const box = base.getBoundingClientRect();
      const left = box.left + base.clientLeft + parseFloat(style.left);
      const top = box.top + base.clientTop + parseFloat(style.top);
      const layers = upFrom(holder).filter((one) => one !== element && element.contains(one) && isPlaced(one)).map((one) => layerOf(styleOf(one)));
      const isBelowText =
        layerOf(style) < 0 || layers.some((layer) => layer > layerOf(style) || (layer === layerOf(style) && pseudo === "::before"));
      return !isBelowText && x >= left && x <= left + parseFloat(style.width) && y >= top && y <= top + parseFloat(style.height);
    });
  const inkOf = (holder) => {
    const style = styleOf(holder);
    if (!isSvg(holder)) return style.webkitTextFillColor;
    return alphaOf(style.fill) * style.fillOpacity > 0 ? style.fill : style.stroke;
  };
  const groundOf = (element) => {
    const style = styleOf(element);
    if (isSvg(element)) return /^(svg|text|tspan|g|foreignObject)$/.test(element.localName) ? "none" : style.fill;
    return style.backgroundImage === "none" ? style.backgroundColor : "picture";
  };
  const isLostInk = (holder, under) => {
    const ink = inkOf(holder);
    if (upFrom(holder).some((one) => styleOf(one).webkitBackgroundClip === "text")) return false;
    return alphaOf(ink) === 0 || (under.map(groundOf).find((ground) => alphaOf(ground) > 0) ?? "rgb(255, 255, 255)") === ink;
  };
  const isTurned = (element) => upFrom(element).some((one) => !/^(none|matrix\\([^,]+, 0, 0, .*)$/.test(styleOf(one).transform) || styleOf(one).rotate !== "none") ||
    (isSvg(element) && Math.abs(element.getScreenCTM().b) > 0.01);
  const isHit = (x, y, holder) => {
    if (x < 0 || y < 0 || x >= page.ownerDocument.defaultView.innerWidth || y >= page.ownerDocument.defaultView.innerHeight) return true;
    const stack = page.ownerDocument.elementsFromPoint(x, y);
    const at = stack.indexOf(boxOf(holder));
    return at !== -1 && !stack.slice(0, at).some((element) => isOver(element, holder)) && !upFrom(holder).some((element) => isUnderPseudo(x, y, element, holder)) && !isLostInk(holder, stack.slice(at));
  };
  const isReachable = ({ rect, holder }) => {
    const across = isTurned(holder) ? [0.5] : [0.1, 0.5, 0.9];
    const down = isTurned(holder) || isSvg(holder) ? [0.5] : [0.3, 0.5, 0.7];
    return across.every((x) => down.every((y) => isHit(rect.left + rect.width * x, rect.top + rect.height * y, holder)));
  };
  const everyPartHits = page.ownerDocument.createElement("style");
  everyPartHits.textContent = "*{pointer-events:auto!important}svg *{pointer-events:visiblePainted!important}svg text,svg tspan{pointer-events:bounding-box!important}";

  const isWhole =
    !/shadowrootmode/i.test(page.ownerDocument.defaultView.frameElement.srcdoc) &&
    page.querySelector(${JSON.stringify(REFUSED)}) === null &&
    page.ownerDocument.getAnimations().length === 0 &&
    !texts.some(isUnseen) &&
    ![page, body, ...inBody].some((element) => hidesPart(element) || followsWindow(element) || moves(element)) &&
    !all.some(isCutOff);
  page.append(everyPartHits);
  if (!isWhole || !textRects.every(isReachable)) return "0x0";
  const width = Math.max(page.scrollWidth, ...all.map(({ rect }) => Math.ceil(rect.right)));
  const height = Math.max(page.scrollHeight, ...all.map(({ rect }) => Math.ceil(rect.bottom)));
  return width + "x" + height;
};
onload = () => {
  document.title = sizeOfWhole(document.querySelector("iframe").contentDocument.documentElement);
};
`;

const attribute = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

export const framedPage = (html: string, size: Size): string =>
  `<!DOCTYPE html><title></title><style>body{margin:0}iframe{border:0;display:block}</style><script>${MEASURE}</script><iframe sandbox="allow-same-origin" width="${size.width}" height="${size.height}" srcdoc="${attribute(html)}"></iframe>`;

export const pageUrl = (html: string): string =>
  `data:text/html;charset=utf-8;base64,${Buffer.from(html).toString("base64")}`;

export const sizeOf = (dom: string): Size | null => {
  const found = /<title>(\d+)x(\d+)<\/title>/u.exec(dom);
  const size = { width: Number(found?.[1] ?? 0), height: Number(found?.[2] ?? 0) };
  return size.width > 0 && size.height > 0 && Math.max(size.width, size.height) <= MAX_SIDE
    ? size
    : null;
};

export const fits = (measured: Size, drawn: Size): boolean =>
  measured.width <= drawn.width && measured.height <= drawn.height;

export const isWholeDom = (dom: string): boolean =>
  /<title>[^<]+<\/title>/u.test(dom) && dom.trimEnd().endsWith("</html>");

const PNG_HEAD = "89504e470d0a1a0a0000000d49484452";
const PNG_END = "0000000049454e44ae426082";

const hexOf = (side: number): string => (side * SCALE).toString(16).padStart(8, "0");

export const isWholeImage = (pngHex: string, drawn: Size): boolean =>
  pngHex.startsWith(`${PNG_HEAD}${hexOf(drawn.width)}${hexOf(drawn.height)}`) &&
  pngHex.endsWith(PNG_END);
