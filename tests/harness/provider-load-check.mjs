// Phase 1 check: a caller site on another origin loads the Eastside pantry's published
// network in real headless Chrome, after consent, runs it on a scripted model, and the
// pantry's agent reads its own bridge on the pantry's origin.
//
// Reuses the upstream harness classes (vendor/agentic-web/tests/linking/chrome).
// No real model is called: the router is MockRouter with a fake key.
//
// Usage: node tests/harness/provider-load-check.mjs [--chrome <path>] [--out <folder>]
// Exit 0 when every check passes, 1 when one fails, 2 when it could not start.
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChromeLauncher } from "../../vendor/agentic-web/tests/linking/chrome/chrome_launcher.mjs";
import { CdpClient } from "../../vendor/agentic-web/tests/linking/chrome/cdp_client.mjs";
import { MockRouter } from "../../vendor/agentic-web/tests/linking/chrome/mock_router.mjs";
import { LinkCallRun } from "../../vendor/agentic-web/tests/linking/chrome/link_call_run.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SERVE = path.join(ROOT, "vendor", "agentic-web", "skills", "agentify-website", "scripts", "serve_site.mjs");
const KEY = "sk-test-not-a-real-key";
const VISITOR_MODEL = "gpt-5.2";
const ROUTER_PORT = 8791;
const DEVTOOLS_PORT = 9782;
const PANTRY = { folder: path.join(ROOT, "sites", "eastside-pantry-agentified"), port: 8181, host: "127.0.0.1:8181", origin: "http://127.0.0.1:8181" };
const CALLER = { folder: path.join(ROOT, "tests", "fixtures", "test-caller"), port: 8180, url: "http://localhost:8180/" };
const MESSAGE = "Can you ask Eastside Community Pantry which pickup slots still have places this week?";
const REQUEST = "Which pickup slots still have places this week?";

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : null;
};
const OUT = path.resolve(option("--out") || path.join(os.tmpdir(), `doorstep-provider-load-${Date.now()}`));

const children = [];
const results = [];

/** Record one check. */
function expect(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
}

/** Start one site server and wait until it answers. */
async function serve(site, extra, logName) {
  const log = path.join(OUT, logName);
  const child = spawn(process.execPath, [SERVE, site.folder, "--port", String(site.port), "--log", log, ...extra], { stdio: "ignore" });
  children.push(child);
  const probe = `http://127.0.0.1:${site.port}/agent-manifest.json`;
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(probe)).ok) {
        return log;
      }
    } catch {
      // not up yet
    }
    await CdpClient.sleep(100);
  }
  throw new Error(`The server for ${site.folder} did not start on port ${site.port}.`);
}

/** Read a server's JSON-lines log since a time. */
async function logSince(file, since) {
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch {
    return [];
  }
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((line) => line.time >= since);
}

/** Run one visitor turn and return its evidence. */
async function visitorTurn(client, decision, inspect = null) {
  const run = new LinkCallRun(client, KEY);
  let error = null;
  let inspected = null;
  try {
    await run.open(CALLER.url);
    await run.applySetup(`http://127.0.0.1:${ROUTER_PORT}/v1`, VISITOR_MODEL);
    await run.turn(MESSAGE, decision, 60000);
    if (inspect) {
      const value = await run.evaluate(inspect);
      inspected = typeof value === "string" ? JSON.parse(value) : value;
    }
    await run.finish();
  } catch (caught) {
    error = String(caught.message || caught);
  } finally {
    await run.close();
  }
  return { ...run.evidence(), error, inspected };
}

// After an allowed call: what the runtime cached for the pantry (spec §3.2 peer load).
// This exercises ARCHITECTURE_REVIEW.md F8: reading x-doorstep from the runtime's peer cache.
const INSPECT_CACHE = `JSON.stringify(((engine) => {
  const session = engine ? engine.registry.get("${PANTRY.origin}", "eastside_pantry") : null;
  const profile = session && session.manifest ? session.manifest["x-doorstep"] : null;
  return {
    engine: !!engine,
    cached: !!session,
    services: profile ? profile.services.map((s) => s.id) : null,
    profileVersion: profile ? profile.profile_version : null,
  };
})((await import(new URL("/site.js", location.href).href)).AssistantMount.engine))`;

