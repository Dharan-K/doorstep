// Copies packages/doorstep-profile/{profile,evaluate}.js into a site, which must serve them
// from its own folder. --check copies nothing and exits 1 when a copy differs.
// Usage: node scripts/sync-doorstep-package.mjs <site folder> [--check]
import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILES = ["profile.js", "evaluate.js"];
const args = process.argv.slice(2);
const check = args.includes("--check");
const site = args.find((arg) => !arg.startsWith("--"));
if (!site) {
  console.error("Usage: node scripts/sync-doorstep-package.mjs <site folder> [--check]");
  process.exit(2);
}
const target = path.resolve(site, "js", "doorstep-profile");
let stale = 0;
await mkdir(target, { recursive: true });
for (const file of FILES) {
  const source = path.join(ROOT, "packages", "doorstep-profile", file);
  const copy = path.join(target, file);
  const want = await readFile(source, "utf8");
  const have = await readFile(copy, "utf8").catch(() => null);
  if (have === want) {
    continue;
  }
  if (check) {
    stale += 1;
    console.log(`ERROR: ${copy} differs from packages/doorstep-profile/${file}`);
  } else {
    await copyFile(source, copy);
    console.log(`Copied ${file} to ${target}`);
  }
}
if (check && stale) {
  process.exit(1);
}
console.log(`OK: ${target} matches packages/doorstep-profile (${FILES.join(", ")}).`);
