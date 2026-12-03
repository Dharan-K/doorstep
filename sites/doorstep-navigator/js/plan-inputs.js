// PUBLIC plan inputs: what providers said (written by the model through
// website_add_provider_answer) and simulated receipts returned by provider windows.
// Nothing private is stored here. This is the only plan module site-actions.js may import.

const answers = new Map();
const receipts = new Map();
const listeners = new Set();

/**
 * Record a provider's public answer, replacing an earlier one.
 *
 * :param providerKey: The provider key.
 * :param summary: The model's short summary of the provider's public answer.
 */
export function recordProviderAnswer(providerKey, summary) {
  answers.set(providerKey, String(summary));
  notify();
}

/**
 * Record a simulated receipt that a provider's own window returned.
 * Only the fields the plan shows are kept; the wording around them is fixed in plan-model.js.
 *
 * :param providerKey: The provider key.
 * :param receipt: The provider's result object.
 */
export function recordSimulatedReceipt(providerKey, receipt) {
  receipts.set(providerKey, {
    reference: String(receipt.reference || ""),
    summary: String(receipt.summary || ""),
    simulated: receipt.simulated === true,
  });
  notify();
}

/** :return: A copy of the public inputs. */
export function publicInputs() {
  return {
    answers: Object.fromEntries(answers),
    receipts: Object.fromEntries([...receipts].map(([key, value]) => [key, { ...value }])),
  };
}

/** :param listener: Called after any change. */
export function onPlanInputsChange(listener) {
  listeners.add(listener);
}

/** Forget everything (used by "Clear my details" and tests). */
export function clearPlanInputs() {
  answers.clear();
  receipts.clear();
  notify();
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}
