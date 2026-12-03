// Checks that a site's runtime/ folder is byte for byte the pinned upstream runtime.
// Usage: node scripts/verify-runtime-pin.mjs <site folder> [<site folder> ...]
// Exits 1 on any missing, extra or changed file.
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUMS = path.join(ROOT, "vendor", "RUNTIME_SHA256SUMS.txt");

/**
 * Read the pinned sums as a map of relative path to sha256.
 *
 * :return: The map.
 */
async function pinnedSums() {
  const sums = new Map();
  for (const line of (await readFile(SUMS, "utf8")).split("\n")) {
    const match = line.match(/^([0-9a-f]{64}) [ *]\.\/(.+)$/);
    if (match) {
      sums.set(match[2], match[1]);
    }
  }
  return sums;
}

/**
 * List every file under a folder, as forward-slash relative paths.
 *
 * :param dir: The folder.
 * :param base: The folder the paths are relative to.
 * :return: The relative paths.
 */
async function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...await listFiles(full, base));
    } else {
      out.push(path.relative(base, full).split(path.sep).join("/"));
    }
  }
  return out;
}

const sites = process.argv.slice(2);
if (!sites.length) {
  console.error("Usage: node scripts/verify-runtime-pin.mjs <site folder> [...]");
  process.exit(2);
}
const pinned = await pinnedSums();
let failed = false;
for (const site of sites) {
  const runtime = path.resolve(site, "runtime");
  const problems = [];
  const files = new Set(await listFiles(runtime));
  for (const [file, sum] of pinned) {
    if (!files.has(file)) {
      problems.push(`missing ${file}`);
      continue;
    }
    const actual = createHash("sha256").update(await readFile(path.join(runtime, file))).digest("hex");
    if (actual !== sum) {
      problems.push(`changed ${file}`);
    }
  }
  for (const file of files) {
    if (!pinned.has(file)) {
      problems.push(`extra ${file}`);
    }
  }
  if (problems.length) {
    failed = true;
    console.log(`FAIL ${site}: ${problems.length} problem(s)`);
    for (const problem of problems) {
      console.log(`  - ${problem}`);
    }
  } else {
    console.log(`OK ${site}: ${pinned.size} runtime files match the pin (agentic-web f8a4713)`);
  }
}
process.exit(failed ? 1 : 0);
