# Doorstep — Final Adversarial Architecture Review

2 December 2026. This document supersedes sections C, E, F, I and J of `PROBLEM_SELECTION.md` wherever they conflict.

**Revision 2 (accepted changes, 2 Dec 2026).** These override anything below that conflicts with them.
- **R1 — eligibility results never reach any model.**
  - Outcomes (class D) stay in local module memory.
  - Evaluation is triggered by page code when the runtime finishes a consented peer load (trace `remote_fetch` end event). It is no longer a model tool call.
  - The plan is rendered by deterministic JavaScript with fixed explanation templates.
  - The model never sees eligible / maybe / not results, so prompt injection cannot make it repeat them to a peer.
- **R2 — privacy wording.** It distinguishes the eligibility panel (stays in the browser) from chat messages (sent to the visitor's chosen LLM provider). See 1.2.
- **R3 — simulated intake receipts.** Every intake receipt is labelled a simulated demo reference, never an application. See 6.4.

**Revision 3 (Phase 2 implementation, 3 Dec 2026).** Changes found necessary while building. Details and test evidence are in `docs/PHASE2_REPORT.md` §2.
- **P2-1 — the shared write takes no household data.** The pantry's shared write `request_pantry_pickup` now takes **only `slotId`**. The visitor types their household size in the pantry's own window. The receipt returned to the caller names the slot only.
  - Reason: under R1 the model never sees the details panel, so it could only learn household size from chat (class C).
- **P2-2 — evaluation trigger.** Evaluation runs on the trace's `remote_fetch` end event **or** its `remote_call` start event. A peer that is already cached produces no new fetch on later turns.
- **P2-3 — own evaluator.** The evaluator is a small whitelisted interpreter written for Doorstep (`packages/doorstep-profile/evaluate.js`), not the `json-logic-js` library named in §I. It implements only the validator's operators and has no dependency.
- **P2-4 — package copied into the site.** A static site cannot serve files outside its own folder, so `scripts/sync-doorstep-package.mjs` copies the package into `sites/doorstep-navigator/js/doorstep-profile/`, and `--check` verifies the copy.
- **P2-5 — the runtime never reads page forms.** The details form carries `data-nsdeploy-ignore`, and the navigator manifest must never set `actions.hostPage`, `pages` or `catalog`. A test enforces both.
- **P2-6 — model text is shown on screen.** The runtime's chat UI displays what the model wrote. A model cannot know panel values (1.3), but anything the visitor types in chat (class C) appears there and goes to the LLM provider. The R2 wording already says so.

**Revision 4 (Phase 3A, 8 Dec 2026).** Details and test evidence are in `docs/PHASE3A_REPORT.md`.
- **P3A-1 — no model-callable `write` actions.** The pinned runtime confirms only `irreversible` actions (`runner.js:375`). So the navigator's `add_provider_answer` and the pantry's `fill_request_form` were removed from the model.
  - Provider answers now come from the runtime's `agent_result` trace events of the provider's front agent.
  - Confirmation dialogs always show the destination and the exact arguments.
- **P3A-2 — visible errors.** Failed, skipped, declined or refused calls, cycle stops and budget limits appear in the ledger and on the plan card, from the runtime's trace.
- **P3A-3 — redirects refused.** Requests to other origins don't follow redirects; a redirect is refused (fail closed). The pinned runtime itself follows them with no new consent.

**Revision 5 (Phase 3A.1, 8 Dec 2026).** Details and evidence are in `docs/PHASE3A_REPORT.md` §8.
- **P3A1-1 — problems from metadata only.** A call counts as failed only from runtime metadata: span status, the result shape of a network tool, and the `composition_skip`/`composition_limit` notes. Never from provider wording.
- **P3A1-2 — per-message problems.** Problems are cleared when a new message starts. A failure after a successful answer becomes a note and never replaces the answer.
- **P3A1-3 — two separate ledger counts.** Privacy blocks (G1/G2/G3) and safety refusals (redirects) are counted apart. Problems are always visible, in the ledger and in the plan.
- **P3A1-4 — AI-provider redirects classified, not exempted.** Requests to the visitor's configured AI provider get their own refusal message. There is no redirect exemption.
- **P3A1-5 — frame policy on the navigator.** `frame-src` covers only this site and the approved providers, so a redirected provider frame can't reach an unapproved site (proven in Chrome, F1 vs F1c).
- **Not contained (residual risk):** provider windows and code running on the provider's own origin. Alternatives are listed in the report.

**Basis.** Every runtime claim below was checked against `cognizant-ai-labs/agentic-web` at commit `f8a4713` (1 Dec 2026). That commit's runtime is a copy of nsdeploy `53a787c`. File and line references point at `skills/agentify-website/runtime/` unless stated.

**Labels.**
- **[VERIFIED]** read in the code or in an official document.
- **[INTERNAL API]** works in the code, but is not a documented extension point.
- **[ASSUMPTION]** not tested yet.
- **[CHANGED]** the earlier proposal was wrong here, and this is the correction.

---

## Executive summary — what changed and why

The review found **four defects in the earlier proposal**. Each one would have broken the privacy claim or the spec.

| # | Earlier proposal | Defect | Correction |
|---|---|---|---|
| D1 | Collect the household profile in a CRUSE chat form | **[VERIFIED]** CRUSE form values "arrive as CRUSE interaction data on the next turn" (`runner.js:520`), which means **the model, and so the LLM provider, receives them**. | The profile is collected in a plain HTML panel outside the runtime. It is held in module memory and never enters any model context. |
| D2 | Keep the profile in "page state / sly_data" | **[VERIFIED]** sly_data is never given to website actions; `dispatchToolCall` passes only the model's `args` (`runner.js:366-379`). sly_data reaches coded tools, MCP headers and peers (filtered), so it is the wrong container. | The profile lives only in a closure inside one local module. sly_data is not used. |
| D3 | The navigator's code fetches each provider's `service-profile.json` | That fetch would contact a third-party origin **outside the runtime's consent mechanism**. That breaks spec §3.2(4) and §5 ("consent before contact"). | Put the eligibility profile **inside the provider's `agent-manifest.json`**. Extra fields are allowed (maintainer answer, Discussion #54). The runtime fetches that manifest itself, after the consent card. The navigator then reads it from the runtime's cache of loaded peers. **No extra contact and no extra card.** |
| D4 | An egress check in the consent UI (`onConsent`) | **[VERIFIED]** "Always allow" returns before `onConsent` runs (`engine.js:147`), so a UI-level guard can be bypassed. | Wrap `engine.requestConsent` itself. ctx calls it dynamically (`engine.js:385`), so every hop goes through the wrapper, including peer-to-peer and MCP hops. |

The scope also shrinks:
- **from 4–5 origins to 3**;
- **live server-backed capacity, the publisher-funded router, discovery and MCP move to expansion**.

---

## 1. PRIVACY — what reaches whom, and how it is proven

### 1.1 Who can see anything

There are six possible observers:
1. the browser tab itself (navigator origin);
2. the **LLM provider** (the router the visitor chose, e.g. hosted Otari);
3. each **provider publisher's origin** (its static host, its bridge code, any server it calls);
4. the **navigator publisher's host** (static; no server in the MVP);
5. the network path (HTTPS);
6. the user's device.

The spec's own boundary matters here. A peer's *agent network* runs **inside the caller's tab, on the caller's router** (§3.2(2); `engine.js` `_makeCtx`). So "the provider's agent saw X" means **the LLM provider saw X**. The provider *publisher* sees X only if:
- it reaches the provider's bridge code as action arguments;
- it reaches the provider's own MCP server, which needs **no** extra card for a same-origin call (`linking.md`, "How a call works"); or
- the visitor types it into the provider's intake window.

### 1.2 Data classes and allowed destinations

| Class | Examples | Tab | LLM provider | Provider publisher | Enforcement |
|---|---|---|---|---|---|
| **P — private raw** | Monthly income amount, household members and ages, flags (DV, immigration, disability), free-text notes typed in the panel | Yes | **Never** | **Never** | Structural (it is never in any model context) + egress guards + canary tests |
| **D — derived** | Per provider and per service: `eligible` / `maybe` / `not_eligible`, plus unmet-requirement labels from a fixed vocabulary (e.g. `needs_document:shutoff_notice`) | Yes (module memory only) | **Never** (R1) | **Never** (R1) | Not returned by any tool. Rendered by deterministic JS. Canary test covers D too. |
| **R — outbound request** | Need category, date window, at most 140 characters (e.g. "Pickup slots Tue–Thu this week?") | Yes | Yes | **Yes** (consent card shows it first) | Consent card + egress guard |
| **C — chat text** | Anything the user types into the chat box | Yes | **Yes** | Only if the model copies it into a request | UI warning + egress guard (best effort) |
| **M — network metadata** | IP address, User-Agent, `Origin: <navigator>` header, timing of manifest, network and bridge loads | — | Router sees its own | **Yes**, on every consented load | Unavoidable on the web. Disclosed in the UI and the README |
| **I — intake details** | Name and phone typed in the provider's own window | Provider window | No | **Yes**, intentionally | User types them on the provider's origin. The chat gets only a reference (`linking.md`, "Share writes") |

**The claim Doorstep will make, word for word** (R2).

It is shown twice: above the eligibility panel, and as a persistent line under the chat box.

> **Your details panel stays on this device.** What you enter in "Your details" (income, household, situation notes) and the eligibility results it produces are kept only in this browser tab. They are not sent to the AI model or to any service provider, and they disappear when you close the tab or press "Clear my details".
>
> **Chat messages are not private in the same way.** Anything you type in the chat box is sent to the AI provider you selected in ⚙ AI model settings (for example Otari or OpenRouter) so the assistant can reply. Don't type income, names or personal circumstances in the chat. Use the details panel instead.
>
> **What providers see.** Each provider receives only the short question shown on its approval card, plus ordinary web traffic such as your IP address. A provider sees your name or contact details only if you type them into that provider's own form.

Under the chat input, the short version is:

> "Chat messages go to your selected AI provider. Your details panel never leaves this device."

Doorstep will **not** claim anonymity from providers, and will not claim that the LLM provider sees nothing.

### 1.3 Why class P cannot reach the model: the structural argument

1. P is written only by the `situation-panel.js` form handler, into a module-private `const profile = new Map()`. It is not stored in `localStorage`, `sessionStorage`, IndexedDB, cookies, the URL, sly_data or the DOM after submit. Inputs are cleared to masked summaries ("Income: entered ✓").
2. Exactly one function reads P: `evaluate(serviceProfile, profile)` in `eligibility.js`.
3. **(R1)** No action the model can call returns P or D.
   - Evaluation runs in page code on the runtime's `remote_fetch` end event.
   - Results go to a module-private `results` map.
   - The plan is rendered from `results` by `plan-render.js` with fixed text templates.
   - Tools the model can call return only public facts (service categories) or a fixed acknowledgement ("Added to the plan the visitor sees.").
4. No action takes P as input, and no action echoes its arguments.
5. The runtime gives the model only: system instructions, chat history, tool schemas, tool results and peer answers (`runner.js:563-606`). None of these can contain P, given points 1–4.

The model cannot leak what it never received. That covers both the LLM provider (2) and every downstream request (R) the model writes.

### 1.4 Defence in depth: runtime guards (all in the site's own code; the runtime copy is not edited)

- **G1 — consent wrapper.**
  - Wraps `engine.requestConsent` (`engine.js:385`, dynamic `self.requestConsent`).
  - Scans `info.requestText` before *every* third-party contact, including "Always allow" origins, peer-of-peer hops and MCP calls.
  - Auto-declines and logs if the text contains a P token or is over 140 characters.
  - A declined call returns "The user declined…" to the model, which then rephrases or continues.
- **G2 — remote-action wrapper.**
  - Wraps `engine.actions.execute` for entries whose `base` is not the navigator's.
  - Scans the arguments of provider bridge actions (bridge args go by postMessage, not fetch, so G3 cannot see them).
  - Refuses on a P-token match. **[INTERNAL API]**
- **G3 — fetch guard.**
  - Wraps `window.fetch` on the navigator page.
  - Blocks any request body to any origin, the LLM router included, that contains a P token.
  - Last-resort guard against a coding mistake in 1.3.
- **P tokens:**
  - every numeric P value with 3 or more digits;
  - every free-text P substring of 4 or more characters;
  - every enumerated sensitive flag name the user set.
  - **Limit:** small numbers such as household size "3" or a child's age "7" are too common to scan without false positives. They are protected only by the structural argument in 1.3. That is stated in the README.

### 1.5 Attacks considered

| Attack | Mitigation | Residual |
|---|---|---|
| A malicious provider publishes many fine-grained rules ("income < 1000", "< 1100", …) to bisect the user's income through the D outputs | **R1:** D never reaches any model, so the injection path from D to a peer is closed. The evaluator still caps each provider at 8 services × 6 clauses, gives one outcome per service, and reads only whitelisted fields. The cap limits what the *page* displays. | The user sees D on screen and could retype it into chat (class C). Covered by the UI warning. |
| Prompt injection makes the model restate eligibility results to a peer | **R1:** the model has no eligibility results to restate. | None, for D. |
| A provider's network instructions tell the navigator's model to "ask the user for their income and include it" | The model doesn't hold P. The partner rules from the template tell the agent never to show partner forms. G1/G2 block P tokens if the user types them. | The user might volunteer data in chat (class C). Mitigated by the UI warning. |
| Prompt injection through the provider's answer text | Spec §5 already treats peer text as untrusted. Eligibility comes **only** from the evaluator, never from provider prose. | The model may relay misleading provider prose. It is shown as "Provider says…", attributed. |
| JSON Logic rule as a code-execution vector | Use `json-logic-js` with **no custom operations**. Reject `method`, plus any operator outside a whitelist (`and or ! == != < <= > >= in var missing if`). Enforce depth ≤ 6 and size ≤ 8 KB. Rules are data and never `eval`'d. | None known. |
| Model provider logging | Disclosed. The user chooses the router (BYOK). | The LLM provider sees D, R and C. |
| Provider learns the visitor's IP | Disclosed (class M). | Inherent to browser fetches. Same as visiting the provider's website. |

### 1.6 Proof by test (acceptance criteria, section 6)

- **Canary test.** Enter sentinels: income `7319`, note `ZEBRA-CANARY-41`, flag `dv_safety`. Run the full scripted flow against a **mock LLM router** that records every request body (pattern: repo `tests/linking/chrome/mock_router.mjs`). Capture all network traffic through the CDP harness (`tests/linking/chrome/cdp_client.mjs`) and all `postMessage` payloads. Assert that no sentinel appears anywhere outside the navigator tab.
- **Negative tests.**
  - Inject a sentinel into the model's planned request, using a scripted model that tries to leak it. Assert G1 declines.
  - Same for a bridge argument: assert G2 refuses.
  - Same for an LLM request body: assert G3 blocks.

---

## 2. COMPETITION — Second Helping and Harborlight

**What was read.**
- Second Helping: its live `agent-manifest.json`, `second_helping.network.json` and `site-actions.js`, all fetched 2 Dec 2026.
- Harborlight Library of Things: its main site (`harborlight-2nu.pages.dev`) **could not be reached** from this machine (TLS failure in both curl and the browser). The comparison uses its public listing plus the live manifest of its sister site, Harborlight Repair Café.

| Dimension | Second Helping | Harborlight (Library + Repair Café) | Doorstep |
|---|---|---|---|
| Who asks | An organisation: food bank, shelter, community fridge | An individual borrowing an item or booking a repair | An individual in hardship, or a navigator acting for them |
| What the caller sends to providers | **Its need**: people count, diet, allergens, pickup time. Low sensitivity, org-level. [VERIFIED] (its instructions: "Use the need's diet, allergens and time; never names") | The item or repair asked about | **Only the category and time window.** No attribute of the person is sent. |
| What is computed in the caller's code | Whether each **provider's offer** matches **that provider's public surplus feed**: supply verification (`plan_pickups`) [VERIFIED] | Booking validity and version check | Whether the **person's private attributes** satisfy **each provider's published rules**: eligibility |
| Threat model | Providers (or the model) may over-promise supply | Ordinary booking integrity | Providers, the model and the LLM provider must **not learn the person's circumstances** |
| Who is protected | The requester, from bad data | Neither, specifically | **The requester's privacy**, with a testable invariant |
| Shared code pattern | Caller code checks provider-published JSON | — | **Same family** as Second Helping |

**What is fundamentally different** (data flow, not journey). Second Helping evaluates `f(provider_claim, provider_feed)`. Both inputs belong to the provider, and the requester's need is sent out freely.

Doorstep evaluates `f(private_attributes, provider_rules)`. One input is sensitive and stays **outside every model context**, and the result is reduced to an enum before any model sees it. That isolation of inputs, and the guarantee in 1.2, is the architectural difference. Harborlight has neither eligibility nor sensitive attributes.

**Weakness to state honestly in the submission:** Second Helping already shows the pattern "caller code checks provider-published JSON". A judge may see Doorstep as that pattern applied to eligibility. Answer it with the privacy invariant, the canary test, and the spec-extension write-up, not by denying the similarity.

---

## 3. NOVELTY — prior art for each component

| Component | Prior art found | Verdict |
|---|---|---|
| Rules published by each authority as JSON Logic, **evaluated locally** on the checking device | **[VERIFIED] CertLogic**, a JSON Logic–based format from the EU Digital COVID Certificate effort. Member states published business rules through the EU gateway, and verifier apps evaluated them on the device. The system ended 30 June 2023. Sources: `github.com/ehn-dcc-development/eu-dcc-business-rules`, Wikipedia. | **Not novel.** Cite CertLogic as precedent: it shows the pattern works at EU scale. |
| Benefit eligibility evaluated client-side for privacy | **[VERIFIED]** The 18F SNAP pre-screener (GSA, 2018) was rewritten as a JavaScript library so it runs entirely client-side. PolicyEngine and OpenFisca do rules-as-code (server-side APIs). | **Not novel** as an idea. |
| Machine-readable service eligibility | **[VERIFIED]** Open Referral **HSDS 3.0** `service` has free-text `eligibility_description`, numeric `minimum_age`/`maximum_age`, `required_documents`, `schedules` and `service_areas`. It has **no machine-checkable income or household logic** and no live capacity field (only free-text `wait_time`). | **Gap confirmed.** Doorstep's profile extends HSDS. It does not replace it. |
| Predicate disclosure ("income below X" without revealing income) | **[VERIFIED]** A large literature on verifiable-credential selective disclosure, BBS+ and zero-knowledge predicates (e.g. arXiv 2401.08196). | **Not novel.** Doorstep does not do cryptographic proof. Its predicates are computed locally and shown only to the LLM provider. Don't overclaim. |
| PII egress blocking in agentic sites | **[VERIFIED in listing]** Trip Relay ("blocks PII at egress"), ScopeGate ("runtime egress firewall"), RxGuard (health data in deny-by-default sly_data), Plainly (redacted copy). | **Not novel** inside this challenge. |
| Caller code verifies provider-published JSON | **[VERIFIED]** Second Helping. | **Not novel** inside this challenge. |
| Eligibility rules **carried in an agent-network manifest**, read **only after the runtime's consented peer load**, evaluated with the inputs **isolated from every model context**, with canary-tested guarantees | Nothing found in the 54 listed sites (grep for eligibility, JSON Logic, predicate and disclosure terms returned nothing), the spec, the repo docs or the searches above. | **[HYPOTHESIS] Integration-level novelty.** A combination of known parts, applied to a spec-listed open problem: "destination-scoped private-context policies" (§5) and "sly_data inter-agent data transport" (§7). |

**Consequence for positioning.** Quality of Idea must rest on three things, not on mechanism novelty:
1. the problem insight (truth and privacy belong at the edges of the safety net);
2. the spec contribution (a concrete manifest extension + evaluator + guarantees proposed back to the spec repo);
3. the evidence.

Use the words "builds on CertLogic, HSDS and rules-as-code". Never say "first" or "novel mechanism".

---

## 4. TECHNICAL FEASIBILITY — every integration point against the repo

| # | Integration | Status | Evidence / note |
|---|---|---|---|
| F1 | Publish a navigator network (HOCON → JSON) with **2 agents** (front + internal), plus a manifest | Supported | `build_network.mjs`. Two agents satisfy both readings of §6.1, which is still unresolved (Discussion #127, unanswered). |
| F2 | Local site actions with `read`/`write`/`irreversible` effects, offered as `website_*` tools | Supported | `runner.js:366-379`, runtime README |
| F3 | Profile panel outside the runtime, in module memory | Supported (plain JS) | Not a runtime feature |
| F4 | CRUSE form for the profile | **Removed** (D1) | `runner.js:520` |
| F5 | sly_data for the profile | **Removed** (D2) | `runner.js:366-379`; `kernel.js:44-58` |
| F6 | Peer load: provider network URL in `tools`, origin in `allowed_peers`, `peer_policy: closed`, `link_labels`, consent card | Supported | `engine.js:253-259, 422-462`; `runner.js:436-482`; `linking.md` |
| F7 | Extra field `x-doorstep` in the provider manifest | Supported | Discussion #54: "A validator should NOT reject unknown manifest fields." Second Helping ships `x-second-helping` in production. `build_network.mjs` has no unknown-key check. |
| F8 | Navigator reads the provider's `x-doorstep` from the runtime's peer cache | **[INTERNAL API] — VERIFIED in headless Chrome, Phase 1** (`tests/harness/provider-load-check.mjs`, 3 runs) | `engine.registry.get(base, networkName).manifest`. The session is cached after a consented load (`engine.js:429-456`). The action fails closed with `not_checked: provider not contacted` if absent. **Pin the runtime copy**; add a test. |
| F9 | Ordering of evaluation vs. peer load | **Resolved by R1** | Evaluation is triggered by the trace `remote_fetch` end event (`engine.js:454`, `trace.js` EventTarget). It can only run after a consented load. No model step is involved. **[INTERNAL API]**, in the adapter. |
| F10 | Provider bridge read `get_availability` (`effect: read`, `availability: bridge`, `callerOrigins: ["*"]`, public facts only) | Supported | `linking.md`, "Share reads". It runs in a hidden iframe on the provider origin. |
| F11 | Provider bridge write `request_intake` in the provider's window (`confirmsInWindow`, exact `callerOrigins`, returns a reference) | Supported | `linking.md`, "Share writes"; `actions.js:71`. 3-minute limit (`actions.js` execute). |
| F12 | **Live** capacity edited by provider staff | **Expansion** | Needs a provider-side server (e.g. Worker + KV). Browser storage is partitioned inside a third-party iframe, so a staff page's `localStorage` would not reach the bridge **[ASSUMPTION, standard Chrome behaviour]**. MVP: the bridge reads a static `availability.json` on the provider's own origin. |
| F13 | G1 consent wrapper | Supported via instance patch | ctx uses `(info) => self.requestConsent(info)` (`engine.js:385`) |
| F14 | G2 remote-action wrapper | **[INTERNAL API]** | `engine.actions` is an `ActionRegistry` (`engine.js:131`) |
| F15 | G3 fetch guard | Supported | Plain JS wrapping `window.fetch` before the runtime boots |
| F16 | Disclosure ledger | Supported | `TraceBus extends EventTarget` (`trace.js`). `remote_fetch` spans carry `fetchedUrls` (`engine.js:454`). The G1 wrapper records each `requestText`, origin and decision. |
| F17 | MCP | **Dropped** from the MVP | §6 accepts "MCP **or** a registered local site action" as the grounded capability |
| F18 | Per-message limits: 4 partner calls, 1 per network, 24 agent calls, 90 s, depth 5 | Fits | The MVP makes 2 partner calls per message. **Risk:** slow models near 90 s (the limit is checked only at call start, `linking.md`). |
| F19 | BYOK through hosted Otari / OpenRouter Connect | Supported | Runtime README; spec §4 |
| F20 | Publisher-funded router (`llm_router.publisher_funded`) | Supported; **expansion** | PR #55; Discussion #54 |
| F21 | Separate origins on `*.pages.dev` | **[ASSUMPTION]** | `pages.dev` is believed to be on the Public Suffix List (each subdomain is its own site). Verify before deploying, or use three registrable domains. |
| F22 | Framing the bridges | Supported | Do not send `X-Frame-Options` or `frame-ancestors` on `bridge/` (`bundle_and_hosting.md:276`). CORS `*` on public agent files (`:271-295`). |
| F23 | Official validator | Not yet published | README promises it "before the deadline". Run it the day it lands. |

**Nothing in the corrected design needs functionality the runtime lacks.** Two items depend on **internal APIs** (F8, F14). Mitigations:
- vendor the runtime at `f8a4713` and do not pull runtime updates after the build starts;
- isolate both calls in one adapter file, `runtime-adapter.js`;
- cover both with tests, so a breaking change fails the build rather than the demo.

---

## 5. MVP REDUCTION

### 5.1 Smallest technically complete version (3 origins)

```
┌──────────── navigator origin (doorstep) ────────────┐
│ situation-panel.js  (P lives here only, in memory)   │
│ eligibility.js      evaluate(profile, x-doorstep)    │
│ runtime-adapter.js  registry read + G1/G2/G3 guards  │
│ ledger.js           per-origin "what left" panel     │
│ runtime/ (unchanged copy, pinned f8a4713)            │
│ network: navigator (front) + provider_desk (internal)│
│ actions: get_situation_status (read; field presence  │
│          only), check_eligibility (read), show_plan  │
│          (write; renders plan on page)               │
└───────────┬─────────────────────────────┬────────────┘
   consent card                   consent card
            ▼                             ▼
┌── provider A (pantry) ──┐   ┌── provider B (legal aid) ──┐
│ manifest + x-doorstep   │   │ manifest + x-doorstep      │
│ network: pantry_desk    │   │ network: legal_desk        │
│ bridge read:            │   │ bridge read:               │
│   get_availability      │   │   get_availability         │
│ bridge write:           │   │ (no write)                 │
│   request_intake (window)│  │                            │
│ availability.json static│   │ availability.json static   │
└─────────────────────────┘   └────────────────────────────┘
```

- Two providers are the minimum that shows *comparison across independent publishers*. The demo profile makes A `eligible` and B `not_eligible` (case-type mismatch), and one A service `maybe` (missing document). All three outcomes appear with two providers.
- **Inference:** BYOK only (hosted Otari default; OpenRouter Connect). The deterministic core runs without a model only inside the tests.
- **Discovery:** fixed. The two provider URLs sit in `provider_desk.tools` and `allowed_peers`.
- **What it demonstrates** (the central innovation): provider-owned eligibility, evaluated in the requester's tab with inputs isolated from every model, across independent origins, through the spec's own consented peer load. The provider's agent answers availability and "what to bring" in its own voice through its own bridge, and intake completes in the provider's own window.
- **Stage One coverage:**
  - public conforming JSON (navigator, plus both providers);
  - runtime file (vendored);
  - user interface;
  - LLM settings interface (runtime panel);
  - interaction with its own website (site actions);
  - with other agentic sites (2 providers);
  - callable by others (every provider has a bridge; the navigator itself exports its network).

### 5.2 Separate expansion list (only after every MVP acceptance item passes)

| ID | Feature | Why deferred |
|---|---|---|
| E1 | Publisher-funded router (Worker proxy with spending caps) so judges can try it without a key | Not needed for Stage One. **Recommended first expansion:** judges without a key is a Design risk. |
| E2 | Third provider (shelter) + live capacity via Worker + KV + staff page ("set beds to 0" demo beat) | Needs server code. Not needed for the core innovation. |
| E3 | No-LLM "Check all" button (deterministic plan) | Useful, but extra UI flow |
| E4 | Directory / discovery; NANDA Index registration | MVP uses fixed peers |
| E5 | Packaged provider kit (template folder + README) | The schema and evaluator are MVP. Packaging is polish. |
| E6 | Spec Discussion / PR proposing the `x-doorstep` profile as a destination-scoped disclosure pattern | Writing only. Do it in the submission week; it counts under Potential Impact. |
| E7 | Languages beyond English; accessibility audit beyond basics | Polish |

---

## 6. Corrected architecture — specification

### 6.1 Provider manifest extension (`agent-manifest.json`, extra top-level field)

```json
"x-doorstep": {
  "profile_version": "0.1",
  "hsds_service_ids": ["svc-pantry-weekly"],
  "services": [{
    "id": "svc-pantry-weekly",
    "name": "Weekly grocery pickup",
    "category": "food",
    "service_area_zip3": ["941"],
    "requires": ["household_size", "monthly_income", "zip3"],
    "eligibility": { "and": [
      { "in": [ { "var": "zip3" }, ["941"] ] },
      { "<=": [ { "var": "monthly_income" },
                { "*": [ { "var": "household_size" }, 900 ] } ] }
    ]},
    "required_documents": ["photo_id_or_none_required"],
    "unmet_labels": { "default": "income_or_area_outside_rules" },
    "last_updated": "2026-12-20"
  }]
}
```

- The rule figures are **demo values**, labelled as such on the provider page.
- Fixed field vocabulary (v0.1): `household_size`, `adults`, `children`, `monthly_income`, `zip3`, `age_band_head`, `has_document:<id>`, `case_type`, `need:<category>`.
- Evaluator limits: at most 8 services; depth ≤ 6; ≤ 6 comparison clauses per service; whitelisted operators only; size ≤ 8 KB. Anything else gives `not_checked`.
- Three outcomes:
  - if any `requires` field is missing, the outcome is `maybe` with `missing:<field>`, and the rule is not evaluated;
  - otherwise a true rule gives `eligible`;
  - a false rule gives `not_eligible` with the service's `unmet_labels`.

### 6.2 Navigator network (2 agents) — revised by R1 and P3A-1

**Navigator site actions (current, P3A-1):**
- `get_service_categories` (read; public facts only). This is the only model-callable action. There is no write action.
- Provider answers reach the plan from the runtime trace (`agent_result` of the provider's front agent), not from a model tool. *(Under R1 alone, this was a model `write` tool, `add_provider_answer`. P3A-1 removed it because the pinned runtime runs `write` actions without confirmation.)*

There is no `check_eligibility` tool and no `get_situation_status` tool. Agents:
- **`navigator` (front):** picks need categories from the chat, hands the turn to `provider_desk`, then tells the visitor that the plan on the page shows which services fit them.
- **`provider_desk` (internal):** calls each provider with a request of at most 140 characters, then returns a one-line summary. Since #127 it is optional: one front agent per network is enough.

*The original 6.2 text below is kept for history only; R1 replaces its tool list.*

- **`navigator` (front).**
  - Calls `website_get_situation_status`, which returns which fields are filled, never their values.
  - Hands the turn to `provider_desk`.
  - Explains the plan in plain language.
  - Never asks for income, household or circumstances in chat; it points to the panel instead.
- **`provider_desk` (internal).** For each provider, in order:
  1. Call the provider network with a request of at most 140 characters (category + days).
  2. Call `website_check_eligibility` with the provider network URL.
  3. Call `website_show_plan` once, with the outcomes and the provider answers.
- No `allow` block: sly_data is deny-by-default and unused.
- `max_steps`: 8 for each agent.

### 6.3 Request flow (one user message)

1. The user fills the panel (P) and asks in chat: "We need food this week, and I got an eviction letter."
2. `navigator` → `get_situation_status` → `provider_desk`.
3. `provider_desk` → partner tool `eastside_pantry` with "Grocery pickup slots this week?":
   - **G1** scans the text;
   - the **consent card** shows the origin and the text;
   - on Allow, the runtime fetches the manifest, the network and `links.json`;
   - it loads the bridge iframe and runs `pantry_desk` in this tab on the user's router;
   - `pantry_desk` calls bridge read `get_availability` (no P in its arguments; G2 scans them);
   - the answer comes back as text.
4. `provider_desk` → `website_check_eligibility(eastside_pantry URL)`:
   - the adapter reads `x-doorstep` from the cached manifest;
   - `evaluate()` runs;
   - the result is checked against the output schema and returned (class D).
5. Same for `riverside_legal` with "Do you take eviction cases this month?". Its outcome is `not_eligible` (demo rule: county or case-type mismatch), with a label.
6. `website_show_plan` renders the ranked plan on the page. The model writes a short explanation.
7. The user clicks "Request pickup" (next message). The partner write `request_intake` opens the **pantry's own window**. The user types their name there and gets a reference back.
8. The ledger panel shows, per origin, every URL fetched and every request text, and states "No personal details sent."

**R1 revision to this flow:**
- Step 4 is no longer a model tool call. When step 3's `remote_fetch` span ends, page code reads `x-doorstep` and evaluates it into the private `results` map. The model never sees the result.
- In step 6, `plan-model.js` builds the plan from `results` plus each provider's answer, which page code captures from the runtime trace (P3A-1). The model's closing text is generic ("Your plan is on the page").

### 6.4 Simulated intake receipts (R3)

- The provider intake window has a top banner: **"DEMO ORGANISATION — this form is a simulation. Nothing you enter is sent anywhere or stored after this window closes, and no application is created."**
- The submit button reads **"Create simulated request"**, not "Apply" or "Submit application".
- Each reference uses the format `DEMO-EP-XXXX`, from a non-sequential random code.
- The value returned to the caller is `{ok:true, simulated:true, reference:"DEMO-EP-…", message:"Simulated request reference. No application was submitted and no one will contact you."}`.
- The navigator's plan shows every receipt with a "Simulated — not an application" badge. Its wording is fixed in JS, not written by the model.
- Provider instructions say: never describe a simulated reference as an application, booking or confirmation of service.
- The window keeps nothing after close: no server and no storage.

---

## 7. Implementation acceptance checklist

> The status of every item, with evidence, after Phase 2 is in `docs/PHASE2_REPORT.md` §5. The boxes below are kept as the original specification.

A box is ticked only with evidence: a test name, a screenshot, or a command output.

### A. Stage One conformance
- [ ] A1 All 3 origins are on HTTPS. `agent-manifest.json` and each `*.network.json` return 200 with `Access-Control-Allow-Origin: *`.
- [ ] A2 `build_network.mjs --check` passes for all 3 sites, with no `ERROR:` lines.
- [ ] A3 `check_partner.mjs <provider URL> --origin <navigator origin>` passes for both providers against the **production** URLs.
- [ ] A4 The official validator passes once it is published (track README / Discussion #54).
- [ ] A5 The navigator network has 2 agents, and **both are invoked** in the demo flow (trace shows both).
- [ ] A6 The LLM settings panel works with BYOK (hosted Otari). A missing key stops with a clear setup error (§4).
- [ ] A7 Each provider exports its network and bridge, so any site can call it (`check_partner.mjs` without `--origin`).

### B. Spec §6 interoperability demonstrations (screenshots or recorded test)
- [ ] B1 A provider network loads from a second origin only after Allow. Decline means no request reaches that origin (CDP log).
- [ ] B2 The visitor's key never reaches the provider origins (CDP: no `Authorization` header to them), and a provider manifest cannot change the router.
- [ ] B3 A peer not in `allowed_peers` is refused with a visible error.
- [ ] B4 Over budget (e.g. forcing a 5th partner call in a test network) shows a visible skip.
- [ ] B5 An invalid network (malformed test fixture) is rejected before any model call.
- [ ] B6 sly_data is absent at the peer (it is unused; the trace shows `sly_data: {}` on remote invoke).

### C. Privacy invariants
- [ ] C1 **Canary test** passes: sentinels in income, notes and flags are absent from all mock-router bodies, all CDP-captured requests to non-navigator origins, and all `postMessage` payloads.
- [ ] C2 A static check (grep or unit test) shows that `profile` is read only in `eligibility.js` and written only in `situation-panel.js`.
- [ ] C3 No P is in `localStorage`, `sessionStorage`, IndexedDB, cookies or the URL after a full flow (test inspects storage).
- [ ] C4 The output-schema test rejects any evaluator output that has non-enum outcomes or labels outside the vocabulary.
- [ ] C5 G1 declines a scripted model's request containing a sentinel, **including after "Always allow"**.
- [ ] C6 G2 refuses a bridge call whose arguments contain a sentinel.
- [ ] C7 G3 blocks a fetch body containing a sentinel to the LLM router.
- [ ] C8 The rule-bisection test: a provider fixture with 30 income thresholds gets `not_checked` for services beyond the cap; at most one outcome is returned per service.
- [ ] C9 The evaluator rejects non-whitelisted operators, depth > 6 and size > 8 KB.
- [ ] C10 A "Clear my details" button empties P. The UI copy matches the exact claim in 1.2.
- [ ] C11 (R1) No navigator tool result, model request body, peer request text or bridge argument contains any D value. The canary test adds sentinel service ids and outcome strings and asserts they are absent from every mock-router body.
- [ ] C12 (R1) Eligibility evaluation runs only on a `remote_fetch` end event. A unit test shows that no model-callable action can trigger it or read `results`.
- [ ] C13 (R2) Both privacy texts from 1.2 are present verbatim: above the panel, and under the chat input. A UI test asserts both strings.

### D. Functional
- [ ] D1 The evaluator truth table passes: eligible, not eligible, and maybe-because-missing, across both providers' rules.
- [ ] D2 (R1) A provider that was never loaded, or whose load was declined, shows as "not checked" in the plan (fail closed). No evaluation happens without a `remote_fetch` end event.
- [ ] D3 Each provider's agent answers availability from its own bridge read. The trace shows a bridge read on the provider origin.
- [ ] D4 The intake window opens on the pantry origin. Cancel gives `ok:false`. A submit returns a `DEMO-EP-` reference with `simulated:true`. No typed detail appears in the navigator's trace.
- [ ] D8 (R3) The intake window shows the simulation banner. The button reads "Create simulated request". The plan shows the "Simulated — not an application" badge. A test asserts all three strings, and that no model-written text appears in the receipt.
- [ ] D5 A provider that is down gives an honest "could not reach" answer; the plan still renders for the other provider.
- [ ] D6 A full flow finishes in under 90 s on the chosen model (`alibaba/qwen3.8-flash` or the chosen alternative), in 5 consecutive live runs.
- [ ] D7 The ledger lists every origin contacted and every request text, matching the CDP capture.

### E. Robustness and ops
- [ ] E1 The runtime is vendored at `f8a4713`. `runtime-adapter.js` is the only file touching internal APIs (F8, F14), and its tests fail loudly if they break.
- [ ] E2 The public-suffix / separate-site assumption is verified for the chosen host (F21).
- [ ] E3 No third-party scripts on the navigator. A strict CSP allows only the providers in `connect-src`/`frame-src` and the router in `connect-src`.
- [ ] E4 Every provider page and the navigator say "Demo organisations — not real services". Rule figures are labelled as demo values.

### F. Submission
- [ ] F1 A video under 2 minutes, narrated by you, on YouTube (public). It shows a consent card, the plan, the ledger and the intake window.
- [ ] F2 The text description uses the exact privacy claim from 1.2, cites CertLogic, HSDS and rules-as-code as foundations, and makes no "first" or "novel mechanism" claims.
- [ ] F3 Screenshots; the Otari email plus one feedback sentence if Otari is used.
- [ ] F4 A PR adding the 3 sites to `docs/agentic_websites.md`.

---

## 8. Remaining reasons it could fail, ranked

1. **Small-model orchestration** (D6): two partner calls plus checks plus a plan within 90 s. Mitigate with short instructions, deterministic actions doing the work, and testing several models on Otari in week 1. This is the highest technical risk.
2. **Judges read it as "Second Helping for social services"** (section 2). Lead the demo with the ledger and the "never sent" guarantee, not with chat.
3. **Internal-API breakage** (F8, F14). Pin the runtime and use adapter tests.
4. **No key, no try** (Design). E1 is the first expansion.
5. **Validator surprises** (A4). Run it the day it lands. Keep a week of buffer.
6. **Honesty failure in claims.** Use exactly the wording in 1.2 and section 3. Overclaiming privacy or novelty in front of these judges is a bigger risk than underclaiming.
