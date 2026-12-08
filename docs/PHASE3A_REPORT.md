# Phase 3A report — specification compliance

8 December 2026, on the second laptop (Windows, Node 22.17.1, Chrome, RTX 4060).

**Scope:** Phase 3A only.
- **Not done:** no model was downloaded or run, no new provider was created, nothing was deployed, and nothing was committed or pushed.
- **Upstream untouched:** the pinned upstream runtime and all 429 vendored files are unchanged.
- **AI traffic:** every AI-model request went to a scripted test router with the fake key `sk-test-not-a-real-key`.

**Spec baseline:** MVP 0.2 (in force when the submission period opened) and MVP 0.3 (vendored) are normatively identical; see the Phase 3 audit. "§" references below apply to both.

## 1. The confirmation fix

### What the pinned runtime actually does (investigated before changing anything)

- **The confirmation gate is runtime-owned.** `actions.execute(plan, confirm)` (`runtime/actions.js`) builds an immutable payload from the validated plan (action, origin, effect, arguments) and runs **nothing** unless `confirm(payload)` returns true. Its default `confirm` is the runtime's own `reviewActions` dialog (`runtime/action-transport.js:37`), which a site may wrap. A decline returns `status: "cancelled"`.
- **The gate is used only for `irreversible` website actions.** `runtime/runner.js:375` passes the real confirm hook only when `effect === "irreversible"`. A `write` action gets `async () => true` and runs at once. The skill admits this conflicts with the spec (`skills/agentify-website/SKILL.md:211`).
- **Consequence:** no safe way exists to make a `write` action confirm without editing the pinned runtime. So the fix is to **give the model no `write` tools**. The remaining model actions are reads, or `irreversible` actions that go through the runtime gate.

### Changes

