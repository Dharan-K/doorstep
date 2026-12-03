# Open Agentic Web Challenge — Problem Selection Report

> **Superseded in part (2 Dec 2026):** see [ARCHITECTURE_REVIEW.md](ARCHITECTURE_REVIEW.md). Sections C, E, F, I and J below contain four defects (CRUSE profile form, sly_data storage, unconsented profile fetch, bypassable consent guard) and an over-scoped MVP. The review corrects them.

Prepared 2 December 2026. Deadline: 11 January 2027, 16:00 UTC (21:30 IST). About 5.5 weeks remain.

Labels used below: **[FACT]** checked against a primary source in this research. **[HYPOTHESIS]** a reasoned claim not yet tested. **[ASSUMPTION]** something I took as given. **[REC]** a recommendation.

---

## Part 1 — What the challenge actually requires (verified)

### 1.1 Official rules (Devpost page and Official Rules, read 2 Dec 2026)

- **[FACT] Required in the submission:**
  - a public URL with a conforming `.json` agent-network file;
  - a `runtime` file that runs the network in the browser;
  - an interface for users or agents;
  - optionally, an interface for configuring LLMs and keys.
  The network "should be able to interact with the website, optionally with other agentic websites, and/or be called by other agentic websites."
- **[FACT] The video:** under 2 minutes, shown running in a browser, narrated by you (no AI voice), and posted publicly on YouTube. You also need a text description and screenshots.
- **[FACT] Judging runs in two stages.** Stage One is pass/fail: is this a conforming open agentic website? Stage Two scores four **equally weighted** criteria: Technological Implementation, Design, Potential Impact and Quality of Idea. **Ties are broken by Technological Implementation first.**
- **[FACT]** Under Potential Impact, judges also credit tools or services you build and share with the community.
- **[FACT] Judges:**
  - Babak Hodjat, Chief AI Officer at Cognizant (Neuro SAN);
  - Ramesh Raskar, MIT, founder of NANDA;
  - Risto Miikkulainen, UT Austin.
- **[FACT] Prizes:** $5k, $3k and $2k, plus Otari credits. If you use Otari, you must give your Otari account email and one sentence of feedback.
- **[FACT]** The project must be new, or significantly updated after 11 Nov 2026. It must be open source, and it must extend any open-source tools it uses.

### 1.2 The spec — "Minimum Viable Specification for a Worldwide Agentic Web", MVP Profile 0.3 (18 Nov 2026)

