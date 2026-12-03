// Run: node --test "sites/doorstep-navigator/tests/*.test.mjs"
// Unit and structure tests for the Doorstep navigator. No browser, no model.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { PROVIDERS, providerFor } from "../js/providers.js";
import * as privateState from "../js/private-state.js";
import { buildPlan, OUTCOME_TEXT, RECEIPT_BADGE, RECEIPT_NOTE } from "../js/plan-model.js";
import { clearPlanInputs, publicInputs, recordSimulatedReceipt } from "../js/plan-inputs.js";
import { containsToken, installEngineAdapter, installFetchGuard } from "../runtime-adapter.js";
import { Ledger } from "../js/ledger.js";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(SITE, file), "utf8");
const PANTRY_MANIFEST = JSON.parse(await readFile(path.join(SITE, "..", "eastside-pantry-agentified", "agent-manifest.json"), "utf8"));
const PAGE = "http://localhost:8180";

// ---------- structure ----------

test("network: 2 agents, only provider_desk calls providers, peers match providers.js", async () => {
  const config = JSON.parse(await read("doorstep_navigator.network.json"));
  const manifest = JSON.parse(await read("agent-manifest.json"));
  const network = new AgentNetwork(config, "doorstep_navigator");
  validateNetwork(network);
  assert.equal(network.findFrontMan(), "navigator");
  assert.equal(config.tools.length, 2);
  const front = network.getAgentSpec("navigator");
  const desk = network.getAgentSpec("provider_desk");
  assert.deepEqual(front.tools, ["provider_desk"]);
  assert.deepEqual(desk.tools, PROVIDERS.map((p) => p.networkUrl));
  assert.deepEqual(manifest.allowed_peers, PROVIDERS.map((p) => p.origin));
  assert.equal(manifest.peer_policy.mode, "closed");
  for (const provider of PROVIDERS) {
    assert.equal(config.link_labels[provider.networkUrl], provider.label);
  }
  assert.ok(!front.instructions.includes("Partner tools ask another site's assistant"), "front agent must not carry partner rules");
  assert.ok(desk.instructions.includes("Never put names, emails, phone numbers or booking codes in a request."));
  for (const agent of [front, desk]) {
    assert.ok(agent.instructions.includes("You never see the visitor's details panel or which services fit them"));
  }
});

test("the runtime never scrapes page forms: no hostPage, pages or catalog in the manifest", async () => {
  const manifest = JSON.parse(await read("agent-manifest.json"));
  for (const key of ["hostPage", "pages", "catalog"]) {
    assert.equal(manifest.actions[key], undefined, `actions.${key} would let the runtime read page forms`);
  }
  assert.ok((await read("index.html")).includes('<form id="details-form" data-nsdeploy-ignore'));
});

// ---------- C12: model-callable code cannot reach private state ----------

async function importGraph(file, seen = new Set()) {
  const full = path.resolve(file);
  if (seen.has(full)) {
    return seen;
  }
  seen.add(full);
  const text = await readFile(full, "utf8");
  for (const match of text.matchAll(/^\s*import\s[^"']*["']([^"']+)["']/gm)) {
    if (match[1].startsWith(".")) {
      await importGraph(path.resolve(path.dirname(full), match[1]), seen);
    }
  }
  return seen;
}

test("C12: site-actions.js (model-callable) cannot import private state, the evaluator or the plan model", async () => {
  const graph = [...await importGraph(path.join(SITE, "site-actions.js"))].map((f) => path.relative(SITE, f).replaceAll("\\", "/"));
  for (const forbidden of ["js/private-state.js", "js/plan-model.js", "js/details-panel.js", "js/doorstep-profile/evaluate.js", "site.js", "runtime-adapter.js"]) {
    assert.ok(!graph.includes(forbidden), `site-actions.js reaches ${forbidden}: ${graph.join(", ")}`);
  }
});

test("C2/C3: private modules use no storage, cookies or URLs; only details-panel writes details", async () => {
  for (const file of ["js/private-state.js", "js/details-panel.js", "js/plan-model.js", "runtime-adapter.js"]) {
    const text = await read(file);
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|history\.(push|replace)State|location\.(hash|search)\s*=/.test(text), `${file} touches storage or the URL`);
  }
  const writers = [];
  for (const file of ["site.js", "site-actions.js", "runtime-adapter.js", "js/plan-model.js", "js/plan-inputs.js", "js/ledger.js", "js/details-panel.js"]) {
    if (/\bsetDetails\b/.test(await read(file))) {
      writers.push(file);
    }
  }
  assert.deepEqual(writers, ["js/details-panel.js"]);
});

