// Registers the Eastside Community Pantry page's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// Every rule lives in the page's own code (js/pickup-book.js); this file only wraps it.
// Phase 3A (MVP §3.1, §5): no "write" action is offered to the model. The pinned runtime
// confirms only "irreversible" actions, so a write would run with no confirmation. Filling
// the request form stays a human-only control on the page (App.page.fillRequestForm).
import { App } from "./js/app.js";
import { PantryData } from "./js/pantry-data.js";

/**
 * Describes the page's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.requestPickupAction());
  }

  static readStateAction() {
    return {
      name: "get_pantry_state",
      description: "Read the pantry's services with who each one is for and what to bring, this week's pickup slots with places left, walk-in times, the address, phone, hours, languages and access, the page's request form and the latest simulated request. Call it before answering about services, slots or the pantry, and again in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    };
  }

  static requestPickupAction() {
    return {
      name: "request_pickup",
      description: "Create a SIMULATED pickup request for one slot. It is not an application: nothing is sent and no one will contact the visitor. Ask for the household size first; never ask for a name or contact details. In the turn you call it, first call website_get_pantry_state and wait for its result, and use a slot that has places left. The browser asks the visitor to confirm. Returns a DEMO-EP- reference with simulated true, or ok false with the pantry's reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slotId", "householdSize"],
        properties: {
          slotId: { type: "string", enum: PantryData.slotIds(), description: "Slot id from website_get_pantry_state, with places left." },
          householdSize: { type: "integer", minimum: 1, maximum: PantryData.MAX_HOUSEHOLD, description: "How many people live in the household, as the visitor said." },
        },
      },
      execute: (args) => App.page.requestPickup({ slotId: args.slotId, householdSize: args.householdSize }),
    };
  }
}

export const registerActions = SiteActions.registerActions;
