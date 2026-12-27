import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { run } from "../../../scripts/command.ts";
import { drawFigure, failureOf, readBody, type Kind } from "../../../scripts/decision-figures.ts";
import { stop } from "../../../scripts/status.ts";
import { inTemporary } from "../../../scripts/temporary.ts";
import {
  FIGURES,
  htmlOf,
  imagePath,
  missingBlocksIn,
  showsPicture,
  withPicture,
  type MissingBlock,
} from "../../../scripts/pure/figures.ts";
import { squeeze } from "../../../scripts/pure/text.ts";

type Named = { readonly number: number; readonly title: string; readonly url: string };

export type Target = Named & { readonly body: string };

type Added = Named & { readonly figure: string };

export type Images = {
  readonly added: readonly Added[];
  readonly failed: readonly (Added & { readonly why: string })[];
};

type Outcome = "added" | "gone" | { readonly why: string };

export const targetOf = (number: number): Target => {
  const viewed = run(["gh", "issue", "view", String(number), "--json", "number,title,url,body"]);
  return viewed.code === 0
    ? (JSON.parse(viewed.stdout) as Target)
    : stop("issue", `#${number} cannot be read: ${squeeze(viewed.stderr)}`);
};

const kindOf = (url: string): Kind => (/\/pull\/[0-9]+$/u.test(url) ? "pr" : "issue");

const outcomeOf = (browser: string, url: string, block: MissingBlock): Outcome =>
  inTemporary("annetaan-add-image-", (dir) => {
    const html = htmlOf(block);
    if (html === null) {
      return { why: "its hidden HTML is damaged, empty or too long" };
    }
    mkdirSync(join(dir, FIGURES));
    const image = imagePath(block.name);
    const undrawn = failureOf(() => {
      drawFigure(browser, html, join(dir, image));
    });
    if (undrawn !== null) {
      return { why: undrawn };
    }
    const kind = kindOf(url);
    const before = readBody(kind, url, dir);
    if ("failure" in before) {
      return { why: before.failure };
    }
    const filled = withPicture(before.body, block);
    if (filled === null) {
      return "gone";
    }
    const edited = run(["gh", kind, "edit", url, "--body-file", "-", "--attach", image], {
      cwd: dir,
      input: filled,
    });
    const said =
      edited.code === 0
        ? "gh reported no error"
        : squeeze(edited.stderr) || `gh exited ${edited.code}`;
    const after = readBody(kind, url, dir);
    if ("failure" in after) {
      return { why: `${said}, and ${after.failure}` };
    }
    if (showsPicture(after.body, block)) {
      return "added";
    }
    return { why: edited.code === 0 ? `${said}, but ${url} does not show the picture` : said };
  });

const shownAs = (outcome: Outcome): string => {
  if (outcome === "added") {
    return "added";
  }
  return outcome === "gone" ? "filled or removed by somebody meanwhile" : `failed: ${outcome.why}`;
};

export const addImages = (browser: string, targets: readonly Target[]): Images => {
  const added: Added[] = [];
  const failed: (Added & { readonly why: string })[] = [];
  for (const { number, title, url, body } of targets.toSorted((a, b) => a.number - b.number)) {
    for (const block of missingBlocksIn(body)) {
      const figure: Added = { number, title, url, figure: block.alt };
      const outcome = outcomeOf(browser, url, block);
      process.stderr.write(`#${number} ${block.alt}: ${shownAs(outcome)}\n`);
      if (outcome === "added") {
        added.push(figure);
      } else if (outcome !== "gone") {
        failed.push({ ...figure, why: outcome.why });
      }
    }
  }
  return { added, failed };
};