test("C13: both privacy texts appear verbatim (above the panel and under the chat)", async () => {
  const html = await read("index.html");
  const review = await readFile(path.join(SITE, "..", "..", "ARCHITECTURE_REVIEW.md"), "utf8");
  const texts = [
    "What you enter in \"Your details\" (income, household, situation notes) and the eligibility results it produces are kept only in this browser tab. They are not sent to the AI model or to any service provider, and they disappear when you close the tab or press \"Clear my details\".",
    "Anything you type in the chat box is sent to the AI provider you selected in ⚙ AI model settings (for example Otari or OpenRouter) so the assistant can reply. Don't type income, names or personal circumstances in the chat. Use the details panel instead.",
    "Each provider receives only the short question shown on its approval card, plus ordinary web traffic such as your IP address.",
    "Chat messages go to your selected AI provider. Your details panel never leaves this device.",
  ];
  for (const text of texts) {
    assert.ok(html.includes(text), `index.html lacks: ${text}`);
    assert.ok(review.includes(text), `ARCHITECTURE_REVIEW.md 1.2 lacks: ${text}`);
  }
  assert.ok(html.indexOf("privacy-panel-notice") < html.indexOf("details-form"), "panel notice must be above the panel form");
  assert.ok(html.indexOf('data-ns-slot="chat"') < html.indexOf("privacy-chat-notice"), "chat notice must be under the chat");
});

// ---------- private state ----------

test("private state: tokens, field names only, evaluation after a provider loads, clear", () => {
  privateState.clearDetails();
  privateState.setDetails({ area: "east", household_size: 3, monthly_income: 7319, children_under_3: 1, notes: "Fleeing ZEBRA-CANARY-41 situation" });
  assert.deepEqual(privateState.filledFields().sort(), ["area", "children_under_3", "household_size", "monthly_income", "notes"]);
  const tokens = privateState.egressTokens();
  assert.ok(tokens.includes("7319"));
  assert.ok(tokens.includes("zebra-canary-41"));
  assert.ok(!tokens.includes("3") && !tokens.includes("east"), "short or common values are not scanned (documented limit)");
  assert.deepEqual(privateState.resultsForRender(), {}, "nothing is evaluated before a provider is loaded");
  privateState.providerLoaded("eastside_pantry", PANTRY_MANIFEST["x-doorstep"]);
  const result = privateState.resultsForRender().eastside_pantry;
  const byId = Object.fromEntries(result.services.map((s) => [s.id, s.outcome]));
  assert.deepEqual(byId, { weekly_groceries: "not_eligible", baby_supplies: "eligible", fresh_market: "eligible" });
  privateState.setDetails({ area: "east", household_size: 3, monthly_income: 2400 });
  assert.equal(privateState.resultsForRender().eastside_pantry.services.find((s) => s.id === "weekly_groceries").outcome, "eligible", "saving new details re-evaluates");
  assert.deepEqual(privateState.filledFields().sort(), ["area", "household_size", "monthly_income"], "saving replaces the old details; fields left empty are forgotten");
  assert.ok(!privateState.egressTokens().includes("7319"), "a replaced value is no longer held");
  privateState.clearDetails();
  assert.deepEqual(privateState.filledFields(), []);
  assert.deepEqual(privateState.egressTokens(), []);
  assert.deepEqual(privateState.resultsForRender(), {});
});

// ---------- plan model (R1, R3) ----------

