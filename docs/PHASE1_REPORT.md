# Phase 1 report

Phase 1 covered six steps: inspect the official repo, pin the runtime, run Marrow Point, document the structure, set up baseline tests, and build one provider and validate that it loads independently.

Dates: 2–3 December 2026. Every number below comes from a saved run in `test-results/`. Nothing here used a real LLM. All model traffic went to the upstream scripted `MockRouter` with the fake key `sk-test-not-a-real-key`.

## 1. Pin

| Item | Result |
|---|---|
| Upstream `HEAD` on 2 Dec 2026 (`git ls-remote`) | `f8a47134ed2ad99158bd6e0f0b864e541b8f709e` |
| Vendored to `vendor/agentic-web/` | 429 files |
| Byte check: every file's git blob hash against the upstream tree | **429 / 429 match** |
| Runtime checksums | 38 files in `vendor/RUNTIME_SHA256SUMS.txt` |
| `scripts/verify-runtime-pin.mjs` on the pantry, the test caller and upstream's own guesthouse example | all OK |
| Negative test (one file changed, one deleted, one added) | all 3 detected, exit 1 |

**Finding: Windows line endings broke the pin.** The first vendored copy was made with this machine's `core.autocrlf=true`, so every file got CRLF. That alone caused **5 false upstream test failures**, because fixtures are matched with `"\n"`. It also changes the runtime's bytes. Re-vendoring with `core.autocrlf=false` fixed it.

**Action:** every deploy must publish LF files. The pin verifier catches CRLF in a runtime copy.

## 2. Upstream baseline (`test-results/upstream-node-tests.txt`)

`node --test "tests/**/*.test.mjs"` in `vendor/agentic-web`: **195 tests: 190 pass, 1 fail, 4 skipped.**

- **Fail:** `paths outside the site folder are refused`, with `EPERM: operation not permitted, symlink`.
  - The test creates a symlink, which Windows allows only with Developer Mode or admin rights.
  - This is environmental and not an upstream defect. Not re-run with symlink rights.
- **Skipped:**
  - 3 skips are by design: L11 cases that need a real browser or a partner that shares nothing.
  - 1 skip needs `CHROME`. Re-run with `CHROME` set: **1 / 1 pass**.

## 3. Marrow Point, run locally (`test-results/marrow-point-chrome-check.txt`)

`tests/linking/chrome/run_linking_check.mjs`, the upstream harness: three real `serve_site.mjs` servers, headless Chrome 9782, and the scripted router.

- **39 passed, 0 failed, 0 skipped.**
- Coverage:
  - C1–C4: consent, partner load, model choice, decline sends nothing.
  - C5/C6: each site's own page and bridge page.
  - C9: a partner bridge read runs on the partner's origin.
  - C10/C11: a partner write in the partner's own window, confirmed and cancelled.

## 4. Provider #1: Eastside Community Pantry (demo)

**Built in the skill's order:**
1. A plain static site, `sites/eastside-pantry/`.
2. A copy of it.
3. The pinned runtime, copied unchanged into the copy.
4. Site actions, the bridge, the network and the manifest, in `sites/eastside-pantry-agentified/`.

**What the pantry publishes:**

| Item | What it is |
|---|---|
| Network `eastside_pantry` | 1 agent, `pantry_desk` (3,475 instruction characters) |
| Page actions | `get_pantry_state` (read), `fill_request_form` (write), `request_pickup` (irreversible; simulated) |
| Bridge read | `get_pantry_state`, `callerOrigins: ["*"]`. Public facts only; no visitor's form or request. |
| Bridge write | `request_pantry_pickup`, `callerOrigins: ["http://localhost:8180"]` (navigator only), `confirmsInWindow` |
| Manifest | `"x-doorstep"`, profile v0.1: 3 services, rules as JSON Logic. Generated from the same data the page shows, and validated before writing. |
| R3 wording | Page form button "Create simulated request"; receipt badge "Simulated — not an application"; `DEMO-EP-XXXX` references; `simulated: true`. The write window has the fixed banner text from ARCHITECTURE_REVIEW 6.4. |

### Results

| Check | Result | Evidence |
|---|---|---|
| Plain site in a real browser (manual script in the browser pane) | 3 services render; the full Thursday slot is not offered; a request lowers places 6 → 5; the receipt shows the simulation badge | session log |
| Profile validator unit tests | **7 / 7** (operator and field whitelists, the clause cap that guards against income bisection, depth, size, labels, version) | `check-phase1.txt` |
| `x-doorstep` in sync and valid (`sync-doorstep-profile.mjs --check`) | OK | `check-phase1.txt` |
| Official `build_network.mjs` | OK, no `WARNING`/`ERROR`. `--check` exit 0. | `check-phase1.txt` |
| Pantry Node tests (skill template filled in, plus 3 Doorstep tests) | **20 / 20**. One model call sends 5,524 + 2,951 characters, under the 16,000 budget. | `eastside-pantry-node-tests.txt` |
| Mutation check of the new tests (throwaway copy) | 3 / 3 mutations caught: button text, write shared with `"*"`, published rule drifting from the page | session log |
| Official `check_partner.mjs`, from `http://localhost:8180` | **OK**. 7 public files read with CORS; the bridge loads. | `pantry-check-partner-from-navigator-origin.txt` |
| `check_partner.mjs`, any caller | **OK** | `pantry-check-partner-any-caller.txt` |
| `check_partner.mjs` with a wrong network name | **Refused**, exit 1: "a caller never runs another one" | `pantry-check-partner-wrong-name.txt` |
| Pantry page in a real browser, no key | "3 website actions connected"; assistant asks for a key; page works; **0 console errors** | session log |

