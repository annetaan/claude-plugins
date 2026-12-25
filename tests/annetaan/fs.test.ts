import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exists, isDirectory, isFile } from "../../plugins/annetaan/scripts/fs.ts";

const tmp = mkdtempSync(join(tmpdir(), "fs-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const file = join(tmp, "file");
const directory = join(tmp, "directory");
writeFileSync(file, "");
mkdirSync(directory);

const linkTo = (target: string, name: string): string => {
  const link = join(tmp, name);
  symlinkSync(target, link);
  return link;
};

const checks = (path: string) => ({
  exists: exists(path),
  isFile: isFile(path),
  isDirectory: isDirectory(path),
});

test("a file and a directory are told apart", () => {
  assert.deepEqual(checks(file), { exists: true, isFile: true, isDirectory: false });
  assert.deepEqual(checks(directory), { exists: true, isFile: false, isDirectory: true });
});

test("isFile and isDirectory follow a symlink", () => {
  assert.deepEqual(checks(linkTo(file, "to-file")), {
    exists: true,
    isFile: true,
    isDirectory: false,
  });
  assert.deepEqual(checks(linkTo(directory, "to-directory")), {
    exists: true,
    isFile: false,
    isDirectory: true,
  });
});

test("a broken symlink exists and is neither a file nor a directory", () => {
  assert.deepEqual(checks(linkTo(join(tmp, "gone"), "broken")), {
    exists: true,
    isFile: false,
    isDirectory: false,
  });
});

test("a missing path is none of the three", () => {
  assert.deepEqual(checks(join(tmp, "missing")), {
    exists: false,
    isFile: false,
    isDirectory: false,
  });
});
