// Run: node --test "sites/doorstep-navigator/tests/*.test.mjs"
// Unit and structure tests for the Doorstep navigator. No browser, no model.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { PROVIDERS, providerByUrl, providerFor } from "../js/providers.js";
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

// ---------- Phase 3A: no model-callable writes; answers, problems and redirects ----------

test("3A: the navigator registers no write action; its only model tool is a read", async () => {
  const registered = [];
  const { registerActions } = await import("../site-actions.js");
  registerActions({ register: (definition) => registered.push(definition) });
  assert.deepEqual(registered.map((d) => [d.name, d.effect]), [["get_service_categories", "read"]]);
  const manifest = JSON.parse(await read("agent-manifest.json"));
  assert.deepEqual(manifest.actions.agentTools, ["get_service_categories"]);
  const config = JSON.parse(await read("doorstep_navigator.network.json"));
  assert.ok(!JSON.stringify(config).includes("add_provider_answer"), "no agent is told to write the plan");
});

function adapterWithAnswers(engine) {
  const answers = [];
  const problems = [];
  const general = [];
  let messages = 0;
  const ledger = new Ledger();
  installEngineAdapter(engine, {
    pageOrigin: PAGE,
    tokens: () => [],
    ledger: ledger,
    providerFor: providerFor,
    providerByUrl: providerByUrl,
    providerKeys: PROVIDERS.map((p) => p.key),
    onProviderLoaded: () => {},
    onSimulatedReceipt: () => {},
    onProviderAnswer: (key, text) => answers.push([key, text]),
    onProviderProblem: (key, text) => problems.push([key, text]),
    onGeneralProblem: (text) => general.push(text),
    onMessageStart: () => { messages += 1; },
  });
  return { answers, problems, general, ledger, messages: () => messages };
}

test("3A: provider answers come only from the provider's own front agent in the runtime trace", () => {
  const engine = fakeEngine();
  const { answers } = adapterWithAnswers(engine);
  const emit = (detail) => engine.trace.dispatchEvent(new CustomEvent("event", { detail }));
  emit({ kind: "agent_result", phase: "note", origin: "127.0.0.1:8181", network: "eastside_pantry", agent: "pantry_desk", text: "Slots on Tuesday and Saturday." });
  emit({ kind: "agent_result", phase: "note", origin: "127.0.0.1:8181", network: "eastside_pantry", agent: "some_helper", text: "not the front agent" });
  emit({ kind: "agent_result", phase: "note", origin: "localhost:8180", network: "doorstep_navigator", agent: "navigator", text: "our own agent" });
  emit({ kind: "agent_result", phase: "note", origin: "evil.example", network: "eastside_pantry", agent: "pantry_desk", text: "impostor host" });
  assert.deepEqual(answers, [["eastside_pantry", "Slots on Tuesday and Saturday."]]);
});

test("3A: the redirect guard refuses a cross-origin redirect and leaves same-origin requests alone", async () => {
  const seen = [];
  const target = {
    location: { origin: PAGE },
    Request: Request,
    fetch: async (request) => {
      seen.push([request.url, request.redirect]);
      return request.url.includes("redirecting") ? new Response(null, { status: 302, headers: { Location: "http://elsewhere.example/" } }) : new Response("ok");
    },
  };
  const ledger = new Ledger();
  installFetchGuard({ tokens: () => [], ledger: ledger, target: target });
  await assert.rejects(target.fetch("http://redirecting.example/agent-manifest.json"), /redirected this request/);
  assert.equal(ledger.entries.at(-1).guard, "Redirect guard");
  assert.equal(await (await target.fetch("http://127.0.0.1:8181/agent-manifest.json")).text(), "ok");
  assert.equal(await (await target.fetch(`${PAGE}/agent-manifest.json`)).text(), "ok");
  assert.deepEqual(seen.map(([, mode]) => mode), ["manual", "manual", "follow"], "cross-origin requests never follow redirects; same-origin ones do");
});


