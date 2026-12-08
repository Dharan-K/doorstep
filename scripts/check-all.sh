#!/usr/bin/env bash
# Runs every Phase 1, Phase 2, Phase 3A and 3A.1 check from the project root; stops at the first failure.
# Usage: bash scripts/check-all.sh [--with-chrome] [--with-upstream]
#   --with-chrome    also run the three headless Chrome harnesses (set CHROME if needed)
#   --with-upstream  also run the pinned upstream repository's own Node tests
set -euo pipefail
cd "$(dirname "$0")/.."
SKILL=vendor/agentic-web/skills/agentify-website
PANTRY=sites/eastside-pantry-agentified
NAV=sites/doorstep-navigator
CALLER=tests/fixtures/test-caller

step() { printf '\n== %s\n' "$1"; }

step "Runtime copies match the pin (agentic-web f8a4713)"
node scripts/verify-runtime-pin.mjs "$PANTRY" "$NAV" "$CALLER"

step "Navigator's copy of packages/doorstep-profile is current"
node scripts/sync-doorstep-package.mjs "$NAV" --check

step "Doorstep profile: validator and evaluator unit tests"
node --test "packages/doorstep-profile/*.test.mjs"

step "Pantry x-doorstep is valid and in sync with the page data"
node scripts/sync-doorstep-profile.mjs "$PANTRY" --check

step "Official build_network --check: pantry, navigator, test caller"
node "$SKILL/scripts/build_network.mjs" "$PANTRY/eastside_pantry.hocon" --manifest "$PANTRY/agent-manifest.json" --check
node "$SKILL/scripts/build_network.mjs" "$NAV/doorstep_navigator.hocon" --manifest "$NAV/agent-manifest.json" --check
node "$SKILL/scripts/build_network.mjs" "$CALLER/marrow_point_visitor_desk.hocon" --manifest "$CALLER/agent-manifest.json" --check

step "Pantry Node tests"
(cd "$PANTRY" && node --test "tests/*.test.mjs")

step "Navigator Node tests (structure, C2/C3/C12/C13, private state, plan, guards)"
(cd "$NAV" && node --test "tests/*.test.mjs")

if [[ " $* " == *" --with-chrome "* ]]; then
  step "Chrome: a caller loads the pantry cross-origin (Phase 1)"
  node tests/harness/provider-load-check.mjs
  step "Chrome: navigator end to end with canaries, leak attempts and the write window (Phase 2)"
  node tests/harness/navigator-e2e.mjs
  step "Chrome: specification compliance (Phase 3A + 3A.1: confirmation, errors, router, redirects, frames)"
  node tests/harness/phase3a-compliance.mjs
fi

if [[ " $* " == *" --with-upstream "* ]]; then
  step "Pinned upstream repository's own Node tests"
  (cd vendor/agentic-web && node --test "tests/**/*.test.mjs")
fi

printf '\nAll requested checks passed.\n'
