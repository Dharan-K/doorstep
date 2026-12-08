// Builds the plan the visitor sees, deterministically, from private eligibility results and
// public provider inputs. Every sentence is a fixed template here: no model writes how
// eligibility or a simulated receipt is described (revisions R1 and R3).
import { PROVIDERS } from "./providers.js";

export const OUTCOME_TEXT = Object.freeze({
  eligible: "Likely fits you",
  maybe: "Might fit you — some details are missing",
  not_eligible: "Probably not for you",
  not_checked: "Not checked",
});

export const RECEIPT_BADGE = "Simulated — not an application";
export const RECEIPT_NOTE = "This is a simulated request reference from a demo organisation. No application was submitted and no one will contact you.";
export const CONFIRM_NOTE = "Only the provider can confirm what you can get. Check with them.";

const FIELD_TEXT = Object.freeze({
  area: "your district",
  household_size: "your household size",
  monthly_income: "your monthly income",
  children_under_3: "how many children under 3",
  case_type: "the kind of legal problem",
});

const ORDER = { eligible: 0, maybe: 1, not_eligible: 2, not_checked: 3 };

/**
 * :param results: Provider key -> evaluation result (private; from private-state.js).
 * :param inputs: {answers, receipts} (public; from plan-inputs.js).
 * :return: {providers: [...]} ready to paint.
 */
export function buildPlan(results, inputs) {
  return {
    providers: PROVIDERS.map((provider) => {
      const result = results[provider.key];
      const services = !result
        ? []
        : !result.valid
          ? [{ id: "profile", name: "Published rules", outcome: "not_checked", outcomeText: OUTCOME_TEXT.not_checked, reason: "This provider's published rules could not be checked." }]
          : result.services.map((service) => ({
            id: service.id,
            name: service.name,
            outcome: service.outcome,
            outcomeText: OUTCOME_TEXT[service.outcome],
            reason: reasonFor(service),
          })).sort((a, b) => ORDER[a.outcome] - ORDER[b.outcome]);
      const receipt = inputs.receipts[provider.key];
      return {
        key: provider.key,
        label: provider.label,
        page: provider.page,
        status: result ? "checked" : "not_contacted",
        statusText: result ? "Rules checked on this device." : "Not contacted yet. Ask the assistant to check this provider.",
        services: services,
        providerSays: inputs.answers[provider.key] || "",
        problem: (inputs.problems || {})[provider.key] || "",
        note: (inputs.notes || {})[provider.key] || "",
        receipt: receipt && receipt.simulated
          ? { badge: RECEIPT_BADGE, reference: receipt.reference, summary: receipt.summary, note: RECEIPT_NOTE }
          : null,
        confirmNote: CONFIRM_NOTE,
      };
    }),
    general: [...(inputs.general || [])],
  };
}

function reasonFor(service) {
  if (service.outcome === "maybe") {
    return `Add ${service.missing.map((field) => FIELD_TEXT[field] || field).join(", ")} in Your details to check.`;
  }
  if (service.outcome === "not_eligible") {
    return `The provider's published rule is not met (${service.unmet.replaceAll("_", " ")}).`;
  }
  if (service.outcome === "not_checked") {
    return "The published rule could not be checked.";
  }
  return "Your details meet the provider's published rule.";
}

/**
 * Paint the plan into a container with plain DOM calls (textContent only).
 *
 * :param doc: The document.
 * :param container: The element to fill.
 * :param plan: From buildPlan().
 */
export function paintPlan(doc, container, plan) {
  const el = (tag, text = "", className = "") => {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (className) {
      node.className = className;
    }
    return node;
  };
  const nodes = [];
  if ((plan.general || []).length) {
    // Problems not tied to one provider, always visible above the cards (Phase 3A.1, B2).
    const box = el("div", "", "plan-problems");
    box.setAttribute("role", "alert");
    box.append(el("p", "Problems in this message:", "plan-problems-title"));
    const list = el("ul");
    for (const text of plan.general) {
      list.append(el("li", text));
    }
    box.append(list);
    nodes.push(box);
  }
  container.replaceChildren(...nodes, ...plan.providers.map((provider) => {
    const card = el("article", "", "plan-card");
    card.dataset.provider = provider.key;
    card.append(el("h3", provider.label), el("p", provider.statusText, "muted"));
    if (provider.services.length) {
      const list = el("ul", "", "services");
      for (const service of provider.services) {
        const item = el("li", "", `outcome ${service.outcome}`);
        item.dataset.outcome = service.outcome;
        item.append(el("strong", `${service.name}: `), el("span", service.outcomeText), el("span", ` — ${service.reason}`, "muted"));
        list.append(item);
      }
      card.append(list);
    }
    if (provider.problem) {
      const problem = el("p", `Could not get an answer: ${provider.problem}`, "provider-problem");
      problem.setAttribute("role", "alert");
      card.append(problem);
    }
    if (provider.providerSays) {
      card.append(el("p", `${provider.label} says: ${provider.providerSays}`, "provider-says"));
    }
    if (provider.note) {
      // Something that happened after this provider had already answered in this message,
      // such as a repeated call being skipped. The answer above still stands.
      card.append(el("p", `Note: ${provider.note}`, "provider-note"));
    }
    if (provider.receipt) {
      const box = el("div", "", "receipt");
      box.append(el("p", provider.receipt.badge, "badge"), el("p", `Reference: ${provider.receipt.reference}`), el("p", provider.receipt.summary), el("p", provider.receipt.note));
      card.append(box);
    }
    card.append(el("p", provider.confirmNote, "muted"));
    return card;
  }));
}
