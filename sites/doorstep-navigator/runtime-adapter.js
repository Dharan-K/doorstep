// runtime-adapter.js — the ONLY file that touches runtime internals (vendor pin f8a4713).
// ARCHITECTURE_REVIEW.md 1.4 and 4 (F8, F9, F13, F14, F15). The runtime itself is not edited.
//
//   G1  wraps engine.requestConsent: runs before EVERY third-party contact, including
//       "Always allow" origins and peer-of-peer hops (engine.js: ctx.requestConsent calls
//       self.requestConsent dynamically). Declines requests over 140 characters or
//       containing a value from Your details.
//   G2  wraps engine.actions.execute: refuses a provider bridge action whose arguments
//       contain a value from Your details (bridge arguments travel by postMessage, which
//       G3 cannot see). Also records simulated receipts for the deterministic plan (R3).
//   G3  wraps window.fetch: blocks any request whose URL or body contains a value from
//       Your details, the LLM router included. Installed before the runtime boots.
//   R1  listens to the runtime trace: after a consented peer load (remote_fetch end, or
//       remote_call start for a cached peer) it reads that provider's x-doorstep from the
//       runtime's peer cache (engine.registry) and hands it to private-state for evaluation.
//       No model step is involved.
//
// Phase 3A / 3A.1 (MVP §3.1, §5, §6):
//   ANSWERS   provider answers reach the plan from the runtime's own "agent_result" trace
//             events (only the provider's front agent, named in its cached manifest), so
//             the model needs no write tool on this page.
//   PROBLEMS  calls that did not complete are taken from runtime METADATA only (B5):
//               - a "tool" span that ended with status "error" (the runtime caught a throw);
//               - a "remote network" or "linked network" tool span whose result is not the
//                 JSON object every partner answer is: declines, budget skips and
//                 unresolved links are plain strings written by the runtime itself;
//               - the runtime's "composition_skip" note (a peer already in the call chain
//                 was not offered: a cycle) and its "composition_limit" note for an agent
//                 budget (a partner-call budget skip is already a plain-string result).
//             A provider cannot fake one by starting its answer with "Skipped" or "Error".
//   MESSAGE   a new top-level "run" span starts a new visitor message: the previous
//             message's problems are cleared (B3).
//   REDIRECT  page requests to another origin are made with redirect: "manual" and a
//             redirect answer is refused, never followed (§5: a redirect to another origin
//             is a new destination; the browser hides where it leads, so it cannot be
//             approved). Requests to the visitor's configured AI provider are classified
//             separately (B4): they are refused the same way, because following would send
//             the visitor's key to an address they did not choose, but the message tells
//             them what to fix. There is no redirect exemption.
//
// This module never receives the details themselves: it gets a tokens() callback and
// reports blocks to the ledger with a reason only, never the matched text.

/** Tool kinds whose successful result is always a partner answer object (runtime/runner.js toolKind). */
const NETWORK_KINDS = new Set(["remote network", "linked network"]);

/**
 * Is a tool span's end a call that did not complete, judged from runtime metadata only?
 *
 * :param ev: A trace "tool" span end event.
 * :return: True for an error, a decline, a skip or an unresolved link.
 */
export function isRuntimeProblem(ev) {
  if (ev.status === "error") {
    return true;
  }
  if (!NETWORK_KINDS.has(ev.toolKind)) {
    return false;
  }
  // A partner's answer is the runtime's result object, serialised as JSON. Anything else
  // for a network tool is a runtime-written string: a decline, a skip or a missing link.
  return !String(ev.resultPreview || "").trimStart().startsWith("{");
}

/**
 * :param text: Text to scan.
 * :param tokens: Lower-cased tokens.
 * :return: True when any token occurs in the text (case-insensitive).
 */
export function containsToken(text, tokens) {
  if (!tokens || !tokens.length) {
    return false;
  }
  let haystack = String(text).toLowerCase();
  try {
    haystack += `\n${decodeURIComponent(haystack)}`;
  } catch {
    // not URI-encoded
  }
  return tokens.some((token) => token && haystack.includes(token));
}

/**
 * G3 and the redirect guard: wrap fetch. Call before the runtime is imported.
 *
 * :param options: {tokens: () => string[], ledger, target?: globalThis, pageOrigin?,
 *   aiProviderOrigin?: () => string|null (late-bound: the engine exists only after boot)}.
 * :return: A function that restores the original fetch (for tests).
 */
