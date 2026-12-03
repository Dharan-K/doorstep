// Run: node --test "packages/doorstep-profile/*.test.mjs"
// Truth tables use the pantry's real published profile, read from its manifest.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { OUTCOMES, cleanHousehold, evaluateProfile } from "./evaluate.js";

const manifest = JSON.parse(await readFile(new URL("../../sites/eastside-pantry-agentified/agent-manifest.json", import.meta.url), "utf8"));
const PANTRY = manifest["x-doorstep"];

/** Outcome per service id. */
function outcomes(household, profile = PANTRY) {
  const result = evaluateProfile(profile, household);
  assert.equal(result.valid, true, result.problems.join("; "));
  return Object.fromEntries(result.services.map((s) => [s.id, s]));
}

test("weekly groceries: income limit 1500 + 500 per extra person, boundaries included", () => {
  const cases = [
    [{ area: "east", household_size: 1, monthly_income: 1500 }, "eligible"],
    [{ area: "east", household_size: 1, monthly_income: 1501 }, "not_eligible"],
    [{ area: "harbor", household_size: 3, monthly_income: 2500 }, "eligible"],
    [{ area: "harbor", household_size: 3, monthly_income: 2501 }, "not_eligible"],
    [{ area: "north", household_size: 5, monthly_income: 0 }, "eligible"],
    [{ area: "south", household_size: 1, monthly_income: 0 }, "not_eligible"],
  ];
  for (const [household, expected] of cases) {
    const result = outcomes(household).weekly_groceries;
    assert.equal(result.outcome, expected, JSON.stringify(household));
    assert.equal(result.unmet, expected === "not_eligible" ? "income_or_area_outside_rules" : "");
  }
});

test("baby supplies: needs a served area and a child under 3", () => {
  assert.equal(outcomes({ area: "east", children_under_3: 1 }).baby_supplies.outcome, "eligible");
  assert.equal(outcomes({ area: "east", children_under_3: 0 }).baby_supplies.outcome, "not_eligible");
  assert.equal(outcomes({ area: "west", children_under_3: 2 }).baby_supplies.outcome, "not_eligible");
});

test("missing fields give maybe, naming only the field names", () => {
  const empty = outcomes({});
  assert.equal(empty.weekly_groceries.outcome, "maybe");
  assert.deepEqual(empty.weekly_groceries.missing, ["area", "household_size", "monthly_income"]);
  assert.equal(empty.baby_supplies.outcome, "maybe");
  assert.equal(empty.fresh_market.outcome, "eligible", "a service open to everyone needs nothing");
  const partial = outcomes({ area: "east", household_size: 2 });
  assert.deepEqual(partial.weekly_groceries.missing, ["monthly_income"]);
});

test("values of the wrong type are dropped, never coerced", () => {
  assert.deepEqual(cleanHousehold({ area: 5, household_size: "2", monthly_income: "900", children_under_3: 1.5, other: "x" }), {});
  assert.equal(outcomes({ area: "east", household_size: "1", monthly_income: 100 }).weekly_groceries.outcome, "maybe");
});

test("an invalid profile is not evaluated at all", () => {
  const bad = { profile_version: "0.1", services: [{ id: "x", name: "X", who: "w", requires: [], eligibility: { method: ["a", "b"] }, unmet: "nope" }] };
  const result = evaluateProfile(bad, { area: "east" });
  assert.equal(result.valid, false);
  assert.deepEqual(result.services, []);
  assert.equal(evaluateProfile(null, {}).valid, false);
});

test("a rule that is type-confused or not boolean is not_checked, not guessed", () => {
  const profile = (eligibility, requires) => ({ profile_version: "0.1", services: [{ id: "s", name: "S", who: "w", requires, eligibility, unmet: "rule_not_met" }] });
  assert.equal(outcomes({ area: "east" }, profile({ "<": [{ var: "area" }, 5] }, ["area"])).s.outcome, "not_checked");
  assert.equal(outcomes({ household_size: 2 }, profile({ "+": [{ var: "household_size" }, 1] }, ["household_size"])).s.outcome, "not_checked");
  assert.equal(outcomes({ area: "east" }, profile({ "==": [{ var: "area" }, 1] }, ["area"])).s.outcome, "not_checked");
});

test("results contain only enum outcomes, field names and provider labels, never household values", () => {
  const household = { area: "hillside", household_size: 4, monthly_income: 7319, children_under_3: 2 };
  const result = evaluateProfile(PANTRY, household);
  const text = JSON.stringify(result);
  assert.ok(!text.includes("7319") && !text.includes("hillside"), text);
  for (const service of result.services) {
    assert.ok(OUTCOMES.includes(service.outcome));
  }
});

test("evaluation is deterministic and does not modify its inputs", () => {
  const household = { area: "east", household_size: 2, monthly_income: 1999 };
  const frozenProfile = structuredClone(PANTRY);
  const frozenHousehold = structuredClone(household);
  const first = JSON.stringify(evaluateProfile(PANTRY, household));
  for (let i = 0; i < 20; i += 1) {
    assert.equal(JSON.stringify(evaluateProfile(PANTRY, household)), first);
  }
  assert.deepEqual(PANTRY, frozenProfile);
  assert.deepEqual(household, frozenHousehold);
});
