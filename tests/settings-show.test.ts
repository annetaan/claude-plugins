import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSettings } from "../plugins/annetaan/scripts/pure/settings-file.ts";
import { showFields } from "../plugins/annetaan/scripts/pure/settings-show.ts";

const file = (level: string, evaluated: string, reviewBy: string, runners = ""): string =>
  `---\nlevel: ${level}\n${runners}evaluated: ${evaluated}\nreview-by: ${reviewBy}\n---\n\n# Level\n`;

const DEFAULTS = {
  "workflow-design": "claude",
  "workflow-design-reviewer": "agy",
  "issue-planner": "agy",
};

const SHARED = `---
exclude-labels: [wontfix, idea]
level: high
runners:
  workflow-design: agy
express: true
merge-resolver: bash scripts/resolve.sh
decisions: issue
notes: kept
  - first
  - second
evaluated: 2026-01-01
review-by: 2026-04-01
---

Body.
`;

const NOT_A_COUNT = {
  runs: null,
  problem: ".claude/annetaan-settings.md: drive-runs is not a whole number from 1",
};

const NO_LINE = { runs: null, problem: null, lines: [] };

test("show: express true in the front matter prints express true", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01", "express: true\n")),
  };
  assert.equal(showFields(read, null, "2026-02-01")["express"], true);
  assert.equal(showFields(read, "standard", "2026-02-01")["express"], true);
});

test("show: no express key prints express false", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01")),
  };
  assert.equal(showFields(read, null, "2026-02-01")["express"], false);
  assert.equal(showFields({ problem: "offline" }, null, "2026-02-01")["express"], false);
  const invalid = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01", "express: on\n")),
  };
  assert.equal(showFields(invalid, null, "2026-02-01")["express"], false);
});

test("show: decisions pr with express: true prints decisions pr and express true", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(
      file("high", "2026-01-01", "2026-04-01", "express: true\ndecisions: pr\n"),
    ),
  };
  const shown = showFields(read, null, "2026-02-01");
  assert.equal(shown["decisions"], "pr");
  assert.equal(shown["express"], true);
  assert.equal(shown["warning"], null);
  const off = {
    ...read,
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01", "decisions: pr\n")),
  };
  assert.equal(showFields(off, null, "2026-02-01")["express"], false);
});

test("show: no decisions line prints decisions issue", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01", "express: true\n")),
  };
  assert.equal(showFields(read, null, "2026-02-01")["decisions"], "issue");
  assert.equal(showFields({ problem: "offline" }, null, "2026-02-01")["decisions"], "issue");
  const invalid = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01", "decisions: no\n")),
  };
  assert.equal(showFields(invalid, null, "2026-02-01")["decisions"], "issue");
  assert.match(
    String(showFields(invalid, null, "2026-02-01")["warning"]),
    /decisions is not issue, pr or ask; ignored$/u,
  );
});

test("show: decisions ask prints decisions ask and express false even with express: true", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(
      file("high", "2026-01-01", "2026-04-01", "express: true\ndecisions: ask\n"),
    ),
  };
  const shown = showFields(read, null, "2026-02-01");
  assert.equal(shown["decisions"], "ask");
  assert.equal(shown["express"], false);
  assert.equal(shown["level"], "high");
  assert.equal(shown["warning"], null);
});

test("showFields warns when review-by has passed and an override wins", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01")),
  };
  const late = showFields(read, null, "2026-05-01");
  assert.equal(late["level"], "high");
  assert.equal(late["source"], "file");
  assert.match(String(late["warning"]), /review-by 2026-04-01 has passed/);
  const overridden = showFields(read, "standard", "2026-02-01");
  assert.equal(overridden["source"], "override");
  assert.equal(overridden["warning"], null);
  assert.deepEqual(overridden["seats"], { a: { model: "opus", effort: "high", fallback: null } });
});

test("showFields warns of an unknown runner role and a passed review-by together", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(
      file("high", "2026-01-01", "2026-04-01", "runners:\n  workflow-worker: agy\n"),
    ),
  };
  assert.equal(
    showFields(read, null, "2026-05-01")["warning"],
    "origin/main:.claude/annetaan-settings.md: unknown runner role: workflow-worker; use workflow-design, workflow-design-reviewer or issue-planner; review-by 2026-04-01 has passed; /annetaan:settings re-evaluates it",
  );
});

test("showFields gives line from the level and source it settles, override included", () => {
  const today = "2026-02-01";
  const high = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01")),
  };
  assert.equal(
    showFields({ problem: null, ref: "origin/main", settings: parseSettings(null) }, null, today)[
      "line"
    ],
    "level standard (default)",
  );
  assert.equal(showFields(high, null, today)["line"], "level high (file)");
  assert.equal(showFields(high, "standard", today)["line"], "level standard (override)");
  assert.equal(
    showFields({ problem: "origin names no default branch" }, null, today)["line"],
    "level standard (default)",
  );
});