export function installFetchGuard({ tokens, ledger, target = globalThis, pageOrigin = target.location?.origin, aiProviderOrigin = () => null }) {
  const original = target.fetch.bind(target);
  target.fetch = async function doorstepGuardedFetch(input, init = undefined) {
    let request = new target.Request(input, init);
    const method = request.method.toUpperCase();
    const body = method === "GET" || method === "HEAD" ? "" : await request.clone().text();
    const origin = new URL(request.url).origin;
    if (containsToken(`${request.url}\n${body}`, tokens())) {
      ledger.block({ guard: "G3 fetch guard", origin: origin, reason: `a ${method} request contained a value from Your details`, category: "privacy" });
      throw new TypeError("Blocked by Doorstep: the request contained a value from Your details panel. Nothing was sent.");
    }
    const crossOrigin = Boolean(pageOrigin) && origin !== pageOrigin;
    if (crossOrigin) {
      // Never follow a redirect to wherever another site points: see REDIRECT above.
      request = new target.Request(request, { redirect: "manual" });
    }
    ledger.request({ url: request.url, method: method, bytes: new TextEncoder().encode(body).length });
    const response = await original(request);
    if (crossOrigin && (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400))) {
      if (origin === aiProviderOrigin()) {
        ledger.block({ guard: "Redirect guard", origin: origin, category: "safety", reason: `your AI provider address ${origin} answered with a redirect. Doorstep does not follow it, because your key would go to an address you did not choose. Enter the provider's exact address (usually https://…) in AI model settings` });
        throw new TypeError(`Blocked by Doorstep: your AI provider address ${origin} redirected the request. Your key was not sent anywhere else. Enter the provider's exact address (usually starting with https://) in AI model settings.`);
      }
      ledger.block({ guard: "Redirect guard", origin: origin, category: "safety", reason: `${origin} answered with a redirect. Doorstep does not follow it, because the browser hides the new destination, so it could not be approved` });
      throw new TypeError(`Blocked by Doorstep: ${origin} redirected this request to another address. Redirects to sites you have not approved are not followed. Nothing was sent there.`);
    }
    return response;
  };
  return () => {
    target.fetch = original;
  };
}

/**
 * G1, G2 and the trace hooks.
 *
 * :param engine: The booted runtime engine.
 * :param options: {pageOrigin, tokens, ledger, providerFor, providerByUrl, providerKeys,
 *   onProviderLoaded, onSimulatedReceipt, onProviderAnswer, onProviderProblem,
 *   onGeneralProblem, onMessageStart}.
 * :return: {stats} for tests: sly_data keys on remote calls, evaluations, answers, problems.
 */
