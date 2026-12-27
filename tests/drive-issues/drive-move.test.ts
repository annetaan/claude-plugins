import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lastRunOf } from "../../plugins/drive-issues/scripts/pure/deps-dashboard.ts";
import type { Installed } from "../../plugins/drive-issues/scripts/plugin-copy.ts";
import type { PluginVersion } from "../../plugins/drive-issues/scripts/pure/version.ts";
import {
  candidatesOf,
  comeFailed,
  MOVE_RETRY_MS,
  newestKnown,
  seenIn,
  stepOf,
  whyOf,
  type Failed,
  type Labelled,
  type Moves,
  type Step,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/move.ts";
import {
  memoryOf,
  MOVES_LABEL,
  movesLine,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/memory.ts";

const NOW = Date.parse("2026-12-18T00:00:00Z");

const released = (version: string): PluginVersion => ({ version, released: true });

const OWN = released("0.9.0");

const dirOf = (version: string): string => `/cache/${version}`;

const copy = (version: string) => ({ version, dir: dirOf(version) });

const labelled = (version: string, there = true): Labelled => ({ ...copy(version), there });

type InstalledPlugin = Installed & { readonly kind: "installed" };

const installed = (version: string, more: Partial<InstalledPlugin> = {}): InstalledPlugin => ({
  kind: "installed",
  id: "drive-issues@annetaan",
  scope: "user",
  ...copy(version),
  autoUpdate: true,
  ...more,
});

const NONE: Moves = { seen: null, update: null, come: [] };

const failed = (to: string, agoMs: number, why = `${to} failed`): Failed => ({
  to,
  why,
  atMs: NOW - agoMs,
});

type Case = {
  readonly own?: PluginVersion;
  readonly labelled?: Labelled | null;
  readonly installed?: Installed;
  readonly known?: string | null;
  readonly moves?: Partial<Moves>;
};

const step = (more: Case): Step =>
  stepOf(
    more.own ?? OWN,
    more.labelled ?? null,
    more.installed ?? installed(OWN.version),
    more.known ?? null,
    { ...NONE, ...more.moves },
    NOW,
  );

const candidates = (more: Omit<Case, "known">): readonly string[] =>
  candidatesOf(
    copy((more.own ?? OWN).version),
    more.labelled ?? null,
    more.installed ?? installed(OWN.version),
    { ...NONE, ...more.moves },
    NOW,
  ).map(({ dir }) => dir);

const CURRENT: Step = { kind: "current" };

test("a drive is current while nothing newer is known, installed or worked in", () => {
  assert.deepEqual(step({}), CURRENT);
  assert.deepEqual(step({ known: "0.9.0" }), CURRENT);
  assert.deepEqual(step({ known: "0.8.9", installed: installed("0.8.0") }), CURRENT);
  assert.deepEqual(step({ labelled: labelled("0.8.0") }), CURRENT);
  assert.deepEqual(step({ installed: { kind: "working-tree" } }), CURRENT);
  assert.deepEqual(step({ installed: { kind: "unread", error: "e" } }), CURRENT);
});

test("a drive at the version of plugin.json is current where the last deps run was of plugin 0.176.0", () => {
  const { version } = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../plugins/drive-issues/.claude-plugin/plugin.json"),
      "utf8",
    ),
  ) as { readonly version: string };
  const lastRun = lastRunOf(
    "Last run: cat, 2026-12-23T00:00:00.000Z, at 0123abc, plugin 0.176.0\n",
  );
  assert.deepEqual(lastRun, { version: released("0.176.0") });
  const known = newestKnown([], null, lastRun);
  assert.equal(known, "0.176.0");
  assert.deepEqual(step({ own: released(version), installed: installed(version), known }), CURRENT);
});

test("versions are compared by their numbers and not by their text", () => {
  assert.deepEqual(step({ installed: installed("0.10.0") }), { kind: "move", to: "0.10.0" });
  assert.deepEqual(step({ own: released("0.10.0"), installed: installed("0.9.0") }), CURRENT);
});

test("a newer installed copy is moved to, also while a still newer version is known", () => {
  assert.deepEqual(step({ installed: installed("0.10.0"), known: "0.11.0" }), {
    kind: "move",
    to: "0.10.0",
  });
  assert.deepEqual(step({ installed: installed("0.10.0", { autoUpdate: false }) }), {
    kind: "move",
    to: "0.10.0",
  });
});

