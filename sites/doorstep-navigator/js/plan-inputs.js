// PUBLIC plan inputs, all captured by page code from the runtime, never written by a model:
//   answers   what each provider's own front agent answered (trace "agent_result" events)
//   problems  why a provider could not answer in the current message, from runtime
//             metadata (errors, declines, skips, policy refusals); shown on its plan card
//   notes     things that happened after a provider already answered in this message,
//             such as a repeated call being skipped; they never replace the answer
//   general   problems not tied to one provider (an unapproved site, a redirect)
//   receipts  simulated receipts returned by a provider's own window
// Problems, notes and general problems belong to one visitor message: they are cleared
// when the next message starts. Answers and receipts stay until a newer one arrives.
// Nothing private is stored here.

const ANSWER_LIMIT = 600;
const TEXT_LIMIT = 300;
const answers = new Map();
const problems = new Map();
const notes = new Map();
const general = [];
const receipts = new Map();
const answeredThisMessage = new Set();
const listeners = new Set();

/** A new visitor message started: forget this-message problems and notes. */
export function startMessage() {
  problems.clear();
  notes.clear();
  general.length = 0;
  answeredThisMessage.clear();
  notify();
}

/**
 * Record a provider's public answer, replacing an earlier one.
 *
 * :param providerKey: The provider key.
 * :param text: The provider front agent's answer, from the runtime trace.
 */
export function recordProviderAnswer(providerKey, text) {
  const clean = String(text || "").trim();
  if (!clean) {
    return;
  }
  answers.set(providerKey, clean.length > ANSWER_LIMIT ? `${clean.slice(0, ANSWER_LIMIT)}…` : clean);
  answeredThisMessage.add(providerKey);
  problems.delete(providerKey);
  notify();
}

/**
 * Record why a call to a provider did not complete. If the provider already answered in
 * this message (for example a repeated call was skipped), it becomes a note under the
 * answer instead of replacing it.
 *
 * :param providerKey: The provider key.
 * :param text: The runtime's own result text.
 */
export function recordProviderProblem(providerKey, text) {
  const clean = String(text || "").slice(0, TEXT_LIMIT);
  if (answeredThisMessage.has(providerKey)) {
    notes.set(providerKey, clean);
  } else {
    problems.set(providerKey, clean);
  }
  notify();
}

/**
 * Record a problem that is not about one provider, such as an unapproved site.
 *
 * :param text: The runtime's own text, or the guard's reason.
 */
export function recordGeneralProblem(text) {
  const clean = String(text || "").slice(0, TEXT_LIMIT);
  if (!general.includes(clean)) {
    general.push(clean);
  }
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
    problems: Object.fromEntries(problems),
    notes: Object.fromEntries(notes),
    general: [...general],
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
  startMessage();
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}
