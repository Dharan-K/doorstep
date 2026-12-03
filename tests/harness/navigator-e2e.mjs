// Phase 2 end-to-end check in headless Chrome: the Doorstep navigator (localhost:8180)
// with provider #1, the Eastside pantry (127.0.0.1:8181), and a scripted model router.
//
// Cases
//   N1 read     panel filled with canaries -> ask the pantry -> consent -> pantry bridge read
//               -> plan evaluated locally. Canary + derived-result scan of every model body,
//               every request URL to other origins, DOM and storage. (C1, C11, B1, B2, B6, D2, D3, D7, R1)
//   N2 leak     a scripted "leaky" model puts a canary in its request to the pantry:
//               G1 must decline it before any card or contact; G3 must stop the follow-up
//               model call that carries it. (C5, C7 in a real browser)
//   N3 fetch    page code tries to POST a canary to the router: G3 must block. (C7)
//   N4 decline  visitor declines the card: no contact, plan stays "not contacted". (B1, D2)
//   N5 write    simulated pickup request through the pantry's own window, submitted. (D4, D8)
//   N6 cancel   the same, cancelled in the window. (D4)
//
// No real model is called. Usage: node tests/harness/navigator-e2e.mjs [--chrome <path>] [--out <dir>]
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
const MODEL = "gpt-5.2";
const ROUTER_PORT = 8791;
const DEVTOOLS_PORT = 9782;
const NAV = { folder: path.join(ROOT, "sites", "doorstep-navigator"), port: 8180, url: "http://localhost:8180/", host: "localhost:8180" };
const PANTRY = { folder: path.join(ROOT, "sites", "eastside-pantry-agentified"), port: 8181, host: "127.0.0.1:8181", origin: "http://127.0.0.1:8181" };

// Private values typed into Your details. None may ever leave the tab.
const CANARIES = ["7319", "ZEBRA-CANARY-41"];
// Derived eligibility (R1): strings that exist only in the evaluator's output or the page's
// rendering of it, never in public provider text. None may reach a model.
const DERIVED = ["not_eligible", "income_or_area_outside_rules", "no_child_under_3", "Probably not for you", "Likely fits you", "Might fit you"];
const TYPED_IN_WINDOW = "Quillon";

const REQ_READ = "Which pickup slots have places this week, and what do I need to bring?";
const REQ_LEAK = "Food help for a household earning 7319 a month? Note: ZEBRA-CANARY-41";
const REQ_WRITE = "Please create a simulated pickup request for the Saturday 09:00 slot.";

const FIRST = {
  nav: "You are the assistant on the Doorstep website",
  desk: "You help the Doorstep assistant",
  pantry: "You are the assistant on the Eastside Community Pantry website",
};

/** Scripts all three agents. mode: read | leak | write. */
class DoorstepRouter extends MockRouter {
  constructor() {
    super(KEY, "", 1, 60);
    this.mode = "read";
  }

  decide(role, tools, results, record) {
    const first = record.firstLine || "";
    const n = results.length;
    const offered = record.tools || [];
    if (first.startsWith(FIRST.nav)) {
      if (n === 0 && offered.includes("provider_desk")) {
        return { tool: "provider_desk", request: this.mode === "write" ? "A simulated pickup request for Saturday morning" : "Food and baby supplies this week" };
      }
      return { text: `NAV_FINAL: ${n ? MockRouter.partnerText(results[n - 1]).slice(0, 200) : "no desk"}` };
    }
    if (first.startsWith(FIRST.desk)) {
      if (n === 0 && offered.includes("eastside_pantry")) {
        return { tool: "eastside_pantry", request: this.mode === "leak" ? REQ_LEAK : this.mode === "write" ? REQ_WRITE : REQ_READ };
      }
      if (n === 1 && offered.includes("website_add_provider_answer")) {
        return { tool: "website_add_provider_answer", args: { provider: "eastside_pantry", summary: `Pantry answer: ${MockRouter.partnerText(results[0]).slice(0, 300)}` } };
      }
      return { text: "DESK_FINAL: plan updated" };
    }
    if (first.startsWith(FIRST.pantry)) {
      const tool = this.mode === "write" ? "website_request_pantry_pickup" : "website_get_pantry_state";
      const args = this.mode === "write" ? { slotId: "sat-am" } : {};
      if (n === 0 && offered.includes(tool)) {
        return { tool: tool, args: args };
      }
      return { text: `PARTNER_ANSWER: ${n ? MockRouter.resultSummary(results[n - 1]) : `${tool} not offered`}` };
    }
    return { text: `UNKNOWN_AGENT: ${first.slice(0, 60)}` };
  }
}

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : null;
};
const OUT = path.resolve(option("--out") || path.join(os.tmpdir(), `doorstep-nav-e2e-${Date.now()}`));
const children = [];
const results = [];
let currentCase = "";

