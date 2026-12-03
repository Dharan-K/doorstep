// The actions the Eastside Community Pantry shares with other agent sites, through its
// action bridge. The bridge runs this in a hidden frame on the pantry's own origin, which
// has no page: it reads the pantry's data and rules with a fresh slot book.
// Only the names in agent-manifest.json "actions.agentTools" reach a partner's agents.
import { PantryData } from "../js/pantry-data.js";
import { PickupBook } from "../js/pickup-book.js";
import { WriteWindow } from "./write-window.js";

class BridgeActions {
  /**
   * Every site on the web. Used only for the state read, which returns exactly what the
   * pantry's public page shows: services, rules in plain words, slots, times and contact.
   */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.readStateAction());
    actions.register(WriteWindow.definition());
  }

  static readStateAction() {
    return {
      name: "get_pantry_state",
      description: "Read the pantry's services with who each one is for and what to bring, this week's pickup slots with places left, walk-in times, and the address, phone, hours, languages and access. Changes nothing. Call it before answering about services, slots or the pantry.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readState,
    };
  }

  /**
   * The pantry's public facts, from its own data and a fresh slot book.
   *
   * :return: The same facts the page shows, without one visitor's form or request.
   */
  static readState() {
    const book = new PickupBook();
    return {
      demoNotice: PantryData.DEMO_NOTICE,
      services: PantryData.SERVICES.map((service) => ({
        id: service.id,
        name: service.name,
        summary: service.summary,
        whoCanUseIt: service.who,
        whatToBring: service.bring,
        howToGetIt: service.booking === "slot" ? "Request a pickup slot." : "Walk in, no slot needed.",
      })),
      slots: book.slots(),
      walkIn: PantryData.WALK_IN.map((entry) => ({ ...entry, serviceName: PantryData.service(entry.service).name })),
      facts: { ...PantryData.FACTS },
      page: new URL("../index.html", import.meta.url).href,
    };
  }
}

export const registerActions = BridgeActions.registerActions;