test("showFields gives the file's runners, and the defaults when there is no file, the file is ignored or the branch cannot be read", () => {
  const today = "2026-02-01";
  const block = "runners:\n  workflow-design: agy\n  issue-planner: claude\n";
  const given = { ...DEFAULTS, "workflow-design": "agy", "issue-planner": "claude" };
  const read = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01", block)),
  };
  assert.deepEqual(showFields(read, null, today)["runners"], given);
  assert.deepEqual(showFields(read, "standard", today)["runners"], given);
  assert.equal(Object.hasOwn(showFields(read, null, today), "runner"), false);
  assert.deepEqual(
    showFields({ problem: null, ref: "origin/main", settings: parseSettings(null) }, null, today)[
      "runners"
    ],
    DEFAULTS,
  );
  const ignored = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("low", "2026-01-01", "2026-04-01", block)),
  };
  assert.deepEqual(showFields(ignored, null, today)["runners"], DEFAULTS);
  const legacy = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(file("high", "2026-01-01", "2026-04-01", "runner: claude\n")),
  };
  const shown = showFields(legacy, null, today);
  assert.deepEqual(shown["runners"], DEFAULTS);
  assert.equal(shown["level"], "standard");
  assert.equal(
    shown["warning"],
    "origin/main:.claude/annetaan-settings.md: runner is replaced by runners; ignored",
  );
  assert.deepEqual(
    showFields({ problem: "origin names no default branch" }, null, today)["runners"],
    DEFAULTS,
  );
});

test("showFields gives kept, the lines of every key the settings skill does not own, verbatim and in file order", () => {
  const today = "2026-02-01";
  const read = { problem: null, ref: "origin/main", settings: parseSettings(SHARED) };
  const shown = showFields(read, null, today);
  assert.deepEqual(shown["kept"], [
    "exclude-labels: [wontfix, idea]",
    "merge-resolver: bash scripts/resolve.sh",
    "notes: kept",
    "  - first",
    "  - second",
  ]);
  assert.deepEqual([shown["level"], shown["express"], shown["warning"]], ["high", true, null]);
  const legacy = {
    problem: null,
    ref: "origin/main",
    settings: parseSettings(
      SHARED.replace("runners:\n  workflow-design: agy\n", "runner: claude\n"),
    ),
  };
  const ignored = showFields(legacy, null, today);
  assert.match(String(ignored["warning"]), /runner is replaced by runners; ignored$/u);
  assert.deepEqual(ignored["kept"], shown["kept"]);
});

test("showFields gives kept [] with no file, no front matter or an unreadable branch", () => {
  const today = "2026-02-01";
  assert.deepEqual(
    showFields({ problem: null, ref: "origin/main", settings: parseSettings(null) }, null, today)[
      "kept"
    ],
    [],
  );
  assert.deepEqual(
    showFields(
      { problem: null, ref: "origin/main", settings: parseSettings("exclude-labels: [a]\n") },
      null,
      today,
    )["kept"],
    [],
  );
  assert.deepEqual(showFields({ problem: "offline" }, null, today)["kept"], []);
});

test("showFields gives driveRuns, and a bad value changes no other field", () => {
  const shown = (level: string, line: string) =>
    showFields(
      {
        problem: null,
        ref: "origin/main",
        settings: parseSettings(file(level, "2026-01-01", "2026-04-01", `express: true\n${line}`)),
      },
      null,
      "2026-02-01",
    );
  const good = shown("high", "drive-runs: 1\n");
  assert.deepEqual(good.driveRuns, { runs: 1, problem: null, lines: ["drive-runs: 1"] });
  assert.deepEqual(good.kept, []);
  assert.deepEqual([good.warning, good.express, good.level], [null, true, "high"]);
  const bad = shown("high", "drive-runs: x\n");
  assert.deepEqual(bad, { ...good, driveRuns: { ...NOT_A_COUNT, lines: ["drive-runs: x"] } });
  const ignored = shown("low", "drive-runs: 4\n");
  assert.match(String(ignored.warning), /; ignored$/u);
  assert.deepEqual(ignored.driveRuns, { runs: 4, problem: null, lines: ["drive-runs: 4"] });
  assert.deepEqual(ignored.kept, []);
  assert.deepEqual(showFields({ problem: "offline" }, null, "2026-02-01").driveRuns, NO_LINE);
});

test("show prints the skill map", () => {
  const today = "2026-02-01";
  const block =
    "skills:\n  - label: bug\n    skill: acme:fix\n    for: Faults\n    default: true\n";
  const shown = (text: string | null) =>
    showFields({ problem: null, ref: "origin/main", settings: parseSettings(text) }, null, today);
  const good = shown(file("high", "2026-01-01", "2026-04-01", block));
  assert.deepEqual(good.skills, {
    entries: [{ label: "bug", skill: "acme:fix", for: "Faults", default: true }],
    lines: block.trimEnd().split("\n"),
  });
  assert.deepEqual(good.kept, []);
  const bad = shown(file("high", "2026-01-01", "2026-04-01", "skills:\n"));
  assert.deepEqual(bad, {
    ...good,
    skills: {
      problems: [".claude/annetaan-settings.md: skills has no entry"],
      lines: ["skills:"],
    },
  });
  assert.deepEqual(shown(null).skills, { entries: [], lines: [] });
  assert.deepEqual(showFields({ problem: "offline" }, null, today).skills, {
    entries: [],
    lines: [],
  });
});