test("a newer version that is not installed is fetched, unless something keeps it from being fetched", () => {
  assert.deepEqual(step({ known: "0.10.0" }), { kind: "update", to: "0.10.0" });
  const held = (why: string): Step => ({ kind: "held", needs: "0.10.0", why });
  assert.deepEqual(
    step({ known: "0.10.0", installed: installed("0.9.0", { autoUpdate: false }) }),
    held("auto updates of the plugin are off"),
  );
  assert.deepEqual(
    step({ known: "0.10.0", installed: { kind: "working-tree" } }),
    held("the plugin is not installed and enabled in this clone"),
  );
  assert.deepEqual(
    step({
      own: { ...OWN, released: false },
      known: "0.10.0",
      installed: { kind: "working-tree" },
    }),
    held("the drive runs from a working tree"),
  );
  assert.deepEqual(
    step({ known: "0.10.0", installed: { kind: "unread", error: "exit 1: `a`\nb" } }),
    held("the installed plugins could not be read: exit 1: a b"),
  );
});

test("a failed update is tried again after 10 minutes, and at once for another version", () => {
  const known = "0.10.0";
  const after = (update: Failed): Step => step({ known, moves: { update } });
  assert.deepEqual(after(failed(known, MOVE_RETRY_MS - 1)), {
    kind: "held",
    needs: known,
    why: "0.10.0 failed",
  });
  assert.deepEqual(after(failed(known, MOVE_RETRY_MS)), { kind: "update", to: known });
  assert.deepEqual(after(failed("0.9.5", 1)), { kind: "update", to: known });
});

test("a copy that did not come up is left alone for 10 minutes, and no update is run for it", () => {
  const to = "0.10.0";
  const after = (come: Failed): Step => step({ installed: installed(to), moves: { come: [come] } });
  assert.deepEqual(after(failed(to, MOVE_RETRY_MS - 1)), {
    kind: "held",
    needs: to,
    why: "0.10.0 failed",
  });
  assert.deepEqual(after(failed(to, MOVE_RETRY_MS)), { kind: "move", to });
  assert.deepEqual(after(failed("0.9.5", 1)), { kind: "move", to });
  assert.deepEqual(
    step({ installed: installed(to), known: "0.11.0", moves: { come: [failed(to, 1)] } }),
    {
      kind: "update",
      to: "0.11.0",
    },
  );
});

test("a list that cannot be read leaves the newer versions the drive saw before known", () => {
  const list: Installed = { kind: "unread", error: "exit 1" };
  const why = "the installed plugins could not be read: exit 1";
  const to = "0.10.0";
  const unread = (moves: Partial<Moves>): Step => step({ installed: list, moves });
  assert.deepEqual(unread({}), CURRENT);
  assert.deepEqual(unread({ seen: to }), { kind: "held", needs: to, why });
  assert.deepEqual(unread({ come: [failed(to, 1)] }), {
    kind: "held",
    needs: to,
    why: "0.10.0 failed",
  });
  assert.deepEqual(unread({ come: [failed(to, MOVE_RETRY_MS)] }), { kind: "held", needs: to, why });
  assert.deepEqual(step({ moves: { seen: to, come: [failed(to, 1)] } }), CURRENT);
});

test("seenIn keeps the newer installed version, and only a list that was read changes it", () => {
  const seen = (copy: Installed, before: string | null = null): string | null =>
    seenIn(copy, OWN.version, { ...NONE, seen: before }).seen;
  assert.equal(seen(installed("0.10.0")), "0.10.0");
  assert.equal(seen(installed(OWN.version), "0.10.0"), null);
  assert.equal(seen({ kind: "working-tree" }, "0.10.0"), null);
  assert.equal(seen({ kind: "unread", error: "exit 1" }, "0.10.0"), "0.10.0");
});

test("an older copy that works in place of the labelled one starts nothing", () => {
  const worked = labelled("0.10.0");
  assert.deepEqual(step({ labelled: worked }), { kind: "move", to: "0.10.0" });
  assert.deepEqual(step({ labelled: worked, moves: { come: [failed("0.10.0", 1)] } }), {
    kind: "held",
    needs: "0.10.0",
    why: "0.10.0 failed",
  });
  assert.deepEqual(step({ labelled: labelled("0.10.0", false) }), {
    kind: "update",
    to: "0.10.0",
  });
  assert.deepEqual(step({ labelled: labelled("0.11.0", false), installed: installed("0.10.0") }), {
    kind: "update",
    to: "0.11.0",
  });
});