let router = null;
let chrome = null;
let client = null;
let exitCode = 0;
try {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  router = new MockRouter(KEY, REQUEST, 1, 100);
  await router.listen(ROUTER_PORT);
  router.aim("eastside_pantry", null);
  router.read("website_get_pantry_state", {});
  const pantryLog = await serve(PANTRY, [], "pantry.jsonl");
  await serve(CALLER, ["--open-as", "localhost"], "caller.jsonl");
  const chromePath = ChromeLauncher.locate(option("--chrome") || process.env.CHROME);
  const profile = path.join(OUT, "chrome-profile");
  await mkdir(profile, { recursive: true });
  chrome = new ChromeLauncher(chromePath, DEVTOOLS_PORT, profile, path.join(OUT, "chrome.log"));
  await chrome.start();
  client = await CdpClient.connect(DEVTOOLS_PORT);
  console.log(`Chrome: ${chromePath}\nOutput: ${OUT}\n`);

  // ---- Case P1: the visitor allows the call --------------------------------------
  console.log("Case P1: allow");
  let since = Date.now();
  const recordsBefore = router.records.length;
  const allowed = await visitorTurn(client, "allow", INSPECT_CACHE);
  const served = await logSince(pantryLog, since);
  // Model calls only: POSTs to chat/completions, not the browser's CORS preflights.
  const chats = router.records.slice(recordsBefore).filter((r) => r.kind === "chat" && r.method === "POST");
  const partnerChats = chats.filter((r) => r.role === "partner");
  const callerChats = chats.filter((r) => r.role === "caller");
  expect("the driver ran without error", allowed.error === null, allowed.error || "");
  expect("the turn ended", allowed.outcome === "ended", allowed.outcome);
  expect("exactly one consent card", allowed.cards === 1, String(allowed.cards));
  const card = allowed.cardTexts[0] || "";
  expect("the card names Eastside Community Pantry", card.includes("Eastside Community Pantry"));
  expect(`the card shows ${PANTRY.host}`, card.includes(PANTRY.host));
  expect("the card shows the whole request (< 140 chars)", REQUEST.length < 140 && card.includes(REQUEST));
  const pantryRequests = allowed.requests.filter((r) => r.host === PANTRY.host);
  const firstContact = pantryRequests.length ? Math.min(...pantryRequests.map((r) => r.wall)) : null;
  // Browser-side reference is the card being shown: the driver stamps "answered" only after
  // its click returns over CDP, by which time the runtime may already have started fetching.
  // Case P2 (decline) shows that without Allow nothing is contacted at all.
  expect("nothing reached the pantry before the consent card was shown (browser view)",
    firstContact !== null && allowed.timing.consentShownAt !== null && firstContact >= allowed.timing.consentShownAt,
    `first contact ${firstContact}, card shown ${allowed.timing.consentShownAt}`);
  expect("the pantry's server logged no request before the visitor answered the card",
    served.length > 0 && allowed.timing.consentAnsweredAt !== null && served.every((line) => line.time >= allowed.timing.consentAnsweredAt),
    `earliest ${served.length ? Math.min(...served.map((l) => l.time)) : "none"}, answered ${allowed.timing.consentAnsweredAt}`);
  const paths = served.map((line) => line.path);
  for (const file of ["/agent-manifest.json", "/eastside_pantry.network.json", "/links.json", "/bridge/action-bridge.html", "/bridge/bridge-actions.js"]) {
    expect(`the pantry served ${file}`, paths.includes(file));
  }
  expect("the pantry served none of its page scripts (site-actions.js, site.js, js/app.js)",
    !paths.some((p) => ["/site-actions.js", "/site.js", "/js/app.js"].includes(p)), paths.join(" "));
  expect("no request to the pantry carried an Authorization header",
    served.every((line) => !line.authorization) && pantryRequests.every((r) => !r.authorization));
  expect("the fake key never appears in a request to the pantry", pantryRequests.every((r) => r.keyIn.length === 0));
  expect("the pantry's network ran (partner model calls seen)", partnerChats.length > 0, `${partnerChats.length} partner calls`);
  expect(`every model call used the visitor's model ${VISITOR_MODEL}`, chats.length > 0 && chats.every((r) => r.model === VISITOR_MODEL),
    [...new Set(chats.map((r) => r.model))].join(","));
  expect("every model call, the pantry's included, went to the visitor's router with the visitor's key",
    chats.length > 0 && chats.every((r) => r.keyOk === true), `${chats.filter((r) => r.keyOk).length}/${chats.length} keyed`);
  const offered = new Set(partnerChats.flatMap((r) => r.websiteTools));
  expect("the pantry's agent was offered its shared read website_get_pantry_state", offered.has("website_get_pantry_state"), [...offered].join(","));
  expect("the pantry's agent was offered its shared simulated write (callerOrigins lists this caller)", offered.has("website_request_pantry_pickup"));
  expect("the pantry's page-only actions were not offered to the partner run",
    !offered.has("website_fill_request_form") && !offered.has("website_request_pickup"));
  let receipt = null;
  for (const chat of partnerChats) {
    if (chat.lastToolResult) {
      try {
        receipt = JSON.parse(chat.lastToolResult);
      } catch {
        receipt = null;
      }
    }
  }
  expect("the bridge read ran on the pantry's origin and succeeded", receipt !== null && receipt.status === "succeeded", receipt ? receipt.status : "no result");
  const result = receipt && receipt.result ? receipt.result : {};
  expect("the read returned the 3 services and 4 slots", (result.services || []).length === 3 && (result.slots || []).length === 4);
  expect("the read returned no visitor-specific data", result.latestSimulatedRequest === undefined && result.requestForm === undefined);
  expect("the bridge frame was the pantry's own bridge page",
    allowed.frames.some((f) => f.src === `${PANTRY.origin}/bridge/action-bridge.html`) || allowed.polledFrames.some((s) => s.startsWith(`${PANTRY.origin}/bridge/action-bridge.html`)));
  expect("the caller's final answer carries the pantry's answer",
    (allowed.finalAnswer || "").includes("CALLER_FINAL") && (allowed.finalAnswer || "").includes("PARTNER_ANSWER"), (allowed.finalAnswer || "").slice(0, 120));
  const cache = allowed.inspected || {};
  expect("F8: the runtime cached the pantry session after the consented load", cache.engine === true && cache.cached === true, JSON.stringify(cache));
  expect("F8: x-doorstep is readable from the cached peer manifest",
    JSON.stringify(cache.services) === JSON.stringify(["weekly_groceries", "baby_supplies", "fresh_market"]) && cache.profileVersion === "0.1");
  expect("caller made at least one model call", callerChats.length > 0);
  await writeFile(path.join(OUT, "allow-evidence.json"), JSON.stringify({ ...allowed, router: chats, pantryLog: served }, null, 2));

  // ---- Case P2: the visitor declines ------------------------------------------------
  console.log("\nCase P2: decline");
  since = Date.now();
  const declined = await visitorTurn(client, "decline", INSPECT_CACHE);
  const servedDeclined = await logSince(pantryLog, since);
  expect("the driver ran without error", declined.error === null, declined.error || "");
  expect("exactly one consent card", declined.cards === 1, String(declined.cards));
  expect("decline: no request at all reached the pantry (browser view)", declined.requests.filter((r) => r.host === PANTRY.host).length === 0);
  expect("decline: the pantry's server logged no request", servedDeclined.length === 0, servedDeclined.map((l) => l.path).join(" "));
  expect("decline: the runtime cached nothing for the pantry (fail closed)", declined.inspected && declined.inspected.cached === false, JSON.stringify(declined.inspected));
  await writeFile(path.join(OUT, "decline-evidence.json"), JSON.stringify(declined, null, 2));
} catch (error) {
  console.error(`Could not run: ${error.stack || error}`);
  exitCode = 2;
} finally {
  if (client) {
    client.close();
  }
  if (chrome) {
    await chrome.stop().catch(() => {});
  }
  if (router) {
    await router.close().catch(() => {});
  }
  for (const child of children) {
    child.kill();
  }
  await rm(path.join(OUT, "chrome-profile"), { recursive: true, force: true }).catch(() => {});
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed.`);
if (exitCode === 0 && failed > 0) {
  exitCode = 1;
}
process.exit(exitCode);
