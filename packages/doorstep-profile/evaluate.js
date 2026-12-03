// Doorstep deterministic eligibility evaluator, profile version 0.1.
//
// Evaluates a provider's published "x-doorstep" rules against a household profile that
// never leaves the visitor's browser tab. Only profiles that pass validateProfile() are
// evaluated, and only the whitelisted operators are implemented: there is no generic
// JSON Logic engine, no custom operations and no eval.
//
// Output per service: { id, outcome, missing, unmet }
//   outcome  "eligible" | "maybe" | "not_eligible" | "not_checked"
//   missing  profile fields the rule needs but the visitor left empty (outcome "maybe")
//   unmet    the provider's label when the rule is not met (outcome "not_eligible")
// Results are plain data for the page to render. They must never be returned to a model
// (ARCHITECTURE_REVIEW.md revision R1).
import { FIELDS, validateProfile } from "./profile.js";

export const OUTCOMES = Object.freeze(["eligible", "maybe", "not_eligible", "not_checked"]);

/** Thrown inside a rule when a value has the wrong type; the service becomes not_checked. */
class RuleError extends Error {}

/**
 * Evaluate every service of one provider.
 *
 * :param profile: The provider's x-doorstep value (untrusted).
 * :param household: Plain object of profile fields the visitor filled in; empty fields absent.
 * :return: {valid, problems, services: [{id, name, outcome, missing, unmet}]}.
 */
export function evaluateProfile(profile, household) {
  const problems = validateProfile(profile);
  if (problems.length) {
    return { valid: false, problems: problems, services: [] };
  }
  const clean = cleanHousehold(household);
  return {
    valid: true,
    problems: [],
    services: profile.services.map((service) => evaluateService(service, clean)),
  };
}

/**
 * Evaluate one validated service.
 *
 * :param service: A service from a validated profile.
 * :param household: The cleaned household.
 * :return: The result for this service.
 */
export function evaluateService(service, household) {
  const base = { id: service.id, name: service.name, missing: [], unmet: "" };
  const missing = service.requires.filter((field) => !Object.hasOwn(household, field));
  if (missing.length) {
    return { ...base, outcome: "maybe", missing: missing };
  }
  if (service.eligibility === true) {
    return { ...base, outcome: "eligible" };
  }
  let value;
  try {
    value = run(service.eligibility, household);
  } catch (error) {
    if (error instanceof RuleError) {
      return { ...base, outcome: "not_checked" };
    }
    throw error;
  }
  if (value === true) {
    return { ...base, outcome: "eligible" };
  }
  if (value === false) {
    return { ...base, outcome: "not_eligible", unmet: service.unmet };
  }
  // A rule that does not end in a boolean decides nothing.
  return { ...base, outcome: "not_checked" };
}

/**
 * Keep only known fields with the right type; drop empty ones.
 *
 * :param household: Raw values.
 * :return: A new plain object.
 */
export function cleanHousehold(household) {
  const clean = {};
  for (const [field, type] of Object.entries(FIELDS)) {
    const value = household ? household[field] : undefined;
    if (value === undefined || value === null || value === "") {
      continue;
    }
    if (type === "string" && typeof value === "string") {
      clean[field] = value;
    } else if (type === "integer" && Number.isInteger(value)) {
      clean[field] = value;
    } else if (type === "number" && typeof value === "number" && Number.isFinite(value)) {
      clean[field] = value;
    }
  }
  return clean;
}

/**
 * Evaluate one node of a validated rule.
 */
function run(node, data) {
  if (node === null || ["number", "string", "boolean"].includes(typeof node)) {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map((child) => run(child, data));
  }
  const op = Object.keys(node)[0];
  const raw = node[op];
  const list = Array.isArray(raw) ? raw : [raw];
  switch (op) {
    case "var": {
      const field = list[0];
      if (!Object.hasOwn(data, field)) {
        throw new RuleError(`missing ${field}`);
      }
      return data[field];
    }
    case "and":
      return list.every((child) => bool(run(child, data)));
    case "or":
      return list.some((child) => bool(run(child, data)));
    case "!":
      return !bool(run(list[0], data));
    case "==":
    case "!=": {
      const [a, b] = pair(list, data);
      if (typeof a !== typeof b) {
        throw new RuleError("== on different types");
      }
      return op === "==" ? a === b : a !== b;
    }
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const [a, b] = pair(list, data);
      if (typeof a !== "number" || typeof b !== "number") {
        throw new RuleError("comparison needs numbers");
      }
      return op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : a >= b;
    }
    case "in": {
      const [needle, haystack] = pair(list, data);
      if (!Array.isArray(haystack)) {
        throw new RuleError("in needs a list");
      }
      return haystack.includes(needle);
    }
    case "+":
    case "-":
    case "*": {
      const values = list.map((child) => run(child, data));
      if (values.length === 0 || values.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
        throw new RuleError("arithmetic needs numbers");
      }
      if (op === "+") {
        return values.reduce((sum, v) => sum + v, 0);
      }
      if (op === "*") {
        return values.reduce((product, v) => product * v, 1);
      }
      return values.length === 1 ? -values[0] : values.slice(1).reduce((rest, v) => rest - v, values[0]);
    }
    default:
      // validateProfile() refuses every other operator; this is defence in depth.
      throw new RuleError(`operator ${op} is not supported`);
  }
}

/** Evaluate the two operands of a binary operator. */
function pair(list, data) {
  if (list.length !== 2) {
    throw new RuleError("binary operator needs two operands");
  }
  return [run(list[0], data), run(list[1], data)];
}

/** Rules combine booleans only. */
function bool(value) {
  if (typeof value !== "boolean") {
    throw new RuleError("and/or/! need booleans");
  }
  return value;
}