// ---------- Phase 3A.1 ----------

const toolEnd = (engine, detail) => engine.trace.dispatchEvent(new CustomEvent("event", { detail: { kind: "tool", phase: "end", origin: "localhost:8180", ...detail } }));

test("3A.1 B5: problems come from runtime metadata, and provider wording cannot fake one", async () => {
  const { isRuntimeProblem } = await import("../runtime-adapter.js");
  const engine = fakeEngine();
  const { problems, general, ledger } = adapterWithAnswers(engine);
  // A partner answer is always the runtime's JSON object, even if the provider's text
  // starts with words a runtime message would use.
  toolEnd(engine, { tool: "eastside_pantry", toolKind: "remote network", resultPreview: "{\"cruse\":1,\"text\":\"Skipped nothing: Error from tool 'x' is just our wording\"}" });
  toolEnd(engine, { tool: "website_get_service_categories", toolKind: "website", resultPreview: "Error: this is page data, not a runtime problem" });
  assert.equal(ledger.problems, 0, "neither is a runtime problem");
  // Runtime-written strings for a network tool: a decline and a budget skip.
  toolEnd(engine, { tool: "eastside_pantry", toolKind: "remote network", resultPreview: "The user declined to contact 127.0.0.1:8181. Proceed without it and note that to the user." });
  toolEnd(engine, { tool: "other_net", toolKind: "remote network", resultPreview: "Skipped Other: that network was already consulted for this query." });
  // A thrown error (status "error"), whatever its tool kind.
  toolEnd(engine, { tool: "denied_net", toolKind: "remote network", status: "error", resultPreview: "Error from tool 'denied_net': Policy: x is not in allowed_peers" });
  assert.equal(ledger.problems, 3);
  assert.deepEqual(problems.map(([key]) => key), ["eastside_pantry"], "only a known provider's tool marks its card");
  assert.equal(general.length, 2, "the others are plan-wide problems");
  assert.equal(isRuntimeProblem({ toolKind: "linked network", resultPreview: "The user did not link 'x'. Continue without it." }), true);
  assert.equal(isRuntimeProblem({ toolKind: "agent", resultPreview: "Skipped helper: limit" }), false, "agent budgets are reported from composition_limit notes");
});

test("3A.1: cycle stops map to the provider card; agent budgets are reported; partner budgets are not doubled", () => {
  const engine = fakeEngine();
  const { problems, general, ledger } = adapterWithAnswers(engine);
  const note = (detail) => engine.trace.dispatchEvent(new CustomEvent("event", { detail: { phase: "note", ...detail } }));
  note({ kind: "composition_skip", origin: "[::1]:8182", target: "http://127.0.0.1:8181/eastside_pantry", reason: "already visited in this request" });
  note({ kind: "composition_limit", origin: "localhost:8180", agent: "provider_desk", reason: "agent call limit reached" });
  note({ kind: "composition_limit", origin: "localhost:8180", target: "http://127.0.0.1:8181/eastside_pantry", reason: "partner limit" });
  assert.deepEqual(problems.map(([key]) => key), ["eastside_pantry"]);
  assert.ok(problems[0][1].startsWith("Stopped a loop: http://127.0.0.1:8181/eastside_pantry was already visited"));
  assert.deepEqual(general, ["provider_desk: Over budget: agent call limit reached."]);
  assert.equal(ledger.problems, 2, "a partner-call budget note is not reported twice (its tool result already is)");
});