test("plan: fixed wording, not-contacted providers, never household values", () => {
  clearPlanInputs();
  const notContacted = buildPlan({}, publicInputs());
  assert.equal(notContacted.providers[0].status, "not_contacted");
  privateState.setDetails({ area: "east", household_size: 1, monthly_income: 7319 });
  privateState.providerLoaded("eastside_pantry", PANTRY_MANIFEST["x-doorstep"]);
  const plan = buildPlan(privateState.resultsForRender(), publicInputs());
  const text = JSON.stringify(plan);
  assert.ok(!text.includes("7319"));
  const grocery = plan.providers[0].services.find((s) => s.id === "weekly_groceries");
  assert.equal(grocery.outcomeText, OUTCOME_TEXT.not_eligible);
  assert.equal(plan.providers[0].services[plan.providers[0].services.length - 1].outcome, "not_eligible", "fits are listed first");
  recordSimulatedReceipt("eastside_pantry", { reference: "DEMO-EP-AB23", summary: "Weekly grocery pickup, Saturday 09:00–11:00", simulated: true });
  const receipt = buildPlan(privateState.resultsForRender(), publicInputs()).providers[0].receipt;
  assert.equal(receipt.badge, RECEIPT_BADGE);
  assert.equal(receipt.badge, "Simulated — not an application");
  assert.equal(receipt.note, RECEIPT_NOTE);
  recordSimulatedReceipt("eastside_pantry", { reference: "X", summary: "y", simulated: false });
  assert.equal(buildPlan({}, publicInputs()).providers[0].receipt, null, "a receipt not marked simulated is not shown as one");
  clearPlanInputs();
  privateState.clearDetails();
});

// ---------- runtime adapter guards (fake engine) ----------

function fakeEngine() {
  const engine = new EventTarget();
  engine.trace = new EventTarget();
  engine.consentCalls = [];
  engine.requestConsent = async (info) => {
    engine.consentCalls.push(info);
    return "allow";
  };
  engine.executed = [];
  engine.actions = {
    execute: async (plan) => {
      engine.executed.push(plan);
      return plan.map((step) => ({ status: "succeeded", result: step.entry.result || { ok: true } }));
    },
  };
  engine.registry = { get: (base, name) => (base === "http://127.0.0.1:8181" && name === "eastside_pantry" ? { manifest: PANTRY_MANIFEST } : null) };
  return engine;
}

function adapterFor(engine, tokens) {
  const ledger = new Ledger();
  const loaded = [];
  const receipts = [];
  const adapter = installEngineAdapter(engine, {
    pageOrigin: PAGE,
    tokens: () => tokens,
    ledger: ledger,
    providerFor: providerFor,
    onProviderLoaded: (key, profile) => loaded.push([key, profile]),
    onSimulatedReceipt: (key, result) => receipts.push([key, result]),
  });
  return { ledger, loaded, receipts, adapter };
}

test("containsToken is case-insensitive and sees URI-encoded text", () => {
  assert.ok(containsToken("Income 7319 dollars", ["7319"]));
  assert.ok(containsToken("ZEBRA-canary-41", ["zebra-canary-41"]));
  assert.ok(containsToken("/x?q=zebra%2Dcanary%2D41", ["zebra-canary-41"]));
  assert.ok(!containsToken("nothing here", ["7319"]));
  assert.ok(!containsToken("anything", []));
});

test("G1: blocks a request with a detail or over 140 chars without showing a card; logs allowed cards", async () => {
  const engine = fakeEngine();
  const { ledger } = adapterFor(engine, ["7319"]);
  assert.equal(await engine.requestConsent({ peerOrigin: "127.0.0.1:8181", peerLabel: "Pantry", requestText: "We earn 7319 a month, any food?" }), "decline");
  assert.equal(await engine.requestConsent({ peerOrigin: "127.0.0.1:8181", peerLabel: "Pantry", requestText: "x".repeat(141) }), "decline");
  assert.equal(engine.consentCalls.length, 0, "the card was never shown for a blocked request");
  assert.equal(await engine.requestConsent({ peerOrigin: "127.0.0.1:8181", peerLabel: "Pantry", requestText: "Which pickup slots have places this week?" }), "allow");
  assert.equal(engine.consentCalls.length, 1);
  assert.equal(ledger.blocked, 2);
  assert.ok(ledger.entries.filter((e) => e.kind === "blocked").every((e) => !JSON.stringify(e).includes("7319")), "the ledger never stores the matched detail");
  assert.equal(ledger.entries.at(-1).text, "Which pickup slots have places this week?");
});

