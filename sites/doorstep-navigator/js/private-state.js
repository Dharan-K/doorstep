// PRIVATE state of the visitor's details panel and the eligibility results.
//
// Rules (ARCHITECTURE_REVIEW.md 1.3 and revision R1):
// - Values live only in this module's memory: never storage, cookies, the URL, sly_data,
//   the DOM after saving, or any value returned to the model.
// - Only details-panel.js writes them. Only the evaluator reads them.
// - Eligibility results stay here and reach the page only through plan-model.js.
// - site-actions.js, and anything the model can call, must never import this module.
//   (tests/navigator.test.mjs checks the import graph.)
// A verified copy of packages/doorstep-profile (scripts/sync-doorstep-package.mjs).
import { evaluateProfile } from "./doorstep-profile/evaluate.js";

/** Field name -> value, only for fields the visitor filled in. */
const details = new Map();
/** Free-text situation notes: used only for the egress guards, never evaluated or shown. */
let notes = "";
/** Provider key -> that provider's public x-doorstep profile, from the runtime's cache. */
const profiles = new Map();
/** Provider key -> evaluation result. */
const results = new Map();
const listeners = new Set();

/**
 * Replace the details with the values from the panel.
 *
 * :param values: {area, household_size, monthly_income, children_under_3, case_type, notes}.
 */
export function setDetails(values) {
  details.clear();
  for (const [field, value] of Object.entries(values || {})) {
    if (field === "notes") {
      continue;
    }
    if (value !== undefined && value !== null && value !== "") {
      details.set(field, value);
    }
  }
  notes = typeof values?.notes === "string" ? values.notes.trim() : "";
  reevaluate();
}

/** Forget every detail and every result. */
export function clearDetails() {
  details.clear();
  notes = "";
  results.clear();
  notify();
}

/** :return: The names of the filled fields, never their values. */
export function filledFields() {
  return [...details.keys()].concat(notes ? ["notes"] : []);
}

/**
 * Strings the egress guards must never let out. They stay in this tab.
 *
 * Numbers with 3 or more digits, the whole notes text, and each notes word of 6 or more
 * characters. Short or common values (household size, a child count, a district name) are
 * too common in public text to scan; they are protected by never entering a model context.
 *
 * :return: The tokens, lower-cased.
 */
export function egressTokens() {
  const tokens = new Set();
  for (const value of details.values()) {
    if (typeof value === "number" && Number.isFinite(value)) {
      const digits = String(Math.trunc(Math.abs(value)));
      if (digits.length >= 3) {
        tokens.add(digits);
      }
    }
  }
  if (notes) {
    tokens.add(notes.toLowerCase());
    for (const word of notes.toLowerCase().split(/[^\p{L}\p{N}-]+/u)) {
      if (word.length >= 6) {
        tokens.add(word);
      }
    }
  }
  return [...tokens];
}

/**
 * Store a provider's public profile and evaluate it against the current details.
 * Called by runtime-adapter.js only after the runtime finished a consented peer load.
 *
 * :param providerKey: The provider key.
 * :param profile: The provider's x-doorstep value (untrusted; the evaluator validates it).
 */
export function providerLoaded(providerKey, profile) {
  profiles.set(providerKey, profile);
  evaluateOne(providerKey);
  notify();
}

/**
 * The results for rendering. Only plan-model.js / the page painter call this.
 *
 * :return: Provider key -> result copy.
 */
export function resultsForRender() {
  return Object.fromEntries([...results].map(([key, value]) => [key, structuredClone(value)]));
}

/** :param listener: Called after any change. */
export function onPrivateChange(listener) {
  listeners.add(listener);
}

function reevaluate() {
  for (const key of profiles.keys()) {
    evaluateOne(key);
  }
  notify();
}

function evaluateOne(key) {
  const household = Object.fromEntries(details);
  results.set(key, evaluateProfile(profiles.get(key), household));
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}