export function installEngineAdapter(engine, {
  pageOrigin, tokens, ledger, providerFor, providerByUrl = () => undefined, providerKeys = [],
  onProviderLoaded, onSimulatedReceipt,
  onProviderAnswer = () => {}, onProviderProblem = () => {}, onGeneralProblem = () => {}, onMessageStart = () => {},
}) {
  const stats = { remoteCallSlyData: [], evaluatedProviders: [], providerAnswers: [], problems: [], messages: 0 };

  // ---- G1 ---------------------------------------------------------------------
  const requestConsent = engine.requestConsent.bind(engine);
  engine.requestConsent = async (info) => {
    const text = String(info?.requestText ?? "");
    const origin = info?.peerOrigin || "unknown";
    if (text.length > 140) {
      ledger.block({ guard: "G1 consent guard", origin: origin, category: "privacy", reason: `the request was ${text.length} characters; the limit is 140, the length the approval card shows` });
      return "decline";
    }
    if (containsToken(text, tokens())) {
      ledger.block({ guard: "G1 consent guard", origin: origin, category: "privacy", reason: "the request contained a value from Your details" });
      return "decline";
    }
    const decision = await requestConsent(info);
    ledger.consent({ origin: origin, label: info?.peerLabel || origin, requestText: text, decision: decision || "allow" });
    return decision;
  };

  // ---- G2 ---------------------------------------------------------------------
  const execute = engine.actions.execute.bind(engine.actions);
  engine.actions.execute = async (plan, confirm, invocationId) => {
    for (const { entry, args } of plan) {
      const origin = new URL(entry.base).origin;
      if (origin !== pageOrigin && containsToken(JSON.stringify(args), tokens())) {
        ledger.block({ guard: "G2 remote-action guard", origin: origin, category: "privacy", reason: `the arguments for ${entry.name} contained a value from Your details` });
        throw new Error("Blocked by Doorstep: the arguments contained a value from Your details panel. Nothing was sent.");
      }
    }
    const receipts = await execute(plan, confirm, invocationId);
    (receipts || []).forEach((receipt, index) => {
      const entry = plan[index]?.entry;
      if (!entry) {
        return;
      }
      const origin = new URL(entry.base).origin;
      if (origin === pageOrigin) {
        return;
      }
      ledger.remoteAction({ origin: origin, action: entry.name });
      const provider = providerFor(origin, entry.network);
      if (provider && receipt.status === "succeeded" && receipt.result && receipt.result.simulated === true) {
        onSimulatedReceipt(provider.key, receipt.result);
      }
    });
    return receipts;
  };

  // ---- R1 trace hook ------------------------------------------------------------
  const seen = new Set();
  engine.trace.addEventListener("event", (event) => {
    const ev = event.detail || {};
    const loaded = ev.kind === "remote_fetch" && ev.phase === "end" && ev.status === "ok";
    const called = ev.kind === "remote_call" && ev.phase === "start";
    if (!(loaded || called) || !ev.fetchedUrls?.manifest || !ev.network) {
      return;
    }
    if (called) {
      stats.remoteCallSlyData.push(Object.keys(ev.requestPayload?.sly_data || {}));
    }
    const base = ev.fetchedUrls.manifest.replace(/\/agent-manifest\.json$/, "");
    const provider = providerFor(base, ev.network);
    if (!provider) {
      return;
    }
    const session = engine.registry.get(base, ev.network);
    if (!session) {
      return;
    }
    if (!seen.has(provider.key)) {
      seen.add(provider.key);
      ledger.peerLoaded({ origin: base, network: ev.network });
    }
    stats.evaluatedProviders.push(provider.key);
    onProviderLoaded(provider.key, session.manifest ? session.manifest["x-doorstep"] : undefined);
  });

  // ---- MESSAGE, ANSWERS and PROBLEMS trace hooks ----------------------------------------
  // The runtime's trace gives an agent's host ("127.0.0.1:8181"), not its scheme.
  const providerAt = (host, network) => providerFor(`https://${host}`, network) || providerFor(`http://${host}`, network);
  // A provider's partner tool is named after its network (runtime/runner.js buildToolTable),
  // and providers.js uses that name as the provider key.
  const providerForTool = (tool) => providerKeys.find((key) => key === tool);
  const report = (problem, providerKey) => {
    stats.problems.push({ ...problem, provider: providerKey || null });
    ledger.problem({ origin: problem.origin || "unknown", tool: problem.tool || "unknown tool", text: problem.text });
    if (providerKey) {
      onProviderProblem(providerKey, problem.text);
    } else {
      onGeneralProblem(`${problem.tool}: ${problem.text}`);
    }
  };
  engine.trace.addEventListener("event", (event) => {
    const ev = event.detail || {};
    if (ev.kind === "run" && ev.phase === "start") {
      stats.messages += 1;
      onMessageStart();
      return;
    }
    if (ev.kind === "agent_result" && ev.phase === "note" && ev.network && ev.origin) {
      const provider = providerAt(ev.origin, ev.network);
      if (!provider) {
        return;
      }
      const session = engine.registry.get(provider.origin, ev.network);
      const front = session?.manifest?.networks?.find((n) => n.name === ev.network)?.front_man;
      if (front && ev.agent === front) {
        stats.providerAnswers.push(provider.key);
        onProviderAnswer(provider.key, ev.text);
      }
      return;
    }
    if (ev.kind === "composition_skip" && ev.phase === "note") {
      // The runtime did not offer a peer that is already in the call chain: a cycle.
      const target = String(ev.target || "a network");
      report({ origin: ev.origin, tool: target, text: `Stopped a loop: ${target} was already visited in this request (${ev.reason || "cycle"}).`, kind: ev.kind }, providerByUrl(target)?.key);
      return;
    }
    if (ev.kind === "composition_limit" && ev.phase === "note" && ev.agent) {
      // An agent budget was reached. (A partner-call budget skip also ends a "remote network"
      // tool span with a runtime-written string, which the tool rule below reports.)
      report({ origin: ev.origin, tool: String(ev.agent), text: `Over budget: ${ev.reason || "limit reached"}.`, kind: ev.kind });
      return;
    }
    if (ev.kind === "tool" && ev.phase === "end" && isRuntimeProblem(ev)) {
      const text = String(ev.resultPreview || ev.error || "unknown error");
      report({ origin: ev.origin, tool: ev.tool, text: text, kind: "tool", toolKind: ev.toolKind }, providerForTool(ev.tool));
    }
  });

  return { stats };
}