test("newestKnown takes the highest released version of a live heartbeat, a live lock and the last deps run", () => {
  const heartbeat = (version: PluginVersion | null, stale = false) => ({ version, stale });
  assert.equal(newestKnown([], null, null), null);
  assert.equal(newestKnown([heartbeat(released("0.9.0"))], null, null), "0.9.0");
  assert.equal(newestKnown([], { version: released("0.9.0") }, null), "0.9.0");
  assert.equal(newestKnown([], null, { version: released("0.9.0") }), "0.9.0");
  assert.equal(
    newestKnown([heartbeat(released("0.9.0")), heartbeat(released("0.10.0"))], null, null),
    "0.10.0",
  );
  const tree: PluginVersion = { version: "0.11.0", released: false };
  assert.equal(
    newestKnown(
      [
        heartbeat(released("0.9.0")),
        heartbeat(released("0.12.0"), true),
        heartbeat(null),
        heartbeat(tree),
      ],
      { version: tree },
      { version: null },
    ),
    "0.9.0",
  );
});

test("candidatesOf has the newer copies first and its own last, and none below the labelled version", () => {
  const own = dirOf(OWN.version);
  assert.deepEqual(candidates({}), [own]);
  assert.deepEqual(candidates({ installed: installed("0.10.0") }), [dirOf("0.10.0"), own]);
  assert.deepEqual(candidates({ installed: installed("0.8.0") }), [own]);
  assert.deepEqual(candidates({ labelled: labelled("0.10.0") }), [dirOf("0.10.0"), own]);
  assert.deepEqual(candidates({ labelled: labelled("0.10.0", false) }), [own]);
  assert.deepEqual(candidates({ labelled: labelled("0.8.0") }), [own]);
  assert.deepEqual(candidates({ labelled: labelled("0.10.0"), installed: installed("0.11.0") }), [
    dirOf("0.11.0"),
    dirOf("0.10.0"),
    own,
  ]);
  assert.deepEqual(candidates({ labelled: labelled("0.11.0"), installed: installed("0.10.0") }), [
    dirOf("0.11.0"),
    own,
  ]);
  assert.deepEqual(candidates({ labelled: labelled("0.10.0"), installed: installed("0.10.0") }), [
    dirOf("0.10.0"),
    own,
  ]);
});

test("the first candidate is the copy the step moves to, and with no move there is only the own one", () => {
  const versions = ["0.8.0", "0.9.0", "0.10.0", "0.11.0"];
  for (const inLabel of versions) {
    for (const there of [true, false]) {
      for (const inCache of versions) {
        for (const come of [
          [],
          [failed("0.10.0", 1)],
          [failed("0.10.0", 1), failed("0.11.0", 1)],
        ]) {
          const at = {
            labelled: labelled(inLabel, there),
            installed: installed(inCache),
            moves: { come },
          };
          const next = step(at);
          const [first] = candidates(at);
          assert.equal(
            first,
            dirOf(next.kind === "move" ? next.to : OWN.version),
            JSON.stringify({ inLabel, there, inCache, come }),
          );
        }
      }
    }
  }
});

test("comeFailed keeps one failure for each copy and drops the ones that are over", () => {
  const moves: Moves = {
    seen: "0.11.0",
    update: failed("0.12.0", 1),
    come: [failed("0.10.0", 60_000), failed("0.11.0", 60_000), failed("0.9.5", MOVE_RETRY_MS)],
  };
  const now = failed("0.10.0", 0, "again");
  assert.deepEqual(comeFailed(moves, now), {
    seen: "0.11.0",
    update: moves.update,
    come: [failed("0.11.0", 60_000), now],
  });
});

test("whyOf makes one capped line with no backtick of any text", () => {
  assert.equal(whyOf("  a `b`\r\n\tc\u0000d  "), "a b c d");
  assert.equal(whyOf("x".repeat(300)).length, 200);
});

test("memoryOf reads back what movesLine writes, and nothing from other text", () => {
  const of = (text: string | null): Moves =>
    memoryOf({ labels: text === null ? {} : { [MOVES_LABEL]: text } }).moves;
  const moves: Moves = { seen: "0.12.0", update: failed("0.10.0", 1), come: [failed("0.11.0", 2)] };
  assert.deepEqual(of(movesLine(moves)), moves);
  assert.equal(movesLine(NONE), "");
  for (const text of [
    null,
    "",
    "x",
    "null",
    "[]",
    '{"seen":3,"update":1,"come":2}',
    '{"seen":"v1"}',
    '{"update":{"to":"v1","why":"w","atMs":1},"come":[null,{"to":"0.1.0"}]}',
  ]) {
    assert.deepEqual(of(text), NONE, String(text));
  }
});
