// Doorstep Service Eligibility Profile, version 0.1: the shape a provider publishes in
// its agent-manifest.json under "x-doorstep", and the checks every profile must pass.
//
// The profile is untrusted data from another origin. These checks bound what a profile
// may contain before any code evaluates it (ARCHITECTURE_REVIEW.md, sections 1.5 and 6.1).
// This module only validates. The evaluator comes later and evaluates only profiles that
// pass validateProfile().

export const PROFILE_VERSION = "0.1";

/** The only fields a rule may read, with the type each must hold. */
export const FIELDS = {
  area: "string",
  household_size: "integer",
  monthly_income: "number",
  children_under_3: "integer",
  case_type: "string",
};

/** The only JSON Logic operators a rule may use. No custom operations, no "method". */
export const OPERATORS = new Set(["and", "or", "!", "==", "!=", "<", "<=", ">", ">=", "in", "var", "+", "-", "*"]);

/** Comparison operators, counted against MAX_CLAUSES. */
const COMPARISONS = new Set(["==", "!=", "<", "<=", ">", ">=", "in"]);

export const LIMITS = {
  maxServices: 8,
  maxDepth: 6,
  maxClauses: 6,
  maxBytes: 8192,
};

/** Labels a provider may use to say why a rule was not met. */
export const UNMET_LABEL = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Check a whole profile.
 *
 * :param profile: The value of a manifest's "x-doorstep" field.
 * :return: A list of problems, empty when the profile is valid.
 */
export function validateProfile(profile) {
  const problems = [];
  if (!isPlain(profile)) {
    return ["x-doorstep must be an object."];
  }
  if (new TextEncoder().encode(JSON.stringify(profile)).length > LIMITS.maxBytes) {
    problems.push(`x-doorstep is larger than ${LIMITS.maxBytes} bytes.`);
  }
  if (profile.profile_version !== PROFILE_VERSION) {
    problems.push(`profile_version must be "${PROFILE_VERSION}".`);
  }
  if (!Array.isArray(profile.services) || profile.services.length === 0) {
    problems.push("services must be a non-empty list.");
    return problems;
  }
  if (profile.services.length > LIMITS.maxServices) {
    problems.push(`At most ${LIMITS.maxServices} services are allowed.`);
  }
  const ids = new Set();
  profile.services.forEach((service, index) => {
    const where = `services[${index}]`;
    if (!isPlain(service)) {
      problems.push(`${where} must be an object.`);
      return;
    }
    if (typeof service.id !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(service.id)) {
      problems.push(`${where}.id must be a lower-case identifier.`);
    } else if (ids.has(service.id)) {
      problems.push(`${where}.id "${service.id}" is repeated.`);
    } else {
      ids.add(service.id);
    }
    for (const key of ["name", "who"]) {
      if (typeof service[key] !== "string" || !service[key].trim()) {
        problems.push(`${where}.${key} must be a non-empty string.`);
      }
    }
    if (!Array.isArray(service.requires) || service.requires.some((field) => !Object.hasOwn(FIELDS, field))) {
      problems.push(`${where}.requires must list only these fields: ${Object.keys(FIELDS).join(", ")}.`);
    }
    if (service.unmet !== "" && !UNMET_LABEL.test(service.unmet ?? "")) {
      problems.push(`${where}.unmet must be a lower-case label, or "" for a service open to everyone.`);
    }
    problems.push(...validateRule(service.eligibility, Array.isArray(service.requires) ? service.requires : [], `${where}.eligibility`));
  });
  return problems;
}

/**
 * Check one eligibility rule.
 *
 * :param rule: A JSON Logic rule, or true for "everyone".
 * :param requires: The fields the service declares it needs.
 * :param where: Where the rule is, for messages.
 * :return: A list of problems.
 */
export function validateRule(rule, requires, where) {
  const problems = [];
  const counts = { clauses: 0 };
  if (rule === true) {
    return problems;
  }
  walk(rule, 1, requires, where, problems, counts);
  if (counts.clauses > LIMITS.maxClauses) {
    problems.push(`${where} has ${counts.clauses} comparisons; at most ${LIMITS.maxClauses} are allowed.`);
  }
  return problems;
}

/**
 * Check one node of a rule, then its children.
 */
function walk(node, depth, requires, where, problems, counts) {
  if (depth > LIMITS.maxDepth) {
    problems.push(`${where} is nested deeper than ${LIMITS.maxDepth}.`);
    return;
  }
  if (node === null || ["number", "string", "boolean"].includes(typeof node)) {
    return;
  }
  if (Array.isArray(node)) {
    // An argument list is not a level of its own: depth counts nested operators.
    node.forEach((child) => walk(child, depth, requires, where, problems, counts));
    return;
  }
  if (!isPlain(node)) {
    problems.push(`${where} holds a value that is not JSON.`);
    return;
  }
  const keys = Object.keys(node);
  if (keys.length !== 1) {
    problems.push(`${where} has an operation with ${keys.length} keys; each must have exactly one.`);
    return;
  }
  const op = keys[0];
  if (!OPERATORS.has(op)) {
    problems.push(`${where} uses "${op}", which is not an allowed operator.`);
    return;
  }
  if (COMPARISONS.has(op)) {
    counts.clauses += 1;
  }
  const args = node[op];
  if (op === "var") {
    const field = Array.isArray(args) ? args[0] : args;
    if (!Object.hasOwn(FIELDS, field)) {
      problems.push(`${where} reads "${field}", which is not an allowed field.`);
    } else if (!requires.includes(field)) {
      problems.push(`${where} reads "${field}" but the service does not list it in requires.`);
    }
    return;
  }
  walk(args, depth + 1, requires, where, problems, counts);
}

/**
 * :param value: Any value.
 * :return: True for a plain object.
 */
function isPlain(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}