| Site | Before | After |
|---|---|---|
| Navigator | `add_provider_answer` (`write`): the model wrote provider answers into the plan, unconfirmed | **Removed.** The page captures each provider's answer itself, from the runtime's `agent_result` trace event of that provider's **own front agent** (named in its cached manifest). The model has no write authority on the page. |
| Pantry | `fill_request_form` (`write`): the model filled the page form, unconfirmed | **Removed from the model.** The form remains a human control on the page. The model's actions are now `get_pantry_state` (read) and `request_pickup` (irreversible, confirmed). |
| Pantry confirmation dialog | The site's wrapper of the runtime gate hid the exact call inside a collapsed "Technical details" | Always shows **"Runs on: \<origin\>"** and the **exact action and arguments** (from the runtime's payload, not from the model) before anything runs |
| Cross-site write (pantry's simulated pickup window) | Unchanged | Still confirmed twice: first a chat prompt the runtime shows before any window opens, then the visitor's confirm in the pantry's own window. Declining either produces no change. |

**Why this is not a fake confirmation.** Whether anything runs is decided by the runtime's own `actions.execute` gate, not by a page button. The negative control in §3 proves it: with `request_pickup` downgraded to `write`, no dialog appeared and the change happened anyway.

## 2. Other spec items addressed

- **Visible errors (§3.1, §5, §6).** *Correction from the review: in 3A, most of these were visible only after expanding a collapsed ledger group, and an over-budget skip wrongly said "Could not get an answer". Phase 3A.1 fixes both; see §8.* The adapter now shows every failed, skipped, declined or refused call in the ledger. Calls to a known provider also show on its plan card (with `role="alert"`). The text is the runtime's own:
  - `tool` span results starting `Error from`, `Skipped`, `The user declined`, or a JSON-wrapped partner skip;
  - `composition_skip` notes (cycle stopped);
  - `composition_limit` notes (budget).

  None of this depends on what the model says.
- **Redirects (§5: "a redirect to a different origin MUST be treated as a new destination").** The pinned runtime fetches peer files with the browser's default redirect-following. The R2c control **confirmed it follows a cross-origin redirect with no new consent.** The navigator's fetch guard now makes every request to another origin with `redirect: "manual"`, and **refuses** a redirect answer (logged as "Redirect guard"). It cannot ask fresh consent, because browsers hide the target of a cross-origin redirect from page code. So it fails closed instead; see §6.

## 3. Tests executed and actual results

| Command | Result | Evidence |
|---|---|---|
| `node --test "packages/doorstep-profile/*.test.mjs"` | **15/15** | `test-results/phase3a-check-all.txt` |
| Pantry Node tests | **20/20**. "The write tool changes the state" was replaced by "the model has no write tool; every model action is read or confirmed irreversible". | same |
| Navigator Node tests | **18/18**. 5 new tests: no write action; answers only from the provider's front agent; problems visible; redirect guard; cycle/budget/wrapped skips. | same |
| Official `build_network.mjs --check` (pantry, navigator, test caller) | OK, no warnings | same |
| Runtime checksum verification (3 copies) | 3 × 38 files match the pin | same |
| Chrome: Phase 1 cross-origin load | **35/35** | same |
| Chrome: Phase 2 navigator end to end | **55/55**. Two checks updated for the new design (one read-only tool; answer from the trace). The simulated pickup window, both submit and cancel, still passes. | `navigator-e2e-phase3a.txt` |
| **Chrome: Phase 3A compliance (new)** | **45 entries, corrected by the review to 44 assertions plus 1 informational control**. Superseded by the Phase 3A.1 run in §8: 65 assertions plus 6 informational. | `phase3a-compliance.txt` (3A), `phase3a1-compliance.txt` (3A.1) |
| Negative control: pantry `request_pickup` set to `write` | **9 checks fail as expected** (no dialog, change happened). File restored byte-exact (sha256 compared). | `phase3a-negative-control-write-effect.txt` |
| Upstream's own Node suite | 191 pass, 1 fail, 3 skipped. The failure is the Windows symlink-permission test (`EPERM`), unchanged from Phases 1 and 2 and environmental. | `phase3a-check-all.txt` |

`bash scripts/check-all.sh --with-chrome --with-upstream` runs all of the above. It exits 1 only because of that upstream symlink test.

## 4. Browser test evidence (Phase 3A harness, headless Chrome)

Each case also confirms that no AI-model request contained a private canary (`7319`, `ZEBRA-CANARY-41`) or any derived eligibility string.

| Case | Requirement | What the browser showed |
|---|---|---|
| W1 | Every model-callable write requires confirmation | Navigator page actions: `get_service_categories` (read). Pantry page actions: `get_pantry_state` (read), `request_pickup` (irreversible). No `write` anywhere. |
| W2 | Destination and exact arguments shown; declining has zero side effects | One dialog, showing "Runs on: http://127.0.0.1:8181" and `request_pickup on http://127.0.0.1:8181 (irreversible)` with `"slotId": "sat-am"`, `"householdSize": 2`. Decline gives the tool result `cancelled`. Saturday places 16 → 16, no request, receipt hidden. |
| W3 | Control: confirming works | Same dialog. Confirm: places 16 → 15, `DEMO-EP-` receipt shown. |
| W4 | Declining a cross-site write | The chat asked before opening the pantry window; declining opened no window, and no receipt reached the plan |
| E1 | Invalid network → visible error | `Error from tool 'eastside_pantry': … failed validation: Agent 'pantry_desk' references missing tool …`. No peer model call; the plan card shows the problem. |
| E2 | Cycle → visible error | Navigator → A → B. The runtime did not offer B a tool back to A (`composition_skip`), shown as "Stopped a loop: …eastside_pantry was already visited in this request". A ran once. |
| E3 | Over budget → visible error | A second call to the same provider in one message: "Skipped Eastside Community Pantry: that network was already consulted for this query…". The pantry ran once. |
| E4 | Denied origin → visible error | `Policy: 127.0.0.1:8185 is not in doorstep_navigator's allowed_peers; refusing to contact it.` The denied origin received **0** requests. |
| R1 | Peer cannot change the router | The peer's manifest named another router (`publisher_funded`) and its network named `evil-model`. That router received **0** requests; every peer call used the visitor's router, key and `gpt-5.2`. |
| R2 | Redirect to another origin | One card, for the redirecting origin, then the redirect was refused ("Redirect guard"). The redirect target received **0** requests. |
| R2c | Control (informational) | With the guard turned off, the bare pinned runtime **followed the redirect with no new consent card** (16 requests to the target, 1 card), which confirms the upstream gap the guard closes |

## 5. Security and integrity

- `vendor/agentic-web` has no changes against commit `7ea2946`; 429 files are on disk; zero files with CRLF line endings.
- All three runtime copies match `vendor/RUNTIME_SHA256SUMS.txt`.
- **No private details reached the model:** the canary and derived-result scan was clean in every case of every Chrome harness: 35 + 55 + 44 assertions in Phase 3A (plus 1 informational control). After Phase 3A.1 the compliance harness has 65 assertions plus 6 informational entries; see §8.3.
- **No real credentials were added:** the secrets scan of every changed or new file found none. The only key-like string is `sk-test-not-a-real-key`.
- **The simulated pickup still works:** Phase 2 N5 (submit) and N6 (cancel) pass, and W4 adds the declined prompt.
- **Saved outputs show a local path:** the new `test-results/phase3a-*.txt` files contain this laptop's local temp paths, which include the Windows username.

## 6. Requirements not implemented as literally stated, and remaining gaps

1. **A redirect cannot trigger fresh consent.** Page code cannot see where a cross-origin redirect leads (`opaqueredirect`), so it cannot show a card for the new destination. Doorstep refuses instead, which is stricter than asking. Real fresh consent would need a runtime change or a provider that publishes its final URL.
2. **The redirect guard covers page `fetch` only.** It does not cover:
   - the browser navigation that loads a provider's bridge frame or window;
   - requests made by code running on the provider's own origin inside those.
3. **Not all budgets were tested.** Only the per-network partner limit was exercised. Not run:
   - the 4-partner limit;
   - the 24 agent calls;
   - the 90-second limit;
   - the depth limit of 5;
   - the `COMPOSITION_CYCLE` error path, since the runtime stops cycles earlier, at tool-list time.
4. **Only one invalid-network form was tested**, a missing tool reference. Malformed JSON, a bad front agent and duplicate agents were not.
5. **The runtime still allows unconfirmed `write` actions in general.** We avoid them by design, and a Node test plus a browser test fail if one returns, but any future site must keep to this rule.
6. **Still open from the audit, for later phases:**
   - the ledger's "Every request this page sent" wording overclaims (Phase 3C);
   - G2, "Always allow" and "Clear my details" are not tested in the browser (3C);
   - provider-down and hanging handling (3D);
   - G1's "The user declined" wording (3D);
   - saved-key deletion and the trace-export key check;
   - HTTPS, headers and deployment (3F);
   - real-model runs (3B);
   - the forum question about `actions.json`.

## 7. Files changed

**Modified:**
- `sites/doorstep-navigator/`:
  - `site-actions.js` (write tool removed);
  - `doorstep_navigator.hocon` and its generated `.network.json` (no write step);
  - `agent-manifest.json` (`agentTools`);
  - `runtime-adapter.js` (answers, problems, redirect guard);
  - `site.js` (wiring);
  - `js/plan-inputs.js`, `js/plan-model.js`, `js/ledger.js` (answers and problems);
  - `styles.css`;
  - `tests/navigator.test.mjs`.
- `sites/eastside-pantry-agentified/`:
  - `site-actions.js` (`fill_request_form` removed);
  - `agent-manifest.json` and `eastside_pantry.hocon`, plus the generated `.network.json` (agent tools, sample query);
  - `site.js` (destination and exact call always shown);
  - `tests/agentified.test.mjs`.
- `tests/harness/navigator-e2e.mjs`: two expectations updated.
- `scripts/check-all.sh`: runs the new harness.
- `ARCHITECTURE_REVIEW.md`: revision 4 note.

**New:**
- `tests/harness/phase3a-compliance.mjs`;
- `docs/PHASE3A_REPORT.md`;
- `test-results/phase3a-check-all.txt`, `phase3a-compliance.txt`, `phase3a-negative-control-write-effect.txt`, `navigator-e2e-phase3a.txt`.

Nothing is committed.

---

## 8. Phase 3A.1: fixes from the code review (8 December 2026)

Scope: the eight follow-up items from the read-only review only.
- **Not done:** no model, no new provider, no deployment, no commit or push.
- **Untouched:** the pinned runtime and all 429 vendored files.

### 8.1 What was fixed

| Item | Problem found by the review | Fix | Evidence |
|---|---|---|---|
| **B1** | A redirect refusal was counted as "Blocked because they contained your details". | The ledger keeps two counters: **privacy blocks** (G1/G2/G3: a value from Your details) and **safety refusals** (redirects). The summary reads "Blocked because they contained your details: N. Refused for safety (redirects): M. Problems: K." | Rendered summary checked in R2 and A1; Node unit test; mutation caught |
| **B2** | Most errors were hidden inside a collapsed ledger group. | An always-open "Problems and refusals" list at the top of the ledger. An always-visible "Problems in this message" list above the plan cards, for problems not tied to one provider. The provider's own card for problems that are. | Rendered text checked for broken network, loop, unapproved site, redirect and AI-provider redirect |
| **B3** | A later skipped call overwrote an earlier answer ("Could not get an answer" above the answer). Problems were never cleared. | Problems and notes belong to one visitor message: a new message (the runtime's `run` span) clears them. A problem that arrives after the provider has answered in the same message becomes a **note** under the answer. | Rendered: over-budget shows the answer, no "Could not get an answer", and "Note: Skipped…"; Node test; mutation caught |
| **B4** | The redirect guard would break a visitor's AI provider address that redirects, with a misleading message. | Requests to the visitor's configured AI provider (the runtime's own `engine.top.llm.baseUrl`) are classified separately. They are **still refused**: no exemption, because following would send the key to an address the visitor didn't choose. The message says what to fix ("enter the provider's exact https address"). | A1: the address redirecting the chat call; the real router got 0 chat requests; rendered message checked |
| **B5** | Problems were detected from text prefixes, so a provider's wording could fake one. | Only runtime **metadata** is used: a tool span with `status: "error"`; a `remote network` or `linked network` span whose result is not the JSON object every partner answer is (declines, skips and missing links are runtime-written strings); the `composition_skip` note (cycle); the `composition_limit` note for agent budgets. | Node test: a provider answer starting with "Skipped… Error from…" is **not** a problem; mutation back to prefixes is caught |
| **B6** | Stale text and dead code | `README.md` and the architecture doc's §6.2/6.3 updated (history noted as superseded). Removed: the dead `exact.open` branch in the pantry's `site.js`, and the dead `add_provider_answer` branch in the Phase 2 harness. | grep |
| **B7** | One site was listed twice in the ledger (host vs origin). | Grouping by host | Node test |
| Tests | Count, rendered text, tool lists, declined result | See 8.3 | — |

### 8.2 Security investigation: provider frames and windows

**Question:** can provider frames and windows reach sites the visitor never approved, and can this be contained without modifying the pinned runtime?

| Path | Contained? | Browser evidence |
|---|---|---|
| **A provider's bridge frame load redirected to another site** | **Yes.** The navigator now declares `Content-Security-Policy: frame-src 'self' http://127.0.0.1:8181` (a meta tag in `index.html`, kept equal to the approved providers by a Node test). Chrome checks this on every redirect hop of a frame load. | **F1:** the unapproved site received **0** requests. **F1c (control, policy removed):** it received **1**. |
| **A provider window (pop-up) redirected to another site** | **No.** `frame-src` doesn't govern a new top-level window, and the window's own policy is the provider's. | **W5 (informational):** the unapproved site received **2** requests. |
| **Code on the provider's own origin, inside its frame or window, contacting other sites** | **No.** That code runs under the provider's origin and policy; the navigator's guards (G3, the redirect guard, `frame-src`) don't apply inside it. | **P1 (informational):** a beacon from the provider's bridge code reached the unapproved site (**1** request). |

**Residual risk.** A provider, or anything it embeds or redirects to from its own window or code, can make the visitor's browser contact third parties. Those third parties learn the visitor's IP address and browser, and the timing.
- **What does not leak:** private details. The model never has them, G2 checks every argument sent to a provider, and the provider window receives only what the visitor types there.
- **Status:** this residual is **not fixed**, and I don't claim it is.

**Alternatives for the residual:**
1. An upstream runtime change: give bridge frames a restrictive `csp` attribute (CSP Embedded Enforcement) or a tighter `sandbox`, and open windows through a navigator-owned page that checks the destination.
2. A requirement on providers: publish their own strict policy on `bridge/` and the window page (for Doorstep's own pantry, in hosting headers at deployment).
3. A trust list: only providers listed in Doorstep's directory after review.
4. Disclose it in the UI (already partly done: "plus ordinary web traffic such as your IP address").

### 8.3 Tests (all re-run on 8 December 2026)

| Command | Result | Evidence |
|---|---|---|
| `node --test "packages/doorstep-profile/*.test.mjs"` | 15/15 | `test-results/phase3a1-check-all.txt` |
| Pantry Node tests | 20/20 | same |
| Navigator Node tests | **22/22** (6 new: B5 metadata and anti-spoofing; cycle mapping and budget de-duplication; B3 message clearing and notes; B1/B7 ledger; B4 AI-provider redirect; frame policy matching providers) | same |
| Build checks (3 sites), runtime pins (3 copies), package and profile sync | all OK | same |
| Chrome: Phase 1 cross-origin load | 35/35 | same |
| Chrome: Phase 2 navigator end to end | 55/55 (the dead harness branch was removed; the frame policy is in place) | same |
| **Chrome: Phase 3A + 3A.1 compliance** | **65 assertions passed, 0 failed, 6 informational (not counted)** | `test-results/phase3a1-compliance.txt` |
| Upstream's own Node suite | 191 pass, 1 fail, 3 skipped. The failure is the Windows symlink permission (`EPERM`), environmental, unchanged. | `phase3a1-check-all.txt` |
| Mutation checks (throwaway copies) | B5 back to prefix matching, B3 overwriting, B1 counting redirects as privacy blocks: **all caught** | session log |

**New assertions in the Chrome harness:**
- **Rendered text, not internal state:**
  - broken network: on the plan card and in the always-open list;
  - loop: in the always-open list;
  - over budget: the answer is kept, there is no "Could not get an answer", and a note is shown;
  - unapproved site: in the plan's problem list;
  - redirect: the summary counts it as a safety refusal, and it appears in the plan's problem list;
  - AI-provider redirect: its own message, and exactly one safety refusal.
- **The tool list actually sent to the model, from the router's records of each request:**
  - pantry page: `website_get_pantry_state` and `website_request_pickup`;
  - navigator's agents: `website_get_service_categories` only;
  - pantry as a partner: `website_get_pantry_state` and `website_request_pantry_pickup`.
- **The declined pickup** never reports `succeeded` and returns no `DEMO-EP-` reference.

**The 6 informational entries** (reported, not counted):
- the upstream "unknown" status for a declined window prompt;
- the upstream consent card shown before the policy refusal;
- the R2c redirect control;
- the F1c frame control;
- the W5 window residual;
- the P1 in-frame residual.

**One correction made during 3A.1:** the first A1 run showed two refusals. One came from my test server, which redirected the runtime's boot-time `GET /agent-manifest.json` check on the router address; a real AI provider answers 404. The test server now answers 404, and the assertion requires exactly one refusal.

### 8.4 Upstream limitations (documented, not hidden; the pinned runtime is unchanged)

1. **The consent card appears before an unapproved-site refusal.**
   - `runtime/runner.js` asks for consent first, then `_assertAllowedPeer` refuses (E4: 1 card shown for an unapproved site).
   - Nothing is sent, but the visitor is asked to approve a contact that can never happen.
   - Doorstep then shows the refusal on the page.
2. **A declined open-window prompt is reported as `unknown`.**
   - The pinned runtime turns the cancelled prompt into a thrown error, so the receipt is `status: "unknown"` with "Action window cancelled; action not started."
   - The spec reserves "unknown" for writes that may have begun. Doorstep's tests check it is never `succeeded`.
3. **Redirects in provider frames and windows.** See 8.2. The runtime itself follows cross-origin redirects with no new consent: R2c, 3 requests reached the redirect target with 1 card.

### 8.5 Remaining gaps after 3A.1

- **Not contained:** provider windows and provider-origin code (8.2).
- **Untested runtime limits:** the 4-partner limit, 24 agent calls, the 90-second limit, depth 5, and the runtime's own loop error path.
- **Untested broken-network forms:** malformed JSON, a bad front agent, duplicate agents.
- **Untested privacy paths:** "Always allow", G2 and "Clear my details" in the browser (Phase 3C).
- **Ledger wording:** "Every request this page sent" still overclaims, because frame, window and provider-code requests aren't in the ledger (Phase 3C).
- **Provider down or hanging** (Phase 3D).
- **G1 wording:** a G1 block still reaches the model as "The user declined…". The page now also shows the real reason in the ledger (Phase 3D).
- **The frame policy uses local addresses:** it lists `http://127.0.0.1:8181` and must change with the provider addresses at deployment (Phase 3F). The Node test keeps it equal to `providers.js`.
- **AI-provider redirects before boot:** a redirect from the AI provider address during boot (before the engine exists) is refused with the generic message, not the AI-provider one.
- **Still on a scripted model:** a real model's behaviour is untested (Phase 3B).

### 8.6 Files changed in 3A.1

**Modified:**
- `sites/doorstep-navigator/`:
  - `runtime-adapter.js` (B4, B5, message hook);
  - `site.js` (wiring, AI-provider address);
  - `index.html` (frame policy);
  - `js/plan-inputs.js` (B3);
  - `js/plan-model.js` (B2);
  - `js/ledger.js` (B1, B2, B7);
  - `js/providers.js` (`providerByUrl`);
  - `styles.css`;
  - `tests/navigator.test.mjs`.
- `sites/eastside-pantry-agentified/site.js` (dead branch removed).
- `tests/harness/phase3a-compliance.mjs` (new cases and assertions, honest count).
- `tests/harness/navigator-e2e.mjs` (dead branch removed).
- `README.md`, `ARCHITECTURE_REVIEW.md`, and this report.

**New evidence:** `test-results/phase3a1-compliance.txt`, `test-results/phase3a1-check-all.txt`.