### Independent network loading in headless Chrome (`test-results/pantry-chrome-cross-origin-load.txt`)

`tests/harness/provider-load-check.mjs` reuses the upstream `ChromeLauncher`, `CdpClient`, `MockRouter` and `LinkCallRun`. The caller is the upstream caller fixture, retargeted at the pantry and served on `localhost:8180`. The pantry is served on `127.0.0.1:8181`.

**35 passed, 0 failed, in 3 consecutive runs.**

**P1 — Allow:**
- One consent card, showing the label, host and full request.
- No request reached the pantry before the card was shown (browser view). The pantry's server logged nothing before the visitor answered.
- The pantry served its manifest, network, `links.json`, `bridge/action-bridge.html` and `bridge/bridge-actions.js`, and **none** of its page scripts.
- No request to the pantry carried `Authorization` or the key.
- Every model call, the pantry's agent included, went to the visitor's router, with the visitor's key and model (`gpt-5.2`).
- The pantry's agent was offered exactly its two bridge-shared tools. Its page-only tools were not offered.
- The bridge read ran on the pantry's origin and returned 3 services and 4 slots, with no visitor-specific data.
- The caller's answer carried the pantry's answer.
- **F8 is now verified in a real browser.** After the consented load, `engine.registry.get("http://127.0.0.1:8181","eastside_pantry").manifest["x-doorstep"]` returns the 3 services (profile 0.1). The architecture relied on this internal API; it is no longer only an assumption.

**P2 — Decline:**
- One card.
- **Zero** requests reached the pantry (browser view and the server log).
- Nothing was cached for the pantry (fail closed).

**My own harness bugs on the way.** The first run had 24 passed and 10 failed, all from driver bugs:
- an evaluate-result parsing error that aborted the turn early;
- counting CORS preflights as model calls;
- one check that could never fail. I rewrote it to use the router's real `keyOk` flag.

The second run had 4 failures:
- One timing check compared against the driver's "answered" timestamp. The driver stamps it after its click returns over CDP, so it lands about 1 ms *after* the browser's first fetch. It now uses the card-shown time, and the server-side check and the decline case cover the rest.
- The other three were one F8 inspection script whose result was never awaited.

Fixed, then 3 clean runs.

## 5. Acceptance checklist status (ARCHITECTURE_REVIEW.md §7)

These are the items Phase 1 can address. Everything else is not started.

| Item | Status |
|---|---|
| A2 build `--check` | **Done** for the pantry and the test caller. The navigator and legal aid are not built yet. |
| A3 `check_partner` against **production** URLs | Local only. Not hosted yet. |
| A7 each provider callable by any site | **Done** locally (`check_partner` without `--origin`) |
| A1 HTTPS, A4 official validator, A5, A6 | Not started. The validator is not published upstream yet. |
| B1 consent before contact; decline sends nothing | **Done** for the pantry (P1, P2) |
| B2 key never reaches the provider | **Done** (P1). "Provider cannot change the router" is not tested separately yet. |
| B6 sly_data absent at the peer | Not checked yet. Planned in Phase 2 via the `remote_call` trace. |
| C1–C13 privacy invariants | Not started. They need the navigator, the evaluator and the guards. |
| D3 provider answers from its own bridge read | **Done** (P1) |
| D4 / D8 simulated intake | **Partly done.** Page path tested (Node). Window code written (banner, button, `simulated:true`, fixed note), but **not yet driven in a browser**. The test caller never calls the write. |
| E1 runtime pinned, verifier present | **Done.** `runtime-adapter.js` comes with the navigator. |
| E4 demo labels on the page | **Done** for the pantry |
| F (submission) | Not started |

## 6. Not verified, or deliberately out of Phase 1

- **No real LLM run.** Behaviour of the real model (`alibaba/qwen3.8-flash`) is unknown. That is the top risk in the review (§8.1).
- **No HTTPS or production hosting.** CORS and framing headers on a real host are unverified, and so is the public-suffix assumption (F21).
- **The pantry's shared write window has not been exercised in a browser.** That needs a caller that asks for a pickup and clicks Open; it is planned with the navigator.
- **The plain site** was checked by a script in the browser pane, not by an automated test.
- **The two-agent question** (Discussion #127) is still unanswered upstream. The pantry, as a provider, has 1 agent, like the upstream examples. The navigator will have 2.

## 7. Next (Phase 2, when authorized)

1. Evaluator in `packages/doorstep-profile/`, with truth-table tests (D1).
2. Navigator skeleton on `localhost:8180`: details panel in module memory, `runtime-adapter.js` (F8 read, G1/G2/G3 guards), evaluation on the trace `remote_fetch` end event (R1), deterministic plan render, ledger.
3. Canary test (C1, C11) on the Phase 1 Chrome harness.
4. Drive the pantry's simulated write window end to end (D4, D8).
