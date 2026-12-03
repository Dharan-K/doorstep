# Phase 2 report

Phase 2 delivered the evaluator, the navigator, the private details panel, the guards, the ledger, the canary tests, and the pantry's write window driven end to end.

Dates: 3 December 2026. Every number comes from a saved run in `test-results/`. **No real LLM was used:** all model traffic went to a scripted router with the fake key `sk-test-not-a-real-key`. The pinned runtime (`f8a4713`) was **not modified**; all three site copies match the pin byte for byte. Provider #2, discovery and live server-backed capacity were **not started**, as instructed.

## 1. Files

### Created

| File | Purpose |
|---|---|
| `packages/doorstep-profile/evaluate.js` | Deterministic evaluator. It implements only the operators the validator allows, with no dependency, no custom operations and no `eval`. Outcomes: eligible / maybe / not_eligible / not_checked. |
| `packages/doorstep-profile/evaluate.test.mjs` | 8 truth-table and adversarial tests, run against the pantry's real published profile |
| `sites/doorstep-navigator/` | The navigator (local origin `http://localhost:8180`) |
| ├ `index.html`, `styles.css`, `assistant.css`, `favicon.svg` | Page with a demo banner, Your details, Your plan, the chat, and "What left this browser". Both R2 texts appear word for word. |
| ├ `doorstep_navigator.hocon` (+ generated `.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/`) | Network with 2 agents: `navigator` (front) and `provider_desk` (the only agent that calls providers) |
| ├ `agent-manifest.json`, `links.json` | `allowed_peers` = the pantry only; closed peer policy; no `hostPage`/`pages`/`catalog` |
| ├ `site-actions.js` | Model-callable: `get_service_categories` (read, public) and `add_provider_answer` (write, public summary). Imports public modules only. |
| ├ `site.js` | Boot. **G3 is installed before the runtime is imported**, then the adapter, the panel, the plan and the ledger. |
| ├ `runtime-adapter.js` | The only file touching runtime internals: G1 (`engine.requestConsent`), G2 (`engine.actions.execute`), G3 (`window.fetch`), the R1 trace hook and the F8 read of `engine.registry` |
| ├ `js/private-state.js` | Panel values and eligibility results, in module memory only |
| ├ `js/details-panel.js` | Form binding. After saving, the inputs are cleared and only field *names* are shown. |
| ├ `js/plan-model.js` | `buildPlan` (pure) and `paintPlan` (textContent only). Fixed wording for outcomes and receipts (R1, R3). |
| ├ `js/plan-inputs.js` | Public plan inputs: provider answers and simulated receipts |
| ├ `js/ledger.js` | Disclosure ledger, grouped by origin. Blocks are recorded with a reason, never the matched text. |
| ├ `js/providers.js` | Public provider list (the pantry) |
| ├ `js/doorstep-profile/` | Verified copy of the package (static sites can't serve files outside their folder) |
| ├ `runtime/` | Pinned runtime copy |
| └ `tests/navigator.test.mjs` | 13 Node tests |
| `tests/harness/navigator-e2e.mjs` | Headless Chrome end-to-end test: 6 cases, 55 checks. Reuses the upstream harness classes and adds a scripted router for all three agents. |
| `scripts/sync-doorstep-package.mjs` | Copies the package into a site; `--check` verifies the copy |
| `scripts/check-all.sh` | Every Phase 1 and Phase 2 check in one command |
| `docs/PHASE2_REPORT.md` | This report |

### Modified

| File | Change |
|---|---|
| `sites/eastside-pantry-agentified/bridge/write-window.js` | **P2-1:** the shared write takes only `slotId`. Household size is typed in the pantry's window. The returned summary names the slot only. |
| `sites/eastside-pantry-agentified/tests/agentified.test.mjs` | Asserts that the shared write's schema is `slotId` only |
| `sites/eastside-pantry-agentified/` generated files | Rebuilt with the official build |
| `ARCHITECTURE_REVIEW.md` | Revision 3 (P2-1 … P2-6); §7 now points to this report for status |
| `README.md` | Status and structure updated |

## 2. Architecture changes (revision 3)

1. **P2-1 — no household data from agents.** Before the change, the pantry's shared write required `householdSize` from the model. Under R1 the model could only have learned it from chat text. Now the visitor types it in the pantry's own window, and the receipt returned to the models omits it. Tested in Chrome (N5).
2. **P2-2 — evaluation trigger.** Evaluation runs on `remote_fetch` end **or** `remote_call` start, because a cached peer produces no new fetch on later turns.
3. **P2-3 — own evaluator.** A whitelisted interpreter replaces the `json-logic-js` dependency named in §I. It covers a smaller surface and is fully testable.
4. **P2-4 — package copied into the site,** with a checked copy.
5. **P2-5 — no form scraping.** The details form has `data-nsdeploy-ignore`, and the manifest must never set `hostPage`, `pages` or `catalog`. Reading the runtime showed that `form-actions.js` could otherwise read host forms.
6. **P2-6 — model text is on screen.** The runtime's chat UI displays model text. This was confirmed in Chrome (N2): when a scripted model is *given* a canary, the canary shows in the chat UI and nowhere else in the page.

## 3. Test commands and actual results

| Command | Result | Output file |
|---|---|---|
| `node --test "packages/doorstep-profile/*.test.mjs"` | **15 / 15** (7 validator + 8 evaluator) | `check-all.txt` |
| `(cd sites/doorstep-navigator && node --test "tests/*.test.mjs")` | **13 / 13** | `navigator-node-tests.txt` |
| `(cd sites/eastside-pantry-agentified && node --test "tests/*.test.mjs")` | **20 / 20** | `eastside-pantry-node-tests.txt` |
| `node scripts/verify-runtime-pin.mjs` on pantry, navigator, test caller | 3 × 38 files match | `check-all.txt` |
| `build_network.mjs --check` on pantry, navigator, test caller | all OK, no warnings | `check-all.txt` |
| `check_partner.mjs http://localhost:8180/doorstep_navigator` | OK (callable by other sites) | `navigator-check-partner-any-caller.txt` |
| `node tests/harness/provider-load-check.mjs` (Phase 1 regression after P2-1) | **35 / 35** | `pantry-chrome-cross-origin-load.txt` |
| `node tests/harness/navigator-e2e.mjs` | **55 / 55 in 3 consecutive runs** | `navigator-e2e.txt` |
| Negative control: G1 disabled in the real navigator, same harness | **51 / 55. The 4 expected checks fail** (card shown, pantry contacted, no G1 block, canary reached the ledger). G1 restored afterwards. | `navigator-e2e-negative-control-G1-disabled.txt` |
| `bash scripts/check-all.sh --with-chrome` | all steps pass | `check-all.txt` |

**Mutation checks** (throwaway copies, not saved as files):
- Evaluator `<=` turned into `<`: caught by the boundary test.
- Navigator: 5 mutations, all caught:
  - `site-actions.js` imports private state (C12);
  - G1 token check removed;
  - G2 check removed;
  - chat notice reworded (C13);
  - `setDetails` stops clearing old values.

  The last one was **not** caught at first. That exposed a test gap, which I closed with a new assertion before the final runs.

### What the end-to-end cases establish (headless Chrome, scripted model)

The visitor's panel holds income `7319`, the note `ZEBRA-CANARY-41`, district east, household 3 and 1 child under 3.

- **N1 read.** One consent card, showing the label, host and full request. Nothing reached the pantry before the card was shown. Both navigator agents ran. The pantry's agent read its own bridge. The model was offered only the 2 public navigator tools. The plan was evaluated **in the page** after the consented load: groceries not eligible, baby supplies eligible, market eligible. The provider's answer reached the plan. `sly_data` was `{}` on every remote call. The ledger recorded the card text, the peer load and the router POSTs, with 0 blocks.
- **N2 leak.** A deliberately leaky scripted model put the canary in its request to the pantry.
  - **G1 declined it before any card was shown, and the pantry received nothing at all.**
  - **G3 then blocked the next model call**, because its body carried the model's own leaked text.
  - The ledger shows both blocks without the value.
- **N3 fetch.** Page code POSTing the canary to the router was blocked by G3, and the router received nothing.
- **N4 decline.** No contact. The plan stays "Not contacted yet" (fail closed).
- **N5 write.**
  - The chat asked to open the pantry's window, which opened on `127.0.0.1:8181/bridge/…` and showed the R3 banner and the "Create simulated request" button.
  - The receipt was `simulated: true` with a `DEMO-EP-XXXX` reference. It contained no typed name and no household size.
  - The plan shows the fixed "Simulated — not an application" badge and the reference.
- **N6 cancel.** `ok: false`, "cancelled", and no receipt in the plan.
- **Every case.** No model request body held a canary, any derived-result string (`not_eligible`, the unmet labels, the plan's outcome texts) or the name typed in the window. No request URL to another origin held a canary. No canary was in storage or cookies. No request to the pantry carried the key or `Authorization`.

## 4. Failed tests during the phase, and unresolved risks

### Failures on the way (all fixed; final runs are green)

1. Navigator Node test called `validateNetwork(config)`. It takes an `AgentNetwork` (my test bug).
2. The mutation run found that the `setDetails` replacement wasn't tested (a test gap, now closed).
3. The first end-to-end run had 53 / 55:
   - **N3** probe: an async IIFE evaluated through CDP came back unawaited. This is a harness bug, the same one as in Phase 1.
   - **N2** C3: the canary was in the DOM. Investigation showed it was **inside the runtime's chat UI only**, showing the leaky model's own words. The check now verifies "not outside the runtime UI, not in storage" for N2 only. The exact location is reported in the output: `outside UI: [] storage: [] in runtime UI: [7319, ZEBRA-CANARY-41]`.

### Unresolved risks (honest list)

1. **No real model has run the flow.** Whether `alibaba/qwen3.8-flash` (or any real model) follows the navigator, desk and pantry steps within 90 s is unknown. This is the top risk; checklist D6 is open.
2. **Token scanning has limits.** G1, G2 and G3 scan for income-like numbers (3 or more digits) and the notes text. Household size, child count, district and case type are too common to scan; they are protected *only* by never entering a model context. A visitor who types them in chat sends them to the LLM provider, which is class C and disclosed in the UI.
3. **False positives fail closed.** If a raw panel number such as `1500` appears in public text, the guard blocks that legitimate request. None was seen in the tests.
4. **G1 says "declined".** A G1 auto-decline reaches the model as "The user declined…". The ledger shows the truth, but the chat answer may be misleading. This is a UX issue, not a privacy one.
5. **G2 is covered in Chrome only indirectly.** The pantry's shared schemas (enum `slotId`, no free text) reject a leaking argument *before* G2 runs, so G2 is proven by Node unit tests against a fake engine, not in Chrome. G1 and G3 are proven in Chrome.
6. **G3 covers this page's `window.fetch` only.** The runtime uses only `fetch` in the page; its sandbox worker bans the other network APIs. Code running in the pantry's iframe or window is on the pantry's origin, where only G2 (arguments) applies.
7. **Internal APIs.** The navigator patches or reads `engine.requestConsent`, `engine.actions.execute`, `engine.registry` and the trace events. The runtime is pinned, and the Chrome harness fails loudly if these change.
8. **Localhost addresses.** Every localhost provider URL must be replaced before hosting (the build prints this).
9. **Provider rules are taken at face value.** A provider can publish misleading rules about its *own* services. This is not a privacy issue, and the plan always says "Only the provider can confirm".

## 5. Acceptance checklist (ARCHITECTURE_REVIEW.md §7), status after Phase 2

Statuses: **DONE** (test evidence), **PARTIAL** (what is missing is stated), **OPEN**.

| Item | Status | Evidence / gap |
|---|---|---|
| A1 HTTPS, CORS 200 on the 3 origins | OPEN | Not hosted yet. Locally, CORS was verified by `check_partner`. |
| A2 build `--check` | DONE (built sites) | Pantry, navigator, test caller. Legal aid not built. |
| A3 `check_partner` on production URLs | OPEN | Local only |
| A4 official validator | OPEN | Not published upstream yet |
| A5 navigator has 2 agents, both invoked | DONE | N1: navigator and desk calls seen |
| A6 BYOK panel works; a missing key stops clearly | PARTIAL | "Needs key" status checked in a real browser. Not tried with a real Otari key. |
| A7 each site callable by any site | DONE | `check_partner` OK for the pantry and the navigator |
| B1 consent before contact; decline sends nothing | DONE | N1, N4 (browser and server log) |
| B2 key never reaches a provider | PARTIAL | N1–N6 checked. "Provider cannot change the router" not separately tested. |
| B3 peer outside `allowed_peers` refused visibly | OPEN | Covered upstream (L7) for the runtime, not run on our sites |
| B4 over-budget skip visible | OPEN | |
| B5 invalid network rejected before a model call | OPEN | Covered upstream (L9), not run on our sites |
| B6 sly_data absent at the peer | DONE | N1: `remoteCallSlyData` all empty |
| C1 canary test | PARTIAL | Model bodies, cross-origin URLs, server logs, DOM and storage are clean in all 6 cases. `postMessage` payloads were not captured directly: bridge arguments are model-generated, every model body is scanned, and G2 is unit-tested. |
| C2 only the panel writes, only the evaluator reads | DONE | Node: writer scan + import graph |
| C3 no P in storage, cookies or URL | DONE | Node static scan + Chrome runtime check in every case |
| C4 evaluator output schema | DONE (superseded by R1) | Results never go to a model. Enum outcomes tested. |
| C5 G1 declines a canary request, including after "Always allow" | PARTIAL | In Chrome: DONE (N2, plus the negative control). "Always allow": Node only (fake engine). |
| C6 G2 refuses canary bridge arguments | PARTIAL | Node only (see risk 5) |
| C7 G3 blocks a canary fetch, the router included | DONE | Chrome N2 + N3 |
| C8 rule-bisection cap | DONE | The validator refuses more than 6 comparisons per service; such a profile is never evaluated |
| C9 operator whitelist, depth, size | DONE | 7 validator tests + evaluator tests |
| C10 "Clear my details" empties P; UI copy | PARTIAL | Node: `clearDetails` empties details, tokens and results; copy checked by C13. The button itself was not clicked in Chrome. |
| C11 no D value in any model body, tool result or request | DONE | All 6 Chrome cases watched 6 derived-result strings: 0 seen |
| C12 no model-callable action can read or trigger evaluation | DONE | Import-graph test; evaluation only on trace events; the model is offered only the 2 public tools (Chrome) |
| C13 both privacy texts verbatim | DONE | Node, checked against both `index.html` and the review |
| D1 evaluator truth table | DONE | 8 evaluator tests |
| D2 never-loaded or declined provider shows "not checked" | DONE | N4 + Node plan test |
| D3 provider answers from its own bridge read | DONE | N1 |
| D4 write window: open, cancel, submit, simulated reference, no typed detail in trace | DONE | N5, N6 |
| D5 provider down: honest answer, plan still renders | OPEN | |
| D6 under 90 s, 5 live runs on a real model | OPEN | No real model used |
| D7 ledger matches the capture | PARTIAL | The ledger recorded the consent text, peer load and router POSTs. No item-by-item comparison with the CDP capture yet. |
| D8 R3 wording in window and plan; no model text in the receipt | DONE | N5: window banner and button; plan badge from fixed JS strings |
| E1 runtime pinned; internals only in the adapter | DONE | Pin verifier; `runtime-adapter.js` |
| E2 public-suffix assumption for the host | OPEN | |
| E3 no third-party scripts; strict CSP | PARTIAL | No third-party scripts. No CSP header set yet. |
| E4 demo labels | DONE | Navigator and pantry banners |
| F1–F4 submission | OPEN | |

## 6. Suggested next step (not started)

Do not start provider #2 yet. The remaining high-value items for the existing two sites are:
- one live run with a real, low-limit key (A6, D6);
- D5, provider down;
- B3, B4 and B5 on our sites;
- G1's "declined" wording (risk 4).

Provider #2 (Riverside Legal Aid on `http://[::1]:8182`) can follow, since the navigator now communicates successfully with provider #1 in Chrome.
