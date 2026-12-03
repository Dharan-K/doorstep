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
// This module never receives the details themselves: it gets a tokens() callback and
// reports blocks to the ledger with a reason only, never the matched text.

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
 * G3: wrap fetch. Call before the runtime is imported.
 *
 * :param options: {tokens: () => string[], ledger, target?: globalThis}.
 * :return: A function that restores the original fetch (for tests).
 */
export function installFetchGuard({ tokens, ledger, target = globalThis }) {
  const original = target.fetch.bind(target);
  target.fetch = async function doorstepGuardedFetch(input, init = undefined) {
    const request = new target.Request(input, init);
    const method = request.method.toUpperCase();
    const body = method === "GET" || method === "HEAD" ? "" : await request.clone().text();
    if (containsToken(`${request.url}\n${body}`, tokens())) {
      ledger.block({ guard: "G3 fetch guard", origin: new URL(request.url).origin, reason: `a ${method} request contained a value from Your details` });
      throw new TypeError("Blocked by Doorstep: the request contained a value from Your details panel. Nothing was sent.");
    }
    ledger.request({ url: request.url, method: method, bytes: new TextEncoder().encode(body).length });
    return original(request);
  };
  return () => {
    target.fetch = original;
  };
}

/**
 * G1, G2 and the R1 trace hook.
 *
 * :param engine: The booted runtime engine.
 * :param options: {pageOrigin, tokens, ledger, providerFor, onProviderLoaded, onSimulatedReceipt}.
 * :return: {stats} for tests: the sly_data keys seen on remote calls.
 */
export function installEngineAdapter(engine, { pageOrigin, tokens, ledger, providerFor, onProviderLoaded, onSimulatedReceipt }) {
  const stats = { remoteCallSlyData: [], evaluatedProviders: [] };

  // ---- G1 ---------------------------------------------------------------------
  const requestConsent = engine.requestConsent.bind(engine);
  engine.requestConsent = async (info) => {
    const text = String(info?.requestText ?? "");
    const origin = info?.peerOrigin || "unknown";
    if (text.length > 140) {
      ledger.block({ guard: "G1 consent guard", origin: origin, reason: `the request was ${text.length} characters; the limit is 140, the length the approval card shows` });
      return "decline";
    }
    if (containsToken(text, tokens())) {
      ledger.block({ guard: "G1 consent guard", origin: origin, reason: "the request contained a value from Your details" });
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
        ledger.block({ guard: "G2 remote-action guard", origin: origin, reason: `the arguments for ${entry.name} contained a value from Your details` });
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

  return { stats };
}
