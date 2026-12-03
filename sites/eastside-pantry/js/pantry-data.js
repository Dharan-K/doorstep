// Eastside Community Pantry: the site's data.
// DEMO ORGANISATION. The pantry, the town of Riverbend, its districts, the phone number
// and every rule figure below are made up for a demonstration. They describe no real
// service.

/**
 * The pantry's services, who each one is for, its pickup slots and the page's facts.
 *
 * Each service keeps its rule twice: in plain words for people ("who") and as data that
 * code can check ("eligibility", JSON Logic over the fields in "requires"). Both come
 * from this one place, so they cannot drift apart.
 */
export class PantryData {
  static NAME = "Eastside Community Pantry";

  static DEMO_NOTICE = "Demo organisation. This pantry, its town and its rules are made up for a demonstration. It is not a real service.";

  /** The districts of the made-up town of Riverbend that the pantry serves. */
  static DISTRICTS = ["east", "harbor", "north"];

  /** Every Riverbend district a visitor can pick, served or not. */
  static ALL_DISTRICTS = ["east", "harbor", "north", "south", "west", "hillside"];

  static SERVICES = [
    {
      id: "weekly_groceries",
      name: "Weekly grocery pickup",
      category: "food",
      summary: "A bag of groceries for your household once a week: tinned and dry food, bread, eggs and fresh vegetables when we have them.",
      who: "Households living in the East, Harbor or North districts with a monthly income at or below $1,500 for one person plus $500 for each additional person (demo rule).",
      requires: ["area", "household_size", "monthly_income"],
      eligibility: {
        and: [
          { in: [{ var: "area" }, ["east", "harbor", "north"]] },
          {
            "<=": [
              { var: "monthly_income" },
              { "+": [1500, { "*": [500, { "-": [{ var: "household_size" }, 1] }] }] },
            ],
          },
        ],
      },
      unmet: "income_or_area_outside_rules",
      documents: [],
      bring: "No ID or proof of income needed. Bring your own bags if you can.",
      booking: "slot",
    },
    {
      id: "baby_supplies",
      name: "Baby supplies",
      category: "family",
      summary: "Nappies, wipes and infant formula for babies and toddlers.",
      who: "Households in the East, Harbor or North districts with at least one child under 3 (demo rule).",
      requires: ["area", "children_under_3"],
      eligibility: {
        and: [
          { in: [{ var: "area" }, ["east", "harbor", "north"]] },
          { ">=": [{ var: "children_under_3" }, 1] },
        ],
      },
      unmet: "no_child_under_3_or_area_outside_rules",
      documents: [],
      bring: "Nothing to bring. Tell us the nappy size when you arrive.",
      booking: "slot",
    },
    {
      id: "fresh_market",
      name: "Free fresh produce market",
      category: "food",
      summary: "An open-air table of donated fruit and vegetables. Take what you need.",
      who: "Everyone. No questions asked.",
      requires: [],
      eligibility: true,
      unmet: "",
      documents: [],
      bring: "Your own bags.",
      booking: "walk_in",
    },
  ];

  /**
   * This week's pickup slots. "taken" is how many requests the slot already holds when
   * the page loads (demo figures); the page adds the requests made in this tab.
   */
  static SLOTS = [
    { id: "tue-am", service: "weekly_groceries", day: "Tuesday", time: "10:00–12:00", capacity: 20, taken: 14 },
    { id: "thu-pm", service: "weekly_groceries", day: "Thursday", time: "16:00–18:00", capacity: 20, taken: 20 },
    { id: "sat-am", service: "weekly_groceries", day: "Saturday", time: "09:00–11:00", capacity: 25, taken: 9 },
    { id: "wed-pm", service: "baby_supplies", day: "Wednesday", time: "13:00–15:00", capacity: 10, taken: 3 },
  ];

  /** Walk-in times for services that need no slot. */
  static WALK_IN = [
    { service: "fresh_market", day: "Friday", time: "15:00–17:00" },
  ];

  static FACTS = {
    address: "12 Ferry Lane, Riverbend (made-up address)",
    phone: "555-0142 (made-up number)",
    hours: "Office open Monday to Friday, 09:00–17:00",
    languages: "English and Spanish at the desk",
    access: "Step-free entrance from Ferry Lane. Seating while you wait.",
  };

  /** The largest household a single request can be for. */
  static MAX_HOUSEHOLD = 12;

  /**
   * Find a service by id.
   *
   * :param id: The service id.
   * :return: The service, or undefined.
   */
  static service(id) {
    return PantryData.SERVICES.find((service) => service.id === id);
  }

  /**
   * Find a slot by id.
   *
   * :param id: The slot id.
   * :return: The slot, or undefined.
   */
  static slot(id) {
    return PantryData.SLOTS.find((slot) => slot.id === id);
  }

  /**
   * Every slot id, for schemas that must not accept made-up slots.
   *
   * :return: The slot ids.
   */
  static slotIds() {
    return PantryData.SLOTS.map((slot) => slot.id);
  }
}
