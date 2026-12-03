// Writes a provider site's Doorstep profile into its agent-manifest.json ("x-doorstep").
// Usage: node scripts/sync-doorstep-profile.mjs <site folder> [--check]
// The site must have js/doorstep-profile.js exporting doorstepProfile().
// The profile is validated first; an invalid profile is never written.
// --check writes nothing and exits 1 when the manifest is missing or out of date.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { validateProfile } from "../packages/doorstep-profile/profile.js";

const args = process.argv.slice(2);
const check = args.includes("--check");
const site = args.find((arg) => !arg.startsWith("--"));
if (!site) {
  console.error("Usage: node scripts/sync-doorstep-profile.mjs <site folder> [--check]");
  process.exit(2);
}
const manifestPath = path.resolve(site, "agent-manifest.json");
const { doorstepProfile } = await import(pathToFileURL(path.resolve(site, "js", "doorstep-profile.js")).href);
const profile = doorstepProfile();
const problems = validateProfile(profile);
if (problems.length) {
  console.log(`ERROR: the profile from ${site}/js/doorstep-profile.js is invalid:`);
  for (const problem of problems) {
    console.log(`  - ${problem}`);
  }
  process.exit(1);
}
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const current = JSON.stringify(manifest["x-doorstep"] ?? null);
const wanted = JSON.stringify(profile);
if (check) {
  if (current === wanted) {
    console.log(`OK: x-doorstep in ${manifestPath} is valid and up to date (${profile.services.length} services).`);
    process.exit(0);
  }
  console.log(`ERROR: x-doorstep in ${manifestPath} is missing or out of date. Run without --check.`);
  process.exit(1);
}
manifest["x-doorstep"] = profile;
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote x-doorstep (${profile.services.length} services) to ${manifestPath}.`);