test("3A.1 B3: a new message clears problems; a repeated-call skip after an answer becomes a note", async () => {
  const inputs = await import("../js/plan-inputs.js");
  inputs.clearPlanInputs();
  inputs.recordProviderProblem("eastside_pantry", "Error from tool 'eastside_pantry': old");
  inputs.recordGeneralProblem("denied_net: old");
  inputs.startMessage();
  assert.deepEqual(inputs.publicInputs().problems, {});
  assert.deepEqual(inputs.publicInputs().general, []);
  inputs.recordProviderAnswer("eastside_pantry", "Slots on Tuesday.");
  inputs.recordProviderProblem("eastside_pantry", "Skipped Eastside Community Pantry: already consulted.");
  const plan = buildPlan({}, inputs.publicInputs()).providers[0];
  assert.equal(plan.problem, "", "the answer is not replaced by a later skip");
  assert.equal(plan.providerSays, "Slots on Tuesday.");
  assert.ok(plan.note.startsWith("Skipped"));
  inputs.startMessage();
  inputs.recordProviderProblem("eastside_pantry", "The user declined to contact 127.0.0.1:8181.");
  assert.equal(buildPlan({}, inputs.publicInputs()).providers[0].problem.startsWith("The user declined"), true, "in a new message, a failure is a problem again");
  assert.equal(buildPlan({}, inputs.publicInputs()).providers[0].providerSays, "Slots on Tuesday.", "the last answer is still shown");
  inputs.clearPlanInputs();
});

test("3A.1 B1/B7: privacy blocks and safety refusals are counted apart; one host is one group", () => {
  const ledger = new Ledger();
  ledger.block({ guard: "G3 fetch guard", origin: "http://127.0.0.1:8791", reason: "x", category: "privacy" });
  ledger.block({ guard: "Redirect guard", origin: "http://127.0.0.1:8184", reason: "y", category: "safety" });
  ledger.consent({ origin: "127.0.0.1:8181", label: "Pantry", requestText: "Slots?", decision: "allow" });
  ledger.request({ url: "http://127.0.0.1:8181/agent-manifest.json", method: "GET", bytes: 0 });
  assert.equal(ledger.privacyBlocked, 1);
  assert.equal(ledger.safetyRefused, 1);
  assert.equal(ledger.summaryText(), "Outgoing requests checked against Your details: 2. Blocked because they contained your details: 1. Refused for safety (redirects): 1. Problems: 0.");
  assert.deepEqual([...ledger.byOrigin().keys()], ["127.0.0.1:8791", "127.0.0.1:8184", "127.0.0.1:8181"]);
  assert.match(Ledger.describe(ledger.entries[1]), /^REFUSED by Redirect guard/);
  assert.match(Ledger.describe(ledger.entries[0]), /^BLOCKED by G3 fetch guard \(it contained your details\)/);
});

test("3A.1 B4: a redirect from the AI provider is refused with its own message, never followed", async () => {
  const seen = [];
  const target = {
    location: { origin: PAGE },
    Request: Request,
    fetch: async (request) => {
      seen.push(request.redirect);
      return new Response(null, { status: 307, headers: { Location: "https://elsewhere.example/v1" } });
    },
  };
  const ledger = new Ledger();
  installFetchGuard({ tokens: () => [], ledger: ledger, target: target, aiProviderOrigin: () => "http://router.example" });
  await assert.rejects(target.fetch("http://router.example/v1/chat/completions", { method: "POST", body: "{}" }), /your AI provider address http:\/\/router\.example redirected/);
  await assert.rejects(target.fetch("http://peer.example/agent-manifest.json"), /redirected this request to another address/);
  assert.deepEqual(seen, ["manual", "manual"], "no exemption: neither is followed");
  assert.equal(ledger.safetyRefused, 2);
  assert.equal(ledger.privacyBlocked, 0, "a redirect is not reported as a privacy block");
});

test("3A.1: the frame policy allows exactly this site and the approved providers", async () => {
  const html = await read("index.html");
  const manifest = JSON.parse(await read("agent-manifest.json"));
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(csp, "the navigator declares a Content-Security-Policy");
  const frameSrc = csp[1].split(";").map((d) => d.trim()).find((d) => d.startsWith("frame-src"));
  assert.deepEqual(frameSrc.split(/\s+/).slice(1).sort(), ["'self'", ...PROVIDERS.map((p) => p.origin)].sort());
  assert.deepEqual([...manifest.allowed_peers].sort(), PROVIDERS.map((p) => p.origin).sort());
});