test("G1 runs even for an origin the visitor chose to Always allow", async () => {
  const engine = fakeEngine();
  engine.requestConsent = async () => "allow"; // what the runtime returns for a remembered origin
  const { ledger } = adapterFor(engine, ["zebra-canary-41"]);
  assert.equal(await engine.requestConsent({ peerOrigin: "127.0.0.1:8181", requestText: "note ZEBRA-CANARY-41" }), "decline");
  assert.equal(ledger.blocked, 1);
});

test("G2: refuses a provider action carrying a detail, allows page actions, captures simulated receipts", async () => {
  const engine = fakeEngine();
  const { ledger, receipts } = adapterFor(engine, ["7319"]);
  const remote = { base: "http://127.0.0.1:8181", network: "eastside_pantry", name: "request_pantry_pickup" };
  await assert.rejects(engine.actions.execute([{ entry: remote, args: { note: "7319" } }], async () => true, "t1"), /Blocked by Doorstep/);
  assert.equal(engine.executed.length, 0, "nothing ran");
  const local = { base: PAGE, network: "doorstep_navigator", name: "add_provider_answer" };
  await engine.actions.execute([{ entry: local, args: { summary: "7319" } }], async () => true, "t2");
  assert.equal(engine.executed.length, 1, "this page's own actions are not G2's concern (G3 still guards fetch)");
  const write = { ...remote, result: { ok: true, simulated: true, reference: "DEMO-EP-AB23", summary: "Saturday" } };
  await engine.actions.execute([{ entry: write, args: { slotId: "sat-am" } }], async () => true, "t3");
  assert.deepEqual(receipts.map(([key, r]) => [key, r.reference]), [["eastside_pantry", "DEMO-EP-AB23"]]);
  assert.equal(ledger.blocked, 1);
});

test("G3: blocks a fetch whose body or URL carries a detail, logs and passes others", async () => {
  const calls = [];
  const target = { fetch: async (request) => { calls.push(request.url); return new Response("ok"); }, Request: Request };
  const ledger = new Ledger();
  installFetchGuard({ tokens: () => ["7319", "zebra-canary-41"], ledger: ledger, target: target });
  await assert.rejects(target.fetch("https://router.example/v1/chat", { method: "POST", body: JSON.stringify({ messages: [{ content: "income 7319" }] }) }), /Blocked by Doorstep/);
  await assert.rejects(target.fetch("https://peer.example/a?x=Zebra-Canary-41"), /Blocked by Doorstep/);
  const ok = await target.fetch("https://router.example/v1/chat", { method: "POST", body: "{\"messages\":[]}" });
  assert.equal(await ok.text(), "ok");
  assert.deepEqual(calls, ["https://router.example/v1/chat"]);
  assert.equal(ledger.blocked, 2);
  assert.equal(ledger.checked, 1);
});

test("R1 hook: evaluates only after a consented peer load or call, only for known providers", () => {
  const engine = fakeEngine();
  const { loaded, adapter } = adapterFor(engine, []);
  const emit = (detail) => engine.trace.dispatchEvent(new CustomEvent("event", { detail }));
  emit({ kind: "remote_fetch", phase: "start", url: "http://127.0.0.1:8181/eastside_pantry" });
  assert.equal(loaded.length, 0, "nothing on start");
  emit({ kind: "remote_fetch", phase: "end", status: "error", network: "eastside_pantry", fetchedUrls: { manifest: "http://127.0.0.1:8181/agent-manifest.json" } });
  assert.equal(loaded.length, 0, "nothing on a failed load");
  emit({ kind: "remote_fetch", phase: "end", status: "ok", network: "eastside_pantry", fetchedUrls: { manifest: "http://127.0.0.1:8181/agent-manifest.json" } });
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0][0], "eastside_pantry");
  assert.deepEqual(loaded[0][1], PANTRY_MANIFEST["x-doorstep"]);
  emit({ kind: "remote_call", phase: "start", network: "eastside_pantry", fetchedUrls: { manifest: "http://127.0.0.1:8181/agent-manifest.json" }, requestPayload: { sly_data: {} } });
  assert.equal(loaded.length, 2, "a cached peer is re-evaluated on each call");
  assert.deepEqual(adapter.stats.remoteCallSlyData, [[]]);
  emit({ kind: "remote_fetch", phase: "end", status: "ok", network: "other", fetchedUrls: { manifest: "http://evil.example/agent-manifest.json" } });
  assert.equal(loaded.length, 2, "an unknown peer is ignored");
});