Source: `github.com/cognizant-ai-labs/agentic-web/docs/worldwide_agentic_web_mvp_spec.md`. The maintainers say 0.2 and 0.3 are equivalent for judging (Discussion #54).

**Mandatory (MUST):**
- The network is data-only, in the Neuro SAN HOCON model. It is published as resolved JSON, with no includes or env substitutions.
- An `agent-manifest.json` lists each network (`name`, `front_man`, `hocon`), plus router metadata and peer policy. It is served by public GET with CORS.
- The runtime runs in JavaScript in a normal page:
  - it rejects invalid networks before any model call;
  - it runs the agent loop with tool calls and delegation;
  - it enforces execution limits.
- MCP is the baseline for tools. Site actions carry a name, schema, effect and handler. Writes and irreversible operations need user confirmation, owned by the runtime and not the model.
- If a write times out, its outcome is reported as **unknown**, and it is never retried blindly.
- Before contacting any third-party origin, the runtime shows the origin and purpose and gets user consent.
- Peer loading: `https://peer/x/net` → `https://peer/x/agent-manifest.json`. The name must match exactly, or the call fails closed.
- **The peer's agents run in the caller's browser, on the caller's router and key.** The key never reaches the peer.
- Private context (`sly_data`) is deny-by-default across sites. Only named fields may pass.
- Peer instructions are treated as untrusted input (prompt-injection surface).

**Optional or extension:**
- BYOK; publisher-funded default router (`llm_router.publisher_funded`);
- cross-site actions via iframe/popup "bridge" (the reference runtime implements this);
- coded-tool bundles in a Worker with SRI;
- `.well-known` metadata, A2A cards, WebMCP;
- **destination-scoped private-context policies**, signatures and versioning, model-compatibility negotiation, registries, identity and reputation, accessibility, conformance tests, transactions and negotiation (links to Babak Hodjat's own `agent-commerce-demo`).

**Out of scope for the browser runtime:** anything that must outlive the tab (scheduling, background or durable tasks). Those need a hosted service.

### 1.3 What the reference tooling already does (so it is NOT your innovation)

From the repo's `skills/agentify-website` runtime and `references/linking.md`:
- HOCON→JSON build plus validation (`build_network.mjs --check`), a CORS-correct local server, and a partner checker (`check_partner.mjs`);
- the consent card (shows the label, host and the first 140 characters of the request); BYOK with Otari or OpenRouter "Connect" flows; publisher-funded routing;
- site actions marked `read` / `write` / `irreversible`, with runtime-owned confirmation;
- the **action bridge**:
  - a partner's shared reads run in a hidden iframe on the partner's origin;
  - shared writes open the partner's own window, where the visitor types personal details, so those details never pass through any agent;
- CRUSE forms and tables in chat; execution trace; sly_data filtering.
- **Hard limits per visitor message:** 4 partner calls, 1 per partner network, 24 agent calls, 90 s, depth 5. A partner receives only the request text: no chat history and no sly_data.

### 1.4 What is still hard or missing (the real gaps)

1. **[FACT]** A partner learns almost nothing about the caller, and the caller learns little about the partner beyond its first instruction sentence. There is **no structured, machine-checkable statement of "who/what a site serves and under what conditions"**. Everything is free text read by a model.
2. **[FACT]** Destination-scoped private-context policy is listed as future work. The runtime has no notion of *data minimisation*: deriving "household income ≤ 200% FPL = true" instead of sending the income.
3. **[FACT]** Peer discovery is either hard-coded URLs or community directories. There is no domain-specific discovery.
4. **[FACT]** The validator is promised but not yet published. Many community validators exist.

### 1.5 Ordinary multi-agent app vs. a genuinely interoperable agentic website

An ordinary multi-agent app runs all agents in one codebase, under one operator, with one data store. The operator owns every agent's instructions, data and liability.

In an interoperable agentic web:
- each agent network is **published and owned by a different organisation on its own origin**;
- its live data and actions stay behind that origin's own code (the bridge);
- the caller **composes** these networks at runtime in the user's browser, with consent per origin;
- nobody in the middle sees the whole picture or holds the user's data.

The test: if one company could just write all the agents itself, the agentic web adds nothing.

---

## Part 2 — Competitive landscape inside the challenge (critical)

**[FACT]** The repo's `docs/agentic_websites.md` already lists **54 live agentic websites** (as of commit f8a4713, 1 Dec 2026). Most are clearly hackathon entries. The Devpost gallery will hold many more.

| Cluster | Already taken by (examples) | Implication |
|---|---|---|
| Trust / verification / conformance / directory | Agent Atlas, Agent Customs, NandaSeal, ScopeGate, AgentGuard, TrustDesk, RungLab, Gatehouse, Pinned, Rayo, FactGate, Petri, Agent Crash Test, AegisWeave, MeshWeave, Speciate | **Saturated (~16 entries).** Direction B ("tools that help agents find or trust each other") is the most crowded lane. Avoid it as the main idea. |
| Commerce / procurement / negotiation | OpenRFQ, AegisWeave, Kasirku, Face Value, VektorZero | Crowded |
| Scheduling / travel | Overlap, Trip Relay, FlightRights + Disruption Ledger | Taken |
| Health info | RxGuard, Recalled?, Readout, Endpoint Primer, Plainly | Partly taken (medication, recalls, trial dates, document explanation) |
| Civic / community | Second Helping (surplus food from shops → food banks), Harborlight Library + Repair Café, Lantern Lane | **Adjacent to my pick; see differentiation in Part 6** |
| Language / accessibility | Lingo Bridge, BacaJelas, VoiceLoom | Taken |

**Patterns the strong entries already use**, so they are table stakes now and not differentiators:
- "code decides, model explains";
- deterministic checks with no key needed;
- SHA-256 receipts and hash chains;
- multi-origin demos with consent cards;
- read-only bridges with `callerOrigins: ["*"]`.

**Conclusion:** to stand out among 50–200 entries, you need a real-world problem with a named audience, a structural reason why the data *must* stay with many independent owners, and one reusable spec-level contribution the field lacks. A cryptographic checker alone won't do it.

---

## Part 3 — Fifteen-plus opportunities

The compact form below covers the fifteen requested fields; complexity, feasibility and impact are rated Low/Med/High.

| # | Working name | Problem & users | Why multiple independent agents | Existing solutions / competitors | Gap / differentiation | Cx | Feas | Impact |
|---|---|---|---|---|---|---|---|---|
| 1 | **Doorstep** (safety-net intake) | Residents and navigators can't tell which local nonprofits (pantries, shelters, legal aid, utility funds) will actually serve *them, now*. | Thousands of independent orgs each own their own rules, hours and capacity. No single owner of truth. | 211 (curated, annual verification), findhelp, Unite Us (closed proprietary networks), Open Referral HSDS (static data standard) | Each provider publishes its own live agent, machine-checkable rules and capacity. Rules are evaluated *in the resident's browser*, so private circumstances never leave it. | Med | High | High |
| 2 | HomeMatch (affordable-housing waitlists) | Applicants apply to many properties and PHAs one by one, each with its own AMI rules. | Each property or PHA sets its own criteria and waitlist status. | NYC Housing Connect, Doorway (regional central portals) | Same mechanism as #1, but a narrower domain. Central portals exist regionally. | Med | Med | High |
| 3 | Care-transition handoff | Hospital discharge planners coordinate home health, DME and pharmacy by fax and phone. | Independent providers each hold capacity and acceptance rules. | Proprietary post-acute referral platforms (e.g. CarePort) | Regulated (HIPAA). A tab-scoped runtime doesn't fit multi-day workflows. | High | Low | High |
| 4 | WebMCP↔Agentic-web adapter | WebMCP sites can't be called as peer networks. | Infra | Petri, ScopeGate mention WebMCP | Mostly infrastructure with a thin real-world story. WebMCP browser support is still evolving. | High | Med | Med |
| 5 | Mandi price discovery (farmers) | Smallholders can't compare live buyer prices. | Each buyer or co-op is independent. | eNAM (central), Agmarknet | Buyers have little reason to publish prices. A central portal already exists. | Med | Med | High |
| 6 | Core-facility instrument sharing | Researchers can't find and book idle instruments (cryo-EM, sequencers) at other universities. | Each facility owns its calendar and access rules. | Per-university booking systems (iLab, PPMS) | Real need, but small audience and hard to demo convincingly. | Med | Med | Med |
| 7 | Clinical-trial site live recruitment | Patients get matched to trials whose sites stopped enrolling. | Each site owns its enrolment status. | ClinicalTrials.gov, TrialGPT (central) | Site data is not public. Simulating it hurts credibility. Health-claims risk. | High | Low | High |
| 8 | Disaster shelter capacity | During evacuations, bed counts are stale. | Independent shelters. | Red Cross / FEMA systems | Folds into #1 as one provider type. | Low | High | High |
| 9 | Venue accessibility answers | Disabled visitors can't get trustworthy, need-specific answers. | Each venue owns its facts. | Wheelmap, AccessAble (crowdsourced) | VoiceLoom is adjacent. Venues have weak incentive. | Low | High | Med |
| 10 | Credential verification | Employers verify degrees by phone or email. | Each university is independent. | W3C Verifiable Credentials, Open Badges | Fails the conventional-API test: VCs already solve it. | Med | Med | Med |
| 11 | Mutual-aid volunteer matching | Volunteers can't find which local groups need what skills today. | Independent groups. | VolunteerMatch (central) | Weaker urgency. | Low | High | Med |
| 12 | Legal-aid triage | People don't know which legal-aid org takes their case type, income and county. | Independent orgs with strict conflict and eligibility rules. | LawHelp.org (directory) | Strong, but best as one provider type inside #1. | Med | High | High |
| 13 | Repair-parts finder | Parts availability is scattered across small shops. | Independent shops. | Harborlight Repair Café (adjacent) | Taken in spirit. | Low | High | Low |
| 14 | Conformance validator | Sites need to pass Stage One. | Infra | ≥10 community validators; official one promised | Saturated. | Low | High | Low |
| 15 | Consent and privacy receipts | Users can't audit what left their browser. | Infra | Trip Relay, RxGuard, AegisWeave | Saturated. | Low | High | Low |
| 16 | Group-purchase negotiation | Small businesses lack bargaining power. | Independent suppliers. | OpenRFQ, AegisWeave | Taken. | High | Med | Med |

---

## Part 4 — Novelty tests on the strongest candidates

Each row is one candidate; columns are tests A–G. Cell legend: Pass / Partial / **FAIL**.

| Test | #1 Doorstep | #2 HomeMatch | #3 Care transitions | #4 WebMCP adapter | #5 Mandi prices |
|---|---|---|---|---|---|
| A. Existing product solves it? | Partial: 211 and findhelp list services, but not live eligibility plus capacity; Unite Us is closed. Pass. | Partial: regional portals. Partial. | Proprietary platforms exist. Partial. | No. Pass. | eNAM. **FAIL-ish** |
| B. One ChatGPT could do it? | No: it has no live capacity or authoritative rules, and you'd hand it your private situation. Pass. | Same. Pass. | No. Pass. | N/A | Partially (public price feeds). Partial. |
| C. Central API + backend just as good? | Technically yes, *if* someone could get thousands of under-resourced nonprofits to keep one central DB current and trust it with client data. That's the decades-old failure mode. Pass (see Part 6-D). | Partial: housing authorities can and do centralise. | Partial. | N/A | Partial. |
| D. Multiple independent agents required? | Yes: each provider owns its truth. Pass. | Yes. Pass. | Yes. Pass. | Weak. Partial. | Yes. Pass. |
| E. Reusable contribution? | Yes: a service-eligibility profile plus a provider kit plus a minimal-disclosure evaluator. Pass. | Same profile. Pass. | Partial. | Yes. Pass. | Partial. |
| F. What is new? | Rules travel to the data, not the data to the rules; live capacity at the edge. Pass. | Same, narrower. Partial. | Partial. | Adapter. Partial. | Partial. |
| G. Adoption reason? | Providers: zero cost (static page, visitor pays inference), less phone triage, no vendor lock-in. Residents: privacy and fewer wasted trips. Pass. | Partial (properties have little incentive to cut applicants). | Partial (regulated buyers). | Partial. | **FAIL** (buyers lose an information edge). |

Rejected as failing several tests: #5, #10, #14, #15, #16. Mostly taken: #9, #13.

---

## Part 5 — Shortlist scored (weights per your framework)

| Criterion (weight) | Doorstep | HomeMatch | Care transitions | WebMCP adapter | Clinical-trial sites |
|---|---|---|---|---|---|
| Spec alignment (15) | 14 | 13 | 11 | 14 | 12 |
| Problem importance (15) | 14 | 13 | 14 | 7 | 13 |
| Originality (15) | 11 | 10 | 11 | 9 | 10 |
| Interop necessity (15) | 13 | 12 | 12 | 9 | 11 |
| Technical depth (10) | 8 | 7 | 7 | 9 | 7 |
| Solo feasibility (10) | 8 | 8 | 4 | 6 | 4 |
| Adoption / impact (10) | 7 | 6 | 6 | 6 | 5 |
| Demo potential (5) | 5 | 4 | 3 | 3 | 3 |
| OSS contribution (5) | 5 | 4 | 3 | 5 | 3 |
| **Total (100)** | **85** | **77** | **71** | **68** | **68** |

**Reasoning on the scores that matter:**

- **Originality is only 11 for Doorstep.** Second Helping and Overlap already show "each party keeps its own page and answers narrowly". Doorstep's originality rests on the *published, machine-checkable eligibility rules evaluated locally* and on the *demand-side resident journey*. Neither is in the list, but this is not unprecedented as an idea: rules-as-code is a known movement.
- **Spec alignment is 14 for Doorstep** because the idea also implements a spec-listed extension: destination-scoped and minimised private context (§5, §7).
- **Feasibility for care transitions is 4:** HIPAA realism, multi-day workflows that outlive the tab, and the difficulty of simulating providers credibly.

---

## Part 6 — Strict-judge review of the finalists (condensed)

| | Why judges might love it | Why they might reject it | Biggest tech risk | Biggest product risk | What a rival could do better |
|---|---|---|---|---|---|
| Doorstep | Real audience (US 211 network: 13–19M requests a year), published evidence the data problem exists, privacy by architecture, a spec extension proposal | "Demo providers are fictional." "Second Helping already did civic." | Small models mis-handling multi-partner turns within 4 calls / 90 s | Nonprofits won't self-publish | A rival with a real partner nonprofit live |
| HomeMatch | Clear pain | Narrow; central portals exist | Same | Properties lack incentive | Real PHA data |
| WebMCP adapter | Technical depth | "Infrastructure with no user." Crowded lane | WebMCP availability in browsers | No audience | Petri/ScopeGate already partly do it |

---

# Part 7 — THE SELECTION

## A. Final project identity

- **Name:** **Doorstep**. Working name: check trademark collisions before publishing.
- **One line:** Every food pantry, shelter, legal-aid clinic and utility-help fund publishes its own agent, with machine-checkable eligibility and live capacity. A resident's browser asks them all at once and finds who will *actually* help them today, without handing their life story to any platform.
- **Domain:** Social care / community services (information & referral).
- **Target users:**
  - **Primary:** residents seeking help, and the community navigators, caseworkers and librarians who help them.
  - **Secondary (publishers):** small community-based organisations.
  - **Tertiary:** 211 centres and directories, which become *aggregators of live agent sites* instead of curators of stale records.

## B. Final problem statement

> People who need food, shelter, legal help or emergency bills paid are sent, by 211 lines, hospital social-needs screeners and referral platforms, to community organisations that turn out to be closed, full, or unwilling to serve them. Each pantry, shelter and clinic sets its own eligibility rules and has capacity that changes daily. Yet the only machine-readable record of those facts lives in central directories maintained by third parties, verified about once a year, and in closed commercial networks that do not interoperate.
>
> A 2025 Kaiser Permanente study found three things:
> - the most common barriers were **eligibility criteria, service mismatch and lack of capacity**;
> - **5 of 18** directory-listed food resources did not match their listing or were unavailable;
> - only **6 of 33** patients resolved their needs through the referrals they got.
>
> Its authors conclude that "improving the real-time accuracy of resource availability and eligibility" is critical.
>
> Centralising harder has not fixed this for two decades, for two reasons. The organisations that own the truth are under-resourced and are not the ones maintaining the record. And people seeking help must disclose sensitive circumstances (immigration status, income, domestic violence) to an intermediary just to learn whether they qualify.
>
> Fixing it matters because every wrong referral is a wasted bus trip, a missed meal or a night without a bed. Each one erodes trust in the whole safety net.

Evidence status:
- **[FACT]** Garcia et al., *Health Services Research*, 2025 (doi:10.1111/1475-6773.14466; figures and conclusion read on the publisher page).
- **[FACT]** Annual-verification practice: Michigan 211 and Helpline Center directory policies.
- **[FACT]** One Degree (31 Mar 2025) describes the I&R market as fragmented, with "multiple incompatible networks" and commercial platforms that "often resist integration with competitors".
- **[FACT]** UCSF SIREN guide: listings "rarely kept up-to-date"; it recommends showing eligibility and last-updated dates.
- **[FACT]** 211.org: "more than 13 million requests for help every year"; the same page also reports 19M+ connections in 2025.
- **[HYPOTHESIS]** Disclosure fear suppresses help-seeking. It is plausible and widely discussed, but I did not verify a specific study, so don't state it as fact in the submission without a citation.

## C. Proposed solution

Doorstep has three parts.

1. **Provider kit (Agentify a website, direction A).** A drop-in folder that turns any small organisation's site into an agentic website that publishes:
   - its agent network (answers questions in the org's own voice);
   - a **Service Profile**: services aligned with Open Referral HSDS fields, plus **eligibility rules as data** (JSON Logic) and required documents;
   - a bridge read action, `get_availability`, which returns today's live capacity, hours and slots;
   - a bridge **write window**, `request_intake`, where the resident types their details on the provider's own origin and gets a reference number back.

   A tiny staff page lets the org update capacity. Live mode uses a free Cloudflare Worker + KV; static mode needs no server.
2. **Navigator site (the caller).** A resident or caseworker describes the situation in chat or a short form. Household facts stay in page state / sly_data and never go into prompts sent to partners. The navigator discovers nearby provider sites through a `links.json` / directory. It then calls up to 4 provider networks per turn, each after a consent card, and for each one:
   - fetches the provider's public Service Profile;
   - **evaluates eligibility locally in code** ("code decides, model explains");
   - asks the provider's bridge for live capacity;
   - asks the provider's agent only a minimal, PII-free question ("Do you have walk-in slots Tuesday for 1 adult?").
   It then shows a ranked plan: *eligible + open + capacity*, *maybe (needs document X)*, *not eligible (reason)*. With one click the resident opens the provider's own intake window.
3. **Reusable contribution (directions B/C).**
   - the **Service Eligibility Profile**: a small JSON schema extending the manifest;
   - the **Minimal-Disclosure Evaluator**: a JS module that evaluates published rules against a local profile and emits only derived predicates;
   - a proposed **destination-scoped disclosure policy**, written up as a spec-extension PR or Discussion.

## D. Why the open agentic web is essential

What a central application would lose:
- **Truth at the source.** Capacity and rules are published by the org that owns them, on its own site, updated when the org changes them. A central DB is a copy maintained by someone else. That is the documented failure mode.
- **Privacy by architecture, not by policy.** Rules travel to the resident's browser, and the resident's facts never travel to a platform. A central screener must collect the data to evaluate it.
- **No lock-in and zero marginal cost to providers.**
  - A pantry publishes static files; visitors' (or a navigator agency's) inference pays for the reasoning. Spec §4 is literally designed for this.
  - Any 211, hospital or library can build its own navigator and compose the same providers. The closed-loop vendor fight described by One Degree and findhelp's NC Medicaid comment disappears, because there's no network to own.
- **Provider voice and accountability.** Each org's agent speaks in its own words under its own published instructions, which are inspectable by anyone.

What a conventional API would still give you: structured data exchange. **[HYPOTHESIS]** The agentic layer adds two things an API doesn't:
- a conversational front door per provider, for the long tail of questions no schema anticipates ("Can I bring my dog?", "Do you need ID?");
- a standard, consent-gated way for *any* caller to compose providers without bilateral integration.

Be honest in the write-up: the deterministic eligibility core *could* be an API. The architecture's value lies in ownership, privacy and composability, not in the model.

## E. Agent ecosystem (MVP: 4 origins)

| Agent site (own origin) | Responsibility | Capabilities | Receives | Returns |
|---|---|---|---|---|
| **Doorstep Navigator** (caller; e.g. `doorstep.pages.dev`) | Triage needs, hold the household profile locally, discover and compose providers, rank results | Front agent `navigator` + internal agents `needs_triage`, `plan_writer`; local site actions `set_profile`, `check_eligibility` (code), `build_plan`; links to provider networks | User chat; provider profiles; bridge results | Ranked plan with reasons; handoff buttons |
| **Eastside Community Pantry** (fictional, clearly labelled demo) | Speak for the pantry | Network `pantry_desk`; bridge reads `get_service_profile`, `get_availability`; write window `request_intake` | Minimal request text | Grounded answers, live slots, intake reference |
| **Harbor Shelter Network** (fictional) | Beds tonight | Same pattern; capacity live from Worker + KV, edited by a staff page | Same | Beds available, rules (age, gender, pets, sobriety), intake |
| **Riverside Legal Aid** (fictional) | Case acceptance | Rules: case type, county, income ≤ 125–200% FPL (demo values), conflict check deferred to window | Same | "Likely accepted / not our case type", next intake slot |
| *(optional)* **Directory** | Lists provider sites by area and service type; could later register providers in NANDA Index | Read-only bridge `find_providers(zip, need)` | zip + need category only | Provider network URLs |

Communication follows the spec exactly: the navigator lists provider network URLs in `tools` and their origins in `allowed_peers`. Each call shows a consent card. The provider network runs in the visitor's browser on the visitor's (or the navigator's publisher-funded) router. Live facts come only via each provider's own bridge iframe, and personal details go only into the provider's own window.

## F. End-to-end demonstration (achievable in the MVP)

1. **User request.** On the navigator, Maria types: "I lost my job, I have two kids, our power might be shut off and we're low on food this week." Or a caseworker uses a short form.
2. **Initial interaction.**
   - `needs_triage` extracts needs: food, utilities.
   - The site asks 4–5 structured questions in a CRUSE form: zip, household size, monthly income band, children's ages.
   - Answers go to **local page state** and are shown in a "Stays on this device" panel.
3. **Agent discovery.** The navigator reads its `links.json` or directory and finds three providers serving that zip for food, utility and legal needs.
4. **Agent-to-agent communication.**
   - A consent card appears: "Eastside Community Pantry (eastside-pantry.pages.dev): *Do you have pickup slots this week for a family of 3?*". The resident clicks Allow.
   - The pantry's network runs in the browser. Its bridge returns live slots.
   - The navigator's `check_eligibility` action evaluates the pantry's published rules locally, e.g. "serves zips 9xxxx, income ≤ 200% FPL (demo), one visit/week".
5. **Data exchange.**
   - The trace panel shows exactly what left the browser: the 1-line question, and **nothing else**.
   - It shows what came back: profile JSON, availability JSON, agent answer.
   - The derived predicates (`income_ok=true`) are displayed. The raw income never left.
6. **Permission and approval.**
   - The plan shows: Pantry (eligible, slots Tue/Thu); Utility fund (maybe, needs shutoff notice); Legal aid (not your case type, with a reason).
   - Maria clicks "Request pantry pickup". The **pantry's own window** opens; she enters her name there; she gets reference `EP-4821`.
   - The navigator receives only the reference.
7. **Final result.** A printable/shareable plan with what to bring and when.

   **The "wow" beat:** switch to the shelter's staff page and set beds to 0. Re-ask, and the answer changes immediately. *The truth lives with the provider.*

## G. Innovation

**Genuine (yours):**
1. **Service Eligibility Profile:** published, machine-checkable eligibility and capacity as a manifest extension aligned with HSDS. No such field exists in the spec; partners today are free text only.
2. **"Rules travel to the data" evaluation:** provider rules are evaluated in the resident's browser by deterministic code. Only derived predicates or minimal questions leave. This is a concrete implementation of the spec's own future-work item, *destination-scoped private-context policy*, plus data minimisation.
3. **Disclosure ledger UI:** a per-origin view of exactly what was sent, derived from the runtime trace.
4. **Live capacity at the edge:** a provider-owned staff page feeds the bridge read in real time.
5. **Provider kit:** agentify a tiny nonprofit site in one folder, with the profile, bridge and intake window pre-wired.

**Supplied by the reference framework (do not claim):** runtime, consent cards, BYOK, bridges and write windows, CRUSE forms, sly_data filtering, validation scripts.

**Not novel as ideas (credit them):** rules-as-code (OpenFisca / PolicyEngine / Beeck Center), Open Referral HSDS, closed-loop referral. Your novelty is putting them **onto independently owned agentic websites with local evaluation**.

## H. Competitive differentiation

| | 211 / findhelp | Unite Us-style closed loop | Open Referral HSDS feeds | Second Helping (in-challenge) | Overlap (in-challenge) | **Doorstep** |
|---|---|---|---|---|---|---|
| Who owns the data | Curator | Vendor | Publisher of the feed | Each shop | Each person | **Each provider** |
| Live capacity | No (annual verification) | Partial | No | Yes (surplus) | Yes (yes/no slots) | **Yes** |
| Eligibility evaluated | By a human or not at all | Inside the platform | Not standardised as logic | N/A | N/A | **Locally, in code** |
| Resident data leaves device | Yes | Yes | N/A | Collector name stays in shop window | Minimal | **Only derived predicates; details only at the chosen provider** |
| Lock-in | Medium | High | None | None | None | **None** |
| Direction | Resident → services | Clinic → CBO | Data exchange | Supply side (shops → food banks) | Peer scheduling | **Demand side (resident → many services)** |

Why it deserves attention: it is the first entry, as far as the public list shows, that targets the safety-net referral problem. It turns the spec's privacy and consent machinery into a social-impact story judges can see. It also ships a reusable spec-level extension (eligibility profiles plus minimal disclosure), not just an app.

## I. Technical architecture [REC]

- **Frontend:** plain HTML/CSS/JS, as in the reference examples. Copy `skills/agentify-website/runtime/` unchanged so you inherit conformance. No framework needed. Use the agentify-website skill templates.
- **Network format:** HOCON authored, built to `.network.json` with `build_network.mjs`; `agent-manifest.json` with `allowed_peers`, closed `peer_policy`, `link_labels`, and `actions.agentTools`.
- **Eligibility engine:** `json-logic-js` (MIT, tiny), vendored. Rules live in `service-profile.json` per provider.
- **Inference:**
  - **Default:** publisher-funded router via a Cloudflare Worker proxy with hard caps, so judges can try it without a key (`llm_router.publisher_funded`).
  - **Also:** BYOK via Otari, using your hackathon credits; mention Otari to qualify for the Otari feedback field.
  - **Model:** a small tool-calling model (the repo default `alibaba/qwen3.8-flash` on hosted Otari).
  - **Design so the core works with no LLM at all:** deterministic eligibility, availability and plan, with the model only for triage and explanation.
- **Hosting:** 4–5 static sites on Cloudflare Pages or GitHub Pages, each on its own origin, with `_headers` for CORS on public agent files. One Cloudflare Worker + KV for the shelter's live capacity and the LLM proxy (free tier). [ASSUMPTION] Free tiers suffice for judging traffic.
- **Testing:**
  - `build_network.mjs --check` and `check_partner.mjs` across every pair;
  - Node tests from the templates (scripted model);
  - unit tests for the evaluator (rules × profiles table);
  - a "no-PII egress" test asserting that partner requests never contain profile values;
  - a Chrome linking test as in `tests/linking/`.
- **Discovery (stretch):** register providers in NANDA Index, and/or have the directory site expose `find_providers`.

## J. MVP scope

**Must build:**
- 1 navigator and 3 provider sites on separate origins;
- Service Eligibility Profile schema v0 plus evaluator module;
- bridge reads (`get_service_profile`, `get_availability`) and one write window (`request_intake`);
- live capacity for one provider (Worker + KV + staff page);
- disclosure ledger panel; publisher-funded default and BYOK;
- README with the extension proposal; a GitHub Discussion or PR to the spec repo; a listing in `agentic_websites.md`;
- video and screenshots.

**Exclude:**
- real client data and real organisations (label everything as demo; use fictional orgs to avoid impersonation);
- accounts and logins;
- SMS or voice;
- scheduling or reminders (tab-scoped);
- multi-language beyond one stretch language;
- HIPAA-grade claims;
- government benefits calculators (PolicyEngine exists; at most link to it);
- the full HSDS implementation (a subset only).

**Time plan (≈5.5 weeks, solo):**

| Week | Dates | Work |
|---|---|---|
| 1 | Dec 2–8 | Run the Marrow Point examples locally; profile schema + evaluator + tests; one provider agentified end-to-end |
| 2 | Dec 9–15 | Navigator: triage, local profile, calling 3 providers, plan ranking; deploy all origins over HTTPS |
| 3 | Dec 16–22 | Bridges + intake window; Worker + KV live capacity + staff page; publisher-funded proxy with caps |
| 4 | Dec 23–29 | Disclosure ledger, design polish, accessibility, failure paths (declined consent, partner down, over budget) |
| 5 | Dec 30–Jan 5 | Hardening with real small models; spec-extension write-up; community listing PR |
| 6 | Jan 6–10 | Video, screenshots, Devpost text; buffer. Submit by **Jan 10** |

## K. Judging strategy

- **Technological Implementation** (also the tie-breaker):
  - pass every §6 interoperability check visibly: two-origin load, a denied origin, an over-budget stop, and the key never reaching a peer, shown in the network panel;
  - implement a spec-listed extension (destination-scoped, minimised private context) with tests.
- **Design:** one coherent resident journey, from need to a confirmed intake reference, plus a provider staff view. Plain language, mobile-first, accessible.
- **Potential Impact:**
  - cite the HSR 2025 numbers and the 211 volume;
  - ship the provider kit and the evaluator as shared community tools (an explicit criterion);
  - list the sites in the official directory.
- **Quality of Idea:** a non-obvious inversion, *rules travel to the data*. It shows understanding of why the I&R field has stayed fragmented (ownership and incentive, not technology).

## L. Two-minute demo script

| Time | What happens |
|---|---|
| 0:00–0:15 | Problem in one sentence + the "5 of 18 / 6 of 33" stat on screen |
| 0:15–0:45 | Maria's message → short form → "Stays on this device" panel |
| 0:45–1:10 | Three consent cards (three real origins in the URL bar) → plan with eligible / maybe / not and reasons |
| 1:10–1:25 | Disclosure ledger: "Here's everything that left this browser: three one-line questions." |
| 1:25–1:40 | Click → pantry's own window → reference EP-4821 |
| 1:40–1:55 | Shelter staff page sets beds to 0 → re-ask → answer changes live |
| 1:55–2:00 | "Any nonprofit can do this with one folder. Kit is open source." |

## M. Main risks and mitigations

| Risk | Type | Mitigation |
|---|---|---|
| Small models flub multi-partner orchestration within 4 calls / 90 s | Technical | Do the heavy lifting in deterministic site actions; the model only triages and explains. Keep requests short. Pre-test models; have a scripted fallback mode. |
| Judges see fictional providers as a toy | Product | Be explicit that they are demo orgs. Show the kit agentifying a *real public* pantry page in "live URL mode" as a companion. Cite evidence. Optionally, get one real local org's permission (stretch). |
| Rules-as-data over-simplify real eligibility | Product / ethics | Three outcomes (eligible / maybe / not), never "denied". Always show "confirm with provider". |
| Peer prompt injection from a provider network | Security | Treat partner text as untrusted. Eligibility comes from the profile JSON evaluated in code, not from partner prose. Mention it per spec §5. |
| Sensitive-data framing (DV survivors, immigration) | Security / ethics | Store nothing server-side; provide a clear-data button; never send raw facts; no analytics scripts; strict CSP. |
| Publisher-funded LLM cost abuse | Implementation | Worker caps per IP and per day; BYOK fallback. |
| Similar entry appears late | Competitive | Lead with the reusable profile + evaluator + spec proposal, which are harder to copy quickly than an app. |
| Cross-origin bridge quirks on real hosting | Implementation | Deploy all origins in week 2, not week 6; run `check_partner.mjs` against production URLs. |
| Adoption: orgs won't self-publish | Adoption | The kit is static, free and one folder. 211s or a navigator agency could host provider sites *on behalf of* orgs and still keep per-org origins and ownership. |

## N. Winning thesis

Most of the ~54 public entries either build trust tooling for the agentic web itself, where the lane is already saturated, or agentify a single business. Doorstep instead takes a documented, high-stakes coordination failure and shows that the spec's own primitives fix its root cause:
- the safety net, where a 2025 study found most referred patients never got their need met because listings were wrong about eligibility and capacity;
- the primitives: data-only networks owned by each origin, peer networks running in the user's browser, deny-by-default private context, provider-owned bridges and windows;
- the root cause: truth and trust live with thousands of independent organisations, not with any platform.

It is solo-buildable on the reference runtime in five weeks. It demos in two minutes with a live "change the source, the answer changes" moment. And it contributes a reusable, spec-level extension (eligibility profiles evaluated locally with minimal disclosure) that every future service-providing agentic website can use.

---

## Part 8 — Self-challenge (quality control)

- **Real problem or tech demo?** Real. Peer-reviewed evidence, plus the I&R field's own published critique.
- **Is interop central?** Yes. Remove the per-provider origins and you're back to the stale central directory the evidence condemns.
- **Weekend-replicable?** The chat-plus-three-sites shell, yes. The profile schema, local evaluator, disclosure ledger, live edge capacity and spec write-up, as a coherent whole, are not.
- **Original engineering?** The evaluator, profile schema, ledger, Worker-backed live bridge and egress tests are yours. Be modest and precise about it.
- **Solo-completable?** Yes if scope stays at 4 origins and the deterministic core comes first.
- **Full value in 2 minutes?** Yes (script above).
- **Reusable?** Yes: kit + schema + evaluator.
- **Every mandatory requirement met?** JSON network + manifest (yes), browser runtime (reference copy), user interface (yes), optional LLM settings UI (yes), interaction with the website (site actions), with other agentic sites (yes, three), callable by others (bridges). Validate with the official validator when it lands.
- **Weakest point:** originality relative to Second Helping and Overlap is moderate. Mitigate by making the eligibility-profile extension and the disclosure guarantees the headline, not the chat.

---

## Sources

- Devpost challenge page and Official Rules: https://cognizant-agenticweb.devpost.com/ and https://cognizant-agenticweb.devpost.com/rules (read 2 Dec 2026)
- Cognizant announcement (12 Nov 2026): https://www.cognizant.com/us/en/ai-lab/blog/open-agentic-web-challenge
- Official repo, spec MVP Profile 0.3 (18 Nov 2026), README, `linking.md`, `agentic_websites.md` (commit f8a4713, 1 Dec 2026): https://github.com/cognizant-ai-labs/agentic-web
- Spec Q&A on Stage One / spec version / publisher-funded router: https://github.com/cognizant-ai-labs/agentic-web/discussions/54
- Garcia et al., "Understanding, Assessing, and Improving Social Health Resource Referrals in Healthcare Organizations", *Health Services Research* (2025): https://onlinelibrary.wiley.com/doi/full/10.1111/1475-6773.14466
- One Degree, "Can AI Fix the Fractured Information & Referral Technology Ecosystem?" (31 Mar 2025): https://about.1degree.org/can-ai-fix-ir-ecosystem/
- 211.org About Us: https://211.org/about-us
- UCSF SIREN Community Resource Referral Platforms guide: https://sirenetwork.ucsf.edu/sites/default/files/wysiwyg/Community-Resource-Referral-Platforms-Guide.pdf
- Michigan 211 provider update policy: https://mi211.org/?p=122 ; Helpline Center database guidelines: https://www.helplinecenter.org/wp-content/uploads/HLCRD-Guidelines-to-be-in-the-211-Helpline-Resource-Database.pdf
- findhelp Medicaid public comment on NC closed-loop system: https://1115publiccomments.medicaid.gov/jfe/file/F_3RgSKEj2yY4k1bD
- Open Referral HSDS 3.0: https://openreferral.readthedocs.io/en/latest/hsds/hsds_faqs.html
- Beeck Center, Benefit Eligibility Rules as Code: https://beeckcenter.georgetown.edu/wp-content/uploads/2022/02/Benefit-Eligibility-Rules.pdf ; PolicyEngine / OpenFisca: https://digitalgovernmenthub.org/publications/policyengine/
- Mozilla.ai Otari: https://otari.ai/
