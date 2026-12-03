#!/usr/bin/env bash
# Runs every Phase 1 check from the project root and stops at the first failure.
# Usage: bash scripts/check-phase1.sh [--with-chrome] [--with-upstream]
#   --with-chrome    also run the headless Chrome cross-origin load check (needs Chrome;
#                    set CHROME to its binary if it is not in a usual place)
#   --with-upstream  also run the pinned upstream repository's own Node test suite
set -euo pipefail
cd "$(dirname "$0")/.."
SKILL=vendor/agentic-web/skills/agentify-website
PANTRY=sites/eastside-pantry-agentified
CALLER=tests/fixtures/test-caller

step() { printf '\n== %s\n' "$1"; }

step "Runtime copies match the pin (agentic-web f8a4713)"
node scripts/verify-runtime-pin.mjs "$PANTRY" "$CALLER"

step "Doorstep profile validator unit tests"
node --test "packages/doorstep-profile/*.test.mjs"

step "Pantry x-doorstep is valid and in sync with the page data"
node scripts/sync-doorstep-profile.mjs "$PANTRY" --check

step "Pantry network builds clean (official build_network --check)"
node "$SKILL/scripts/build_network.mjs" "$PANTRY/eastside_pantry.hocon" --manifest "$PANTRY/agent-manifest.json" --check

step "Test caller network builds clean"
node "$SKILL/scripts/build_network.mjs" "$CALLER/marrow_point_visitor_desk.hocon" --manifest "$CALLER/agent-manifest.json" --check

step "Pantry Node tests (skill template, filled for the pantry)"
(cd "$PANTRY" && node --test "tests/*.test.mjs")

if [[ " $* " == *" --with-chrome "* ]]; then
  step "Headless Chrome: caller on localhost:8180 loads the pantry on 127.0.0.1:8181"
  node tests/harness/provider-load-check.mjs
fi

if [[ " $* " == *" --with-upstream "* ]]; then
  step "Pinned upstream repository's own Node tests"
  (cd vendor/agentic-web && node --test "tests/**/*.test.mjs")
fi

printf '\nAll requested Phase 1 checks passed.\n'
