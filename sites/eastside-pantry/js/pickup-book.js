// Eastside Community Pantry: the pickup-slot book and its rules.
// Requests are SIMULATED. They stay in this browser tab's memory, are lost on reload,
// and are never sent anywhere. A reference such as DEMO-EP-7KQ2 is not an application.
import { PantryData } from "./pantry-data.js";

/**
 * Holds this week's slot counts and the simulated pickup requests made in this tab.
 *
 * The page's own form, the page's assistant and the action bridge's window all use these
 * same rules, each with its own fresh book.
 */
export class PickupBook {
  /** Letters for references, without ones that are easy to misread (0/O, 1/I/L). */
  static REFERENCE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

  /** The fixed wording every simulated receipt carries. */
  static SIMULATED_MESSAGE = "Simulated request reference. No application was submitted and no one will contact you.";

  constructor() {
    this.requests = [];
  }

  /**
   * How many places a slot still has.
   *
   * :param slotId: The slot id.
   * :return: The remaining places, or 0 for an unknown slot.
   */
  remaining(slotId) {
    const slot = PantryData.slot(slotId);
    if (!slot) {
      return 0;
    }
    const made = this.requests.filter((request) => request.slotId === slotId).length;
    return Math.max(0, slot.capacity - slot.taken - made);
  }

  /**
   * This week's slots with their service and remaining places.
   *
   * :return: A list of plain slot records.
   */
  slots() {
    return PantryData.SLOTS.map((slot) => ({
      id: slot.id,
      service: slot.service,
      serviceName: PantryData.service(slot.service).name,
      day: slot.day,
      time: slot.time,
      remaining: this.remaining(slot.id),
      full: this.remaining(slot.id) === 0,
    }));
  }

  /**
   * Check a request with the pantry's rules, without changing anything.
   *
   * :param request: {slotId, householdSize}.
   * :return: null when the request is fine, or the reason it is refused.
   */
  problem(request) {
    const slot = PantryData.slot(request?.slotId);
    if (!slot) {
      return "There is no such pickup slot this week.";
    }
    const size = request.householdSize;
    if (!Number.isInteger(size) || size < 1 || size > PantryData.MAX_HOUSEHOLD) {
      return `Household size must be a whole number from 1 to ${PantryData.MAX_HOUSEHOLD}.`;
    }
    if (this.remaining(slot.id) === 0) {
      return `The ${slot.day} ${slot.time} slot is full. Choose another slot.`;
    }
    return null;
  }

  /**
   * The lines a person sees before they confirm a simulated request.
   *
   * :param request: {slotId, householdSize}.
   * :return: A list of plain sentences.
   */
  summaryLines(request) {
    const slot = PantryData.slot(request.slotId);
    const service = PantryData.service(slot.service);
    return [
      `${service.name}: ${slot.day}, ${slot.time}.`,
      `Household size: ${request.householdSize}.`,
      `What to bring: ${service.bring}`,
      "This is a simulation. No application is created and no one will contact you.",
    ];
  }

  /**
   * Make a simulated pickup request after checking it again.
   *
   * :param request: {slotId, householdSize}.
   * :return: {ok: false, reason} when refused, or the simulated receipt.
   */
  request(request) {
    const reason = this.problem(request);
    if (reason) {
      return { ok: false, reason: reason };
    }
    const slot = PantryData.slot(request.slotId);
    const receipt = {
      ok: true,
      simulated: true,
      reference: PickupBook.newReference(),
      service: PantryData.service(slot.service).name,
      slot: `${slot.day} ${slot.time}`,
      householdSize: request.householdSize,
      message: PickupBook.SIMULATED_MESSAGE,
    };
    this.requests.push({ slotId: slot.id, reference: receipt.reference });
    return receipt;
  }

  /**
   * Make a random, non-sequential simulated reference such as DEMO-EP-7KQ2.
   *
   * :return: The reference.
   */
  static newReference() {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const letters = PickupBook.REFERENCE_LETTERS;
    let code = "";
    for (const byte of bytes) {
      code += letters[byte % letters.length];
    }
    return `DEMO-EP-${code}`;
  }
}
