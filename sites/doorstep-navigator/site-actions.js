// The Doorstep navigator's model-callable actions.
//
// PRIVACY RULE (revision R1): nothing in this file, or anything it imports, may read the
// visitor's details or the eligibility results. It imports only public modules.
// tests/navigator.test.mjs fails if this file's import graph reaches js/private-state.js.
//
// SPEC RULE (Phase 3A, MVP §3.1/§5): the model gets NO write tools here. The pinned runtime
// asks the visitor to confirm only "irreversible" actions (runtime/runner.js: website
// actions); a "write" action would run with no confirmation, which the spec does not allow.
// Provider answers reach the plan from the runtime's own trace instead (runtime-adapter.js),
// so the model has no authority to write anything on this page.
import { PROVIDERS } from "./js/providers.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.categoriesAction());
  }

  static categoriesAction() {
    return {
      name: "get_service_categories",
      description: "Read the provider sites this navigator can ask, with what each offers, its network tool name and its public page link. Public facts only: it never includes the visitor's details or which services fit them. Call it before asking providers.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        providers: PROVIDERS.map((provider) => ({
          provider: provider.key,
          name: provider.label,
          offers: provider.offers,
          tool: provider.key,
          page: provider.page,
        })),
        note: "The page shows the visitor which services fit them and what each provider answered. You cannot see that and must not guess it.",
      }),
    };
  }
}

export const registerActions = SiteActions.registerActions;
