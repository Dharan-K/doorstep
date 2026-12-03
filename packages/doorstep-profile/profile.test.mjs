// Run: node --test "packages/doorstep-profile/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { LIMITS, validateProfile, validateRule } from "./profile.js";

const service = (overrides = {}) => ({
  id: "weekly_groceries",
  name: "Weekly groceries",
  who: "Demo rule.",
  requires: ["area", "monthly_income", "household_size"],
  eligibility: { and: [{ in: [{ var: "area" }, ["east"]] }, { "<=": [{ var: "monthly_income" }, { "*": [500, { var: "household_size" }] }] }] },
  unmet: "income_or_area_outside_rules",
  ...overrides,
});
const profile = (services) => ({ profile_version: "0.1", services: services });

test("a well-formed profile has no problems", () => {
  assert.deepEqual(validateProfile(profile([service(), service({ id: "open", requires: [], eligibility: true, unmet: "" })])), []);
});

test("an operator outside the whitelist is refused", () => {
  for (const op of ["method", "if", "map", "reduce", "substr", "log", "missing"]) {
    const problems = validateRule({ [op]: [1, 2] }, [], "rule");
    assert.ok(problems.some((p) => p.includes(`"${op}"`)), `${op} should be refused: ${problems}`);
  }
});

test("a rule may read only whitelisted fields it declares in requires", () => {
  assert.ok(validateRule({ "==": [{ var: "ssn" }, 1] }, [], "rule").some((p) => p.includes("not an allowed field")));
  assert.ok(validateRule({ "==": [{ var: "area" }, "east"] }, [], "rule").some((p) => p.includes("does not list it in requires")));
  assert.deepEqual(validateRule({ "==": [{ var: "area" }, "east"] }, ["area"], "rule"), []);
});

test("more than the allowed comparisons is refused (income bisection guard)", () => {
  const clauses = Array.from({ length: LIMITS.maxClauses + 1 }, (_, i) => ({ "<": [{ var: "monthly_income" }, 1000 + i * 100] }));
  assert.ok(validateRule({ or: clauses }, ["monthly_income"], "rule").some((p) => p.includes("comparisons")));
});

test("nesting deeper than the limit is refused", () => {
  let rule = { "==": [{ var: "area" }, "east"] };
  for (let i = 0; i < LIMITS.maxDepth; i += 1) {
    rule = { "!": [rule] };
  }
  assert.ok(validateRule(rule, ["area"], "rule").some((p) => p.includes("nested deeper")));
});

test("too many services, repeated ids, bad labels and a wrong version are refused", () => {
  const many = Array.from({ length: LIMITS.maxServices + 1 }, (_, i) => service({ id: `s${i}` }));
  assert.ok(validateProfile(profile(many)).some((p) => p.includes("At most")));
  assert.ok(validateProfile(profile([service(), service()])).some((p) => p.includes("repeated")));
  assert.ok(validateProfile(profile([service({ unmet: "Not Eligible!" })])).some((p) => p.includes("unmet")));
  assert.ok(validateProfile({ profile_version: "9", services: [service()] }).some((p) => p.includes("profile_version")));
});

test("a profile over the size limit is refused", () => {
  const big = service({ who: "x".repeat(LIMITS.maxBytes) });
  assert.ok(validateProfile(profile([big])).some((p) => p.includes("larger than")));
});