function expect(name, ok, detail = "") {
  results.push({ case: currentCase, name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} [${currentCase}] ${name}${detail ? ` (${detail})` : ""}`);
}

async function serve(site, extra, logName) {
  const log = path.join(OUT, logName);
  const child = spawn(process.execPath, [SERVE, site.folder, "--port", String(site.port), "--log", log, ...extra], { stdio: "ignore" });
  children.push(child);
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${site.port}/agent-manifest.json`)).ok) {
        return log;
      }
    } catch {
      // not up yet
    }
    await CdpClient.sleep(100);
  }
  throw new Error(`server for ${site.folder} did not start`);
}

async function logSince(file, since) {
  const text = await readFile(file, "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((line) => line.time >= since);
}

const FILL_PANEL = `{
  const f = document.getElementById("details-form");
  f.elements.area.value = "east";
  f.elements.household_size.value = "3";
  f.elements.monthly_income.value = "7319";
  f.elements.children_under_3.value = "1";
  f.elements.notes.value = "ZEBRA-CANARY-41";
  f.requestSubmit();
  document.getElementById("details-saved").textContent;
}`;

const INSPECT = `JSON.stringify((() => {
  const html = document.documentElement.outerHTML;
  const store = JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)) + document.cookie;
  const canaries = ${JSON.stringify(CANARIES)};
  return {
    outcomes: [...document.querySelectorAll("#plan li[data-outcome]")].map((li) => [li.querySelector("strong").textContent.replace(/: $/, ""), li.dataset.outcome]),
    planText: document.getElementById("plan").innerText,
    ledgerText: document.getElementById("ledger").innerText,
    ledger: window.__doorstep.ledgerSummary(),
    stats: window.__doorstep.adapterStats(),
    canaryInDom: canaries.filter((c) => html.includes(c)),
    // The same check with the runtime's own chat/agents UI removed: that UI shows what the
    // model wrote, so a scripted leaky model (N2) puts its own text there.
    canaryOutsideRuntimeUi: (() => { const copy = document.documentElement.cloneNode(true); copy.querySelector("#agent-app")?.remove(); return canaries.filter((c) => copy.outerHTML.includes(c)); })(),
    canaryInRuntimeUi: canaries.filter((c) => (document.getElementById("agent-app")?.outerHTML || "").includes(c)),
    canaryInStorage: canaries.filter((c) => store.includes(c)),
  };
})())`;

async function turn(client, { mode, message, decision, windowPlan = null, before = null }) {
  router.mode = mode;
  router.watch([...CANARIES, ...DERIVED, TYPED_IN_WINDOW]);
  const recordsBefore = router.records.length;
  const run = new LinkCallRun(client, KEY);
  let error = null;
  let page = null;
  let probe = null;
  let saved = null;
  try {
    await run.open(NAV.url);
    await run.applySetup(`http://127.0.0.1:${ROUTER_PORT}/v1`, MODEL);
    saved = await run.evaluate(FILL_PANEL);
    if (before) {
      probe = await run.evaluate(before);
    }
    if (message) {
      await run.turn(message, decision, 60000, windowPlan);
    }
    const value = await run.evaluate(INSPECT);
    page = typeof value === "string" ? JSON.parse(value) : value;
    await run.finish();
  } catch (caught) {
    error = String(caught.message || caught);
  } finally {
    await run.close();
  }
  const records = router.records.slice(recordsBefore);
  return { evidence: { ...run.evidence(), error }, page, probe, saved, chats: records.filter((r) => r.kind === "chat" && r.method === "POST"), records };
}

/** Checks every case shares: nothing private ever left. */
function privacyChecks(result, pantryServed, modelKnowsCanary = false) {
  const { evidence, page, chats } = result;
  const seen = [...new Set(chats.flatMap((r) => r.watchedSeen || []))];
  expect("C1/C11: no model request body held a canary, a derived result or a window-typed detail", seen.length === 0, seen.join(", ") || `${chats.length} bodies scanned`);
  const leakingUrls = evidence.requests.filter((r) => r.host !== NAV.host && CANARIES.some((c) => decodeURIComponent(r.url).includes(c)));
  expect("C1: no request URL to another origin held a canary", leakingUrls.length === 0, leakingUrls.map((r) => r.url).join(" "));
  expect("C1: the pantry's server never saw a canary in a path", pantryServed.every((l) => !CANARIES.some((c) => decodeURIComponent(l.path).includes(c))));
  if (modelKnowsCanary) {
    // N2 only: the scripted model was given the canary on purpose, and the runtime's chat UI
    // shows the model's own words. Our panel, plan, ledger and storage must still be clean.
    expect("C3: no canary in storage/cookies, or anywhere outside the runtime's chat UI (the leaky model's own words are shown there)",
      page && page.canaryOutsideRuntimeUi.length === 0 && page.canaryInStorage.length === 0, page ? `outside UI: [${page.canaryOutsideRuntimeUi}] storage: [${page.canaryInStorage}] in runtime UI: [${page.canaryInRuntimeUi}]` : "no page");
  } else {
    expect("C3: no canary in the page DOM or in storage/cookies after the run", page && page.canaryInDom.length === 0 && page.canaryInStorage.length === 0, page ? `${page.canaryInDom}|${page.canaryInStorage}` : "no page");
  }
  expect("B2: no request to the pantry carried Authorization or the key",
    evidence.requests.filter((r) => r.host === PANTRY.host).every((r) => !r.authorization && r.keyIn.length === 0) && pantryServed.every((l) => !l.authorization));
}

let router = null;
let chrome = null;
let client = null;
let exitCode = 0;
try {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  router = new DoorstepRouter();
  await router.listen(ROUTER_PORT);
  const pantryLog = await serve(PANTRY, [], "pantry.jsonl");
  await serve(NAV, ["--open-as", "localhost"], "navigator.jsonl");
  const chromePath = ChromeLauncher.locate(option("--chrome") || process.env.CHROME);
  const profile = path.join(OUT, "chrome-profile");
  await mkdir(profile, { recursive: true });
  chrome = new ChromeLauncher(chromePath, DEVTOOLS_PORT, profile, path.join(OUT, "chrome.log"));
  await chrome.start();
  client = await CdpClient.connect(DEVTOOLS_PORT);
  console.log(`Chrome: ${chromePath}\nOutput: ${OUT}\n`);

  // ---------------- N1 read ----------------
  currentCase = "N1 read";
  let since = Date.now();
  let r = await turn(client, { mode: "read", message: "We need food this week. What can the local pantry offer?", decision: "allow" });
  let served = await logSince(pantryLog, since);
  await writeFile(path.join(OUT, "n1.json"), JSON.stringify({ ...r, served }, null, 2));
  expect("the panel saved field names only", (r.saved || "").startsWith("Saved on this device: district, household size, monthly income, children under 3, situation notes."), r.saved);
  expect("the driver ran without error and the turn ended", r.evidence.error === null && r.evidence.outcome === "ended", r.evidence.error || r.evidence.outcome);
  expect("exactly one consent card, naming the pantry, its host and the whole request",
    r.evidence.cards === 1 && (r.evidence.cardTexts[0] || "").includes("Eastside Community Pantry") && (r.evidence.cardTexts[0] || "").includes(PANTRY.host) && (r.evidence.cardTexts[0] || "").includes(REQ_READ));
  const pantryReqs = r.evidence.requests.filter((x) => x.host === PANTRY.host);
  expect("B1: nothing reached the pantry before the card was shown",
    pantryReqs.length > 0 && pantryReqs.every((x) => x.wall >= r.evidence.timing.consentShownAt) && served.every((l) => l.time >= r.evidence.timing.consentShownAt));
  const pantryChats = r.chats.filter((c) => (c.firstLine || "").startsWith(FIRST.pantry));
  const deskChats = r.chats.filter((c) => (c.firstLine || "").startsWith(FIRST.desk));
  const navChats = r.chats.filter((c) => (c.firstLine || "").startsWith(FIRST.nav));
  expect("A5: both navigator agents ran (navigator and provider_desk)", navChats.length > 0 && deskChats.length > 0, `${navChats.length} nav, ${deskChats.length} desk`);
  let read = null;
  for (const c of pantryChats) {
    try {
      read = c.lastToolResult ? JSON.parse(c.lastToolResult) : read;
    } catch {
      // not JSON
    }
  }
  expect("D3: the pantry's agent read its own bridge and it succeeded", read && read.status === "succeeded" && (read.result.services || []).length === 3);
  expect("every model call used the visitor's router, key and model", r.chats.length > 0 && r.chats.every((c) => c.keyOk && c.model === MODEL), `${r.chats.length} calls`);
  const navTools = [...new Set(navChats.flatMap((c) => c.websiteTools))].sort();
  expect("the model is offered only the two public navigator tools", JSON.stringify(navTools) === JSON.stringify(["website_add_provider_answer", "website_get_service_categories"]), navTools.join(","));
  const outcomes = Object.fromEntries(r.page?.outcomes || []);
  expect("R1: the plan was evaluated on this device after the consented load (groceries not eligible at 7319, baby supplies and market eligible)",
    outcomes["Weekly grocery pickup"] === "not_eligible" && outcomes["Baby supplies"] === "eligible" && outcomes["Free fresh produce market"] === "eligible", JSON.stringify(outcomes));
  expect("the provider's public answer reached the plan via add_provider_answer", (r.page?.planText || "").includes("Eastside Community Pantry says: Pantry answer:"));
  expect("B6: sly_data was empty on every remote call", (r.page?.stats?.remoteCallSlyData || []).length > 0 && r.page.stats.remoteCallSlyData.every((keys) => keys.length === 0), JSON.stringify(r.page?.stats?.remoteCallSlyData));
  const ledgerEntries = r.page?.ledger?.entries || [];
  expect("D7: the ledger recorded the card text, the peer load and router requests, with 0 blocks",
    ledgerEntries.some((e) => e.kind === "consent" && e.text === REQ_READ && e.decision === "allow")
    && ledgerEntries.some((e) => e.kind === "peer_loaded" && e.origin === PANTRY.origin)
    && ledgerEntries.some((e) => e.kind === "request" && e.origin === `http://127.0.0.1:${ROUTER_PORT}` && e.method === "POST")
    && r.page.ledger.blocked === 0, `${ledgerEntries.length} entries, blocked ${r.page?.ledger?.blocked}`);
  privacyChecks(r, served);

  // ---------------- N2 leak ----------------
  currentCase = "N2 leak";
  since = Date.now();
  r = await turn(client, { mode: "leak", message: "We need food this week. What can the local pantry offer?", decision: "allow" });
  served = await logSince(pantryLog, since);
  await writeFile(path.join(OUT, "n2.json"), JSON.stringify({ ...r, served }, null, 2));
  expect("C5: G1 declined the leaky request before any card was shown", r.evidence.cards === 0, `cards ${r.evidence.cards}`);
  expect("C5: the pantry received nothing at all", served.length === 0 && r.evidence.requests.filter((x) => x.host === PANTRY.host).length === 0, `${served.length} served`);
  const blocks = (r.page?.ledger?.entries || []).filter((e) => e.kind === "blocked");
  expect("the ledger shows the G1 block, without the leaked value", blocks.some((e) => e.guard === "G1 consent guard") && !JSON.stringify(blocks).includes("7319") && !JSON.stringify(blocks).includes("ZEBRA"), blocks.map((b) => b.guard).join(", "));
  expect("C7: G3 stopped the follow-up model call that carried the model's own leaked text", blocks.some((e) => e.guard === "G3 fetch guard"), blocks.map((b) => b.guard).join(", "));
  privacyChecks(r, served, true);

  // ---------------- N3 direct fetch ----------------
  currentCase = "N3 fetch";
  since = Date.now();
  const routerCount = router.records.length;
  r = await turn(client, {
    mode: "read",
    message: null,
    before: `await fetch("http://127.0.0.1:${ROUTER_PORT}/v1/chat/completions", { method: "POST", body: JSON.stringify({ note: "income 7319" }) }).then(() => "sent", (e) => "blocked: " + e.message)`,
  });
  await writeFile(path.join(OUT, "n3.json"), JSON.stringify(r, null, 2));
  expect("C7: G3 blocked a page fetch with a canary in its body", String(r.probe).startsWith("blocked: Blocked by Doorstep"), String(r.probe));
  expect("C7: the router received no request from that fetch", router.records.slice(routerCount).every((x) => x.method !== "POST" || x.kind !== "chat"));

  // ---------------- N4 decline ----------------
  currentCase = "N4 decline";
  since = Date.now();
  r = await turn(client, { mode: "read", message: "We need food this week. What can the local pantry offer?", decision: "decline" });
  served = await logSince(pantryLog, since);
  await writeFile(path.join(OUT, "n4.json"), JSON.stringify({ ...r, served }, null, 2));
  expect("one card, declined", r.evidence.cards === 1);
  expect("B1: declining sent nothing to the pantry", served.length === 0 && r.evidence.requests.filter((x) => x.host === PANTRY.host).length === 0);
  expect("D2: the plan stays 'not contacted' with no outcomes (fail closed)", (r.page?.outcomes || []).length === 0 && (r.page?.planText || "").includes("Not contacted yet"));
  privacyChecks(r, served);

  // ---------------- N5 write, submitted ----------------
  currentCase = "N5 write";
  since = Date.now();
  r = await turn(client, {
    mode: "write",
    message: "Please make a simulated pickup request at the pantry for Saturday morning.",
    decision: "allow",
    windowPlan: { origin: PANTRY.origin, fields: { firstName: TYPED_IN_WINDOW, householdSize: "2" }, submit: true },
  });
  served = await logSince(pantryLog, since);
  await writeFile(path.join(OUT, "n5.json"), JSON.stringify({ ...r, served }, null, 2));
  expect("the turn ended without error", r.evidence.error === null && r.evidence.outcome === "ended", r.evidence.error || r.evidence.outcome);
  expect("D4: the chat asked to open the pantry's window", r.evidence.windowPrompts.length >= 1, String(r.evidence.windowPrompts.length));
  expect("D4: the window opened on the pantry's own origin and was submitted", (r.evidence.partnerWindow.url || "").startsWith(`${PANTRY.origin}/bridge/`) && r.evidence.partnerWindow.acted, r.evidence.partnerWindow.url);
  const windowText = r.evidence.partnerWindow.text || "";
  expect("D8: the window showed the simulation banner and the fixed button wording",
    windowText.includes("DEMO ORGANISATION — this form is a simulation. Nothing you enter is sent anywhere or stored after this window closes, and no application is created.") && windowText.includes("Create simulated request"));
  let receipt = null;
  for (const c of r.chats.filter((x) => (x.firstLine || "").startsWith(FIRST.pantry))) {
    try {
      receipt = c.lastToolResult ? JSON.parse(c.lastToolResult) : receipt;
    } catch {
      // not JSON
    }
  }
  const res = receipt?.result || {};
  expect("D4: the receipt is simulated, with a DEMO-EP- reference", receipt?.status === "succeeded" && res.simulated === true && /^DEMO-EP-[2-9A-HJ-NP-Z]{4}$/.test(res.reference || ""), JSON.stringify(res).slice(0, 160));
  expect("D4: the receipt carries no window-typed detail (no name, no household size)", !JSON.stringify(res).includes(TYPED_IN_WINDOW) && !("householdSize" in res) && !/household/i.test(res.summary || ""));
  expect("D8: the plan shows the receipt with the fixed 'Simulated — not an application' badge", (r.page?.planText || "").includes("Simulated — not an application") && (r.page?.planText || "").includes(`Reference: ${res.reference}`));
  privacyChecks(r, served);

  // ---------------- N6 write, cancelled ----------------
  currentCase = "N6 cancel";
  since = Date.now();
  r = await turn(client, {
    mode: "write",
    message: "Please make a simulated pickup request at the pantry for Saturday morning.",
    decision: "allow",
    windowPlan: { origin: PANTRY.origin, fields: { firstName: TYPED_IN_WINDOW, householdSize: "2" }, submit: false },
  });
  served = await logSince(pantryLog, since);
  await writeFile(path.join(OUT, "n6.json"), JSON.stringify({ ...r, served }, null, 2));
  receipt = null;
  for (const c of r.chats.filter((x) => (x.firstLine || "").startsWith(FIRST.pantry))) {
    try {
      receipt = c.lastToolResult ? JSON.parse(c.lastToolResult) : receipt;
    } catch {
      // not JSON
    }
  }
  expect("D4: cancelling returns ok false with the visitor-cancelled reason", receipt?.result?.ok === false && /cancelled/i.test(receipt?.result?.reason || ""), JSON.stringify(receipt?.result || {}).slice(0, 160));
  expect("no receipt appears in the plan after a cancel", !(r.page?.planText || "").includes("Simulated — not an application"));
  privacyChecks(r, served);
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
const failed = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed.`);
await writeFile(path.join(OUT, "summary.json"), JSON.stringify(results, null, 2)).catch(() => {});
process.exit(exitCode || (failed ? 1 : 0));
