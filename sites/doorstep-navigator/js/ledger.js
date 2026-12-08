// The disclosure ledger: what left this browser tab, to which site, and what the guards
// stopped. Fed by runtime-adapter.js. It never stores the visitor's details: a blocked
// request is recorded with the guard's reason only, never with the matched text.
//
// Phase 3A.1:
//   B1  two separate counters: "privacy" blocks (a request carried a value from Your
//       details: G1, G2, G3) and "safety" refusals (redirects). Only privacy blocks are
//       reported as "contained your details".
//   B2  problems and refusals are listed in an always-open list at the top, so the visitor
//       sees them without expanding anything.
//   B7  entries are grouped by host ("127.0.0.1:8181"), whether the runtime reported an
//       origin or a bare host, so one site is never listed twice.

/** Guards whose blocks mean "this request carried a value from Your details". */
const PRIVACY = "privacy";
/** Guards that refuse a request for another safety reason, such as a redirect. */
const SAFETY = "safety";

/**
 * :param value: An origin ("http://h:1"), a host ("h:1") or empty.
 * :return: The host, used as the group key.
 */
export function hostKey(value) {
  const text = String(value || "");
  if (!text) {
    return "(this page)";
  }
  try {
    return new URL(text).host || text;
  } catch {
    return text;
  }
}

export class Ledger {
  constructor() {
    this.entries = [];
    this.checked = 0;
    this.privacyBlocked = 0;
    this.safetyRefused = 0;
    this.problems = 0;
    this.listeners = new Set();
  }

  /** Total stops of any kind (kept for older callers and tests). */
  get blocked() {
    return this.privacyBlocked + this.safetyRefused;
  }

  /** An outgoing fetch the guard checked and let through. */
  request({ url, method, bytes }) {
    this.checked += 1;
    const parsed = new URL(url, globalThis.location?.href);
    this.add({ kind: "request", origin: parsed.origin, method: method, path: parsed.pathname, bytes: bytes });
  }

  /** A consent card decision, with the exact request text the visitor saw. */
  consent({ origin, label, requestText, decision }) {
    this.checked += 1;
    this.add({ kind: "consent", origin: origin, label: label, text: requestText, decision: decision });
  }

  /**
   * Something a guard stopped. reason must never contain the matched details.
   *
   * :param entry: {guard, origin, reason, category}. category is "privacy" (default) when
   *   the request carried a value from Your details, or "safety" for other refusals.
   */
  block({ guard, origin, reason, category = PRIVACY }) {
    if (category === SAFETY) {
      this.safetyRefused += 1;
    } else {
      this.privacyBlocked += 1;
    }
    this.add({ kind: "blocked", guard: guard, origin: origin, reason: reason, category: category });
  }

  /** A provider network the runtime loaded after consent. */
  peerLoaded({ origin, network }) {
    this.add({ kind: "peer_loaded", origin: origin, network: network });
  }

  /**
   * A call that did not complete: an error, a skip (cycle or budget), a decline or a policy
   * refusal, from runtime metadata. Shown so failures are visible without the model.
   */
  problem({ origin, tool, text }) {
    this.problems += 1;
    this.add({ kind: "problem", origin: origin, tool: tool, text: text });
  }

  /** A provider bridge action this page ran (its name and origin only). */
  remoteAction({ origin, action }) {
    this.add({ kind: "remote_action", origin: origin, action: action });
  }

  add(entry) {
    this.entries.push({ time: Date.now(), ...entry });
    for (const listener of this.listeners) {
      listener();
    }
  }

  onChange(listener) {
    this.listeners.add(listener);
  }

  /** :return: Entries grouped by host, in first-seen order. */
  byOrigin() {
    const groups = new Map();
    for (const entry of this.entries) {
      const key = hostKey(entry.origin);
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key).push(entry);
    }
    return groups;
  }

  /** :return: The text of the summary line. */
  summaryText() {
    return `Outgoing requests checked against Your details: ${this.checked}. `
      + `Blocked because they contained your details: ${this.privacyBlocked}. `
      + `Refused for safety (redirects): ${this.safetyRefused}. `
      + `Problems: ${this.problems}.`;
  }

  /**
   * Paint the ledger with textContent only.
   *
   * :param doc: The document.
   * :param container: The element to fill.
   * :param pageOrigin: This page's origin, labelled as such.
   */
  paint(doc, container, pageOrigin) {
    const el = (tag, text = "", className = "") => {
      const node = doc.createElement(tag);
      node.textContent = text;
      if (className) {
        node.className = className;
      }
      return node;
    };
    const summary = el("p", this.summaryText(), "ledger-summary");
    summary.id = "ledger-summary";
    const nodes = [summary];
    const stops = this.entries.filter((entry) => entry.kind === "problem" || entry.kind === "blocked");
    if (stops.length) {
      // Always open, above the per-site groups (B2).
      const box = el("div", "", "ledger-stops");
      box.id = "ledger-stops";
      box.append(el("p", "Problems and refusals:", "ledger-stops-title"));
      const list = el("ul");
      for (const entry of stops) {
        list.append(el("li", `${hostKey(entry.origin)} — ${Ledger.describe(entry)}`, `ledger-${entry.kind}`));
      }
      box.append(list);
      nodes.push(box);
    }
    const pageHost = hostKey(pageOrigin);
    for (const [host, entries] of this.byOrigin()) {
      const box = el("details", "", "ledger-origin");
      box.dataset.origin = host;
      const counts = entries.reduce((acc, e) => ({ ...acc, [e.kind]: (acc[e.kind] || 0) + 1 }), {});
      box.append(el("summary", `${host}${host === pageHost ? " (this site)" : ""} — ${Object.entries(counts).map(([k, n]) => `${n} ${k.replace("_", " ")}`).join(", ")}`));
      const list = el("ul");
      for (const entry of entries) {
        list.append(el("li", Ledger.describe(entry), `ledger-${entry.kind}`));
      }
      box.append(list);
      nodes.push(box);
    }
    container.replaceChildren(...nodes);
  }

  static describe(entry) {
    switch (entry.kind) {
      case "request":
        return `${entry.method} ${entry.path} (${entry.bytes} bytes sent)`;
      case "consent":
        return `Approval card for ${entry.label}: "${entry.text}" — ${entry.decision}`;
      case "blocked":
        return entry.category === SAFETY
          ? `REFUSED by ${entry.guard}: ${entry.reason}`
          : `BLOCKED by ${entry.guard} (it contained your details): ${entry.reason}`;
      case "peer_loaded":
        return `Loaded the published network ${entry.network}`;
      case "remote_action":
        return `Ran the provider's shared action ${entry.action}`;
      case "problem":
        return `PROBLEM in ${entry.tool}: ${entry.text}`;
      default:
        return entry.kind;
    }
  }
}

Ledger.PRIVACY = PRIVACY;
Ledger.SAFETY = SAFETY;
