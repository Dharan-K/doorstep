// The Doorstep navigator's model-callable actions.
//
// PRIVACY RULE (revision R1): nothing in this file, or anything it imports, may read the
// visitor's details or the eligibility results. It imports only public modules.
// tests/navigator.test.mjs fails if this file's import graph reaches js/private-state.js.
import { PROVIDERS } from "./js/providers.js";
import { recordProviderAnswer } from "./js/plan-inputs.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.categoriesAction());
    actions.register(SiteActions.addAnswerAction());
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
        note: "The page shows the visitor which services fit them. You cannot see that and must not guess it.",
      }),
    };
  }

  static addAnswerAction() {
    return {
      name: "add_provider_answer",
      description: "Call it only when the visitor asks for help, after a provider answered. Add a short summary of that provider's PUBLIC answer (what it offers, places left, times, what to bring) to the plan on the visitor's page. Never include the visitor's details, names, income, household or whether they qualify. Returns a fixed acknowledgement.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["provider", "summary"],
        properties: {
          provider: { type: "string", enum: PROVIDERS.map((provider) => provider.key), description: "Provider key from website_get_service_categories." },
          summary: { type: "string", minLength: 1, maxLength: 600, description: "Two or three plain sentences from the provider's public answer." },
        },
      },
      execute: (args) => {
        recordProviderAnswer(args.provider, args.summary);
        return { ok: true, message: "Added to the plan the visitor sees." };
      },
    };
  }
}

export const registerActions = SiteActions.registerActions;
