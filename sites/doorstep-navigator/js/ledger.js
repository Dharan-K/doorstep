// The disclosure ledger: what left this browser tab, to which origin, and what the egress
// guards blocked. Fed by runtime-adapter.js. It never stores the visitor's details: a
// blocked request is recorded with the guard's reason only, never with the matched text.

export class Ledger {
  constructor() {
    this.entries = [];
    this.checked = 0;
    this.blocked = 0;
    this.listeners = new Set();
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

  /** Something a guard stopped. reason must never contain the matched details. */
  block({ guard, origin, reason }) {
    this.blocked += 1;
    this.add({ kind: "blocked", guard: guard, origin: origin, reason: reason });
  }

  /** A provider network the runtime loaded after consent. */
  peerLoaded({ origin, network }) {
    this.add({ kind: "peer_loaded", origin: origin, network: network });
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

  /** :return: Entries grouped by origin, in first-seen order. */
  byOrigin() {
    const groups = new Map();
    for (const entry of this.entries) {
      const key = entry.origin || "(this page)";
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key).push(entry);
    }
    return groups;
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
    const summary = el("p", `Outgoing requests checked against Your details: ${this.checked}. Blocked because they contained your details: ${this.blocked}.`, "ledger-summary");
    summary.id = "ledger-summary";
    const groups = [];
    for (const [origin, entries] of this.byOrigin()) {
      const box = el("details", "", "ledger-origin");
      box.dataset.origin = origin;
      const counts = entries.reduce((acc, e) => ({ ...acc, [e.kind]: (acc[e.kind] || 0) + 1 }), {});
      box.append(el("summary", `${origin}${origin === pageOrigin ? " (this site)" : ""} — ${Object.entries(counts).map(([k, n]) => `${n} ${k.replace("_", " ")}`).join(", ")}`));
      const list = el("ul");
      for (const entry of entries) {
        list.append(el("li", Ledger.describe(entry), `ledger-${entry.kind}`));
      }
      box.append(list);
      groups.push(box);
    }
    container.replaceChildren(summary, ...groups);
  }

  static describe(entry) {
    switch (entry.kind) {
      case "request":
        return `${entry.method} ${entry.path} (${entry.bytes} bytes sent)`;
      case "consent":
        return `Approval card for ${entry.label}: "${entry.text}" — ${entry.decision}`;
      case "blocked":
        return `BLOCKED by ${entry.guard}: ${entry.reason}`;
      case "peer_loaded":
        return `Loaded the published network ${entry.network}`;
      case "remote_action":
        return `Ran the provider's shared action ${entry.action}`;
      default:
        return entry.kind;
    }
  }
}
