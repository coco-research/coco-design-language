#!/usr/bin/env node
/**
 * Regression tests for scripts/check-editions.mjs.
 * Proves:
 *   1. Empty --editions selection fails non-zero.
 *   2. Unknown / unmapped edition fails non-zero.
 *   3. A phone-only (@media max-width: 799px) contrast defect fails non-zero at 390px.
 */

import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const checker = path.join(repoRoot, "scripts", "check-editions.mjs");

function runChecker(extraArgs) {
  return spawnSync(process.execPath, [checker, ...extraArgs], {
    cwd: repoRoot,
    encoding: "utf-8",
    env: process.env,
  });
}

// 1. Empty --editions selection must fail
const emptyRes = runChecker(["--editions", ""]);
assert.notStrictEqual(emptyRes.status, 0, "empty --editions must fail");
assert.match(emptyRes.stderr + emptyRes.stdout, /empty edition selection/i);
console.log("PASS: empty --editions selection rejected");

// 2. Unknown / missing edition must fail
const unknownRes = runChecker(["--editions", "nonexistent"]);
assert.notStrictEqual(unknownRes.status, 0, "unknown edition must fail");
assert.match(unknownRes.stderr + unknownRes.stdout, /missing signal\/nonexistent\.css/i);
console.log("PASS: unknown edition rejected");

// 3. Planted phone-only low-contrast rule must fail specifically at 390px
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "signal-checker-test-"));
try {
  fs.cpSync(path.join(repoRoot, "signal"), path.join(tmpRoot, "signal"), { recursive: true });
  fs.cpSync(path.join(repoRoot, "docs"), path.join(tmpRoot, "docs"), { recursive: true });
  const badNative = path.join(tmpRoot, "signal", "native.css");
  fs.appendFileSync(
    badNative,
    "\n@media (max-width: 799px) { .lede { color: #d8d8d8 !important; background: #eceef5 !important; } }\n"
  );
  const phoneRes = runChecker(["--root", tmpRoot, "--editions", "native"]);
  assert.notStrictEqual(phoneRes.status, 0, "phone-only contrast defect must fail checker");
  assert.match(phoneRes.stderr + phoneRes.stdout, /native\/light\/390: contrast/);
  console.log("PASS: phone-only contrast failure caught and reported at 390px");
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

console.log("CHECKER_TESTS_PASS: 3/3");
