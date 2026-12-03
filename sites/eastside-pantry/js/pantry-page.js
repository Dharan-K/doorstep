// Eastside Community Pantry: the page. It shows the services, who each is for, this
// week's slots and the simulated request form, and keeps them in step with the slot book.
import { PantryData } from "./pantry-data.js";
import { PickupBook } from "./pickup-book.js";

/**
 * The page object. The page's own buttons and form call these same methods, so any
 * other caller (such as an assistant) follows exactly the same rules.
 */
export class PantryPage {
  /**
   * :param doc: The document to render into.
   */
  constructor(doc) {
    this.doc = doc;
    this.book = new PickupBook();
    this.latest = null;
  }

  /** Render everything and wire the form. */
  start() {
    this.renderServices();
    this.renderSlots();
    this.renderWalkIn();
    this.renderFacts();
    this.renderSlotChoices();
    const form = this.doc.getElementById("request-form");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitFromForm();
    });
  }

  /**
   * Everything the page shows, as plain data.
   *
   * :return: The state.
   */
  getState() {
    const form = this.doc.getElementById("request-form");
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
      slots: this.book.slots(),
      walkIn: PantryData.WALK_IN.map((entry) => ({ ...entry, serviceName: PantryData.service(entry.service).name })),
      facts: { ...PantryData.FACTS },
      requestForm: {
        slotId: form.elements.slot.value || null,
        householdSize: Number(form.elements.household.value) || null,
      },
      latestSimulatedRequest: this.latest,
    };
  }

  /**
   * Fill the request form, without sending it. The person can change it on the page.
   *
   * :param slotId: The slot id.
   * :param householdSize: The household size.
   * :return: {ok: false, reason} when refused, or {ok: true, requestForm}.
   */
  fillRequestForm(slotId, householdSize) {
    const reason = this.book.problem({ slotId: slotId, householdSize: householdSize });
    if (reason) {
      return { ok: false, reason: reason };
    }
    const form = this.doc.getElementById("request-form");
    form.elements.slot.value = slotId;
    form.elements.household.value = String(householdSize);
    return { ok: true, requestForm: { slotId: slotId, householdSize: householdSize } };
  }

  /**
   * Check a simulated request without making it.
   *
   * :param request: {slotId, householdSize}.
   * :return: {ok: false, reason} or {ok: true, lines}.
   */
  checkRequest(request) {
    const reason = this.book.problem(request);
    if (reason) {
      return { ok: false, reason: reason };
    }
    return { ok: true, lines: this.book.summaryLines(request) };
  }

  /**
   * Make a simulated pickup request and show its receipt.
   *
   * :param request: {slotId, householdSize}.
   * :return: {ok: false, reason} or the simulated receipt.
   */
  requestPickup(request) {
    const receipt = this.book.request(request);
    if (receipt.ok) {
      this.latest = receipt;
      this.renderSlots();
      this.renderSlotChoices();
      this.renderReceipt(receipt);
    }
    return receipt;
  }

  /** Read the page's form and make the request, showing any refusal under it. */
  submitFromForm() {
    const form = this.doc.getElementById("request-form");
    const request = {
      slotId: form.elements.slot.value,
      householdSize: Number(form.elements.household.value),
    };
    const result = this.requestPickup(request);
    const error = this.doc.getElementById("request-error");
    error.textContent = result.ok ? "" : result.reason;
    error.hidden = result.ok;
  }

  /** Show each service with who it is for. */
  renderServices() {
    const list = this.doc.getElementById("services");
    list.replaceChildren(...PantryData.SERVICES.map((service) => {
      const card = this.element("article", "", "card");
      card.append(
        this.element("h3", service.name),
        this.element("p", service.summary),
        this.labelled("Who can use it", service.who),
        this.labelled("What to bring", service.bring),
        this.labelled("How to get it", service.booking === "slot" ? "Request a pickup slot below." : "Walk in, no slot needed."),
      );
      return card;
    }));
  }

  /** Show this week's slots with remaining places. */
  renderSlots() {
    const body = this.doc.getElementById("slot-rows");
    body.replaceChildren(...this.book.slots().map((slot) => {
      const row = this.doc.createElement("tr");
      row.append(
        this.element("td", slot.serviceName),
        this.element("td", slot.day),
        this.element("td", slot.time),
        this.element("td", slot.full ? "Full" : String(slot.remaining)),
      );
      return row;
    }));
  }

  /** Show the walk-in times. */
  renderWalkIn() {
    const list = this.doc.getElementById("walk-in");
    list.replaceChildren(...PantryData.WALK_IN.map((entry) => this.element("li", `${PantryData.service(entry.service).name}: ${entry.day}, ${entry.time}`)));
  }

  /** Show the address, phone, hours, languages and access. */
  renderFacts() {
    const list = this.doc.getElementById("facts");
    const labels = { address: "Address", phone: "Phone", hours: "Office hours", languages: "Languages", access: "Access" };
    list.replaceChildren(...Object.entries(PantryData.FACTS).flatMap(([key, value]) => [this.element("dt", labels[key]), this.element("dd", value)]));
  }

  /** Offer only slots that still have room in the form's slot list. */
  renderSlotChoices() {
    const select = this.doc.getElementById("request-form").elements.slot;
    const chosen = select.value;
    const options = this.book.slots().filter((slot) => !slot.full).map((slot) => {
      const option = this.doc.createElement("option");
      option.value = slot.id;
      option.textContent = `${slot.serviceName}: ${slot.day} ${slot.time} (${slot.remaining} left)`;
      return option;
    });
    select.replaceChildren(...options);
    if (options.some((option) => option.value === chosen)) {
      select.value = chosen;
    }
  }

  /**
   * Show a simulated receipt, with its fixed "not an application" wording.
   *
   * :param receipt: The receipt from the slot book.
   */
  renderReceipt(receipt) {
    const box = this.doc.getElementById("receipt");
    box.replaceChildren(
      this.element("p", "Simulated — not an application", "badge"),
      this.element("p", `Reference: ${receipt.reference}`),
      this.element("p", `${receipt.service}, ${receipt.slot}, household of ${receipt.householdSize}.`),
      this.element("p", receipt.message),
    );
    box.hidden = false;
  }

  /**
   * :param label: The label.
   * :param text: The value.
   * :return: A paragraph with a bold label.
   */
  labelled(label, text) {
    const line = this.doc.createElement("p");
    line.append(this.element("strong", `${label}: `), this.element("span", text));
    return line;
  }

  /**
   * :param tag: The tag name.
   * :param text: The text.
   * :param className: An optional class.
   * :return: The element.
   */
  element(tag, text, className = "") {
    const element = this.doc.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }
}
