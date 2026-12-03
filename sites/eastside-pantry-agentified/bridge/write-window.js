// The SIMULATED pickup request the Eastside Community Pantry shares with other agent
// sites. bridge-actions.js registers it.
//
// A partner's write runs in a window on this site that the visitor sees, not in the
// partner's page. This module shows there what will happen and a form for the visitor's
// own details, with the site's stylesheet. The calling assistant gets back only a
// simulated reference and what was requested, never what the visitor typed.
// Nothing is sent or stored: the window keeps the request only until it closes.
import { PickupBook } from "../js/pickup-book.js";
import { PantryData } from "../js/pantry-data.js";

/**
 * The pantry's slot book under the names this window expects.
 */
class SiteStore extends PickupBook {
  /**
   * Check the details typed in this window.
   *
   * :param request: The request.
   * :param details: {firstName}.
   * :return: Errors by field name, empty when all is fine.
   */
  detailErrors(request, details) {
    const errors = {};
    const reason = this.problem(request);
    if (reason && reason.startsWith("Household size")) {
      errors.householdSize = reason;
    } else if (reason) {
      errors.request = reason;
    }
    if (!details.firstName.trim()) {
      errors.firstName = "Type a first name, or any name you like. It stays in this window.";
    }
    return errors;
  }

  /**
   * Check only the slot, before the visitor has typed the household size here.
   *
   * :param request: {slotId}.
   * :return: null, or the reason the slot cannot be requested.
   */
  slotProblem(request) {
    return this.problem({ slotId: request.slotId, householdSize: 1 });
  }

  /**
   * The lines shown before the visitor types anything: slot, what to bring, simulation.
   *
   * :param request: {slotId}.
   * :return: Plain sentences.
   */
  slotLines(request) {
    const [slot, , bring, note] = this.summaryLines({ slotId: request.slotId, householdSize: 1 });
    return [slot, bring, note];
  }

  /**
   * Make the simulated request.
   *
   * :param request: The request.
   * :return: The simulated receipt, with a summary line.
   */
  submit(request) {
    const receipt = this.request(request);
    // The summary goes back to the calling assistant, so it names the slot only: the
    // household size the visitor typed here stays in this window.
    return { ...receipt, summary: `${receipt.service}, ${receipt.slot}` };
  }
}

/**
 * Shares one write, made in one call, with the rules the page's own form uses.
 *
 * The window starts a fresh store, like a fresh page, so it cannot see what the visitor
 * did on the site's page, such as a basket. A site with no server keeps the change only
 * in this window. A real site sends it to its own server in submit.
 */
export class WriteWindow {
  /**
   * The sites allowed to make this write, as exact origins with the port. Never "*".
   * The Doorstep navigator: its local development origin until it is hosted.
   */
  static CALLERS = [
    "http://localhost:8180",
  ];

  /**
   * The visitor's own details, which the agents never see. A first name only, shown back
   * in this window. It is not sent anywhere.
   */
  static FIELDS = [
    {
      name: "firstName",
      label: "First name (stays in this window)",
      type: "text",
      autocomplete: "given-name",
      maxLength: 40,
    },
    {
      name: "householdSize",
      label: "People in your household (stays in this window)",
      type: "number",
      autocomplete: "off",
      maxLength: 2,
    },
  ];

  static SITE_NAME = PantryData.NAME;

  /** The fixed button wording for a simulated request (R3). */
  static CONFIRM_LABEL = "Create simulated request";

  /** The fixed banner every window shows (R3). */
  static BANNER = "DEMO ORGANISATION — this form is a simulation. Nothing you enter is sent anywhere or stored after this window closes, and no application is created.";

  /**
   * Describe the shared write.
   *
   * :return: The action definition.
   */
  static definition() {
    return {
      name: "request_pantry_pickup",
      description: "Create a SIMULATED pickup request at Eastside Community Pantry for one slot. It is not an application: nothing is sent and no one will contact the visitor. Call website_get_pantry_state first and use a slot id with places left. A window opens on the pantry's site, where the visitor checks it and types their own first name and household size there, so never ask for names, contact details or household details. It returns only once the visitor has confirmed or cancelled there. Returns a DEMO-EP- reference with simulated true and what was requested, or ok false with the pantry's reason, such as the visitor cancelling.",
      // "irreversible" for a change the visitor cannot undo, such as a booking or an order,
      // or "write" for one they can. A partner's write opens this window either way.
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: WriteWindow.CALLERS,
      // The form below shows the change and asks the visitor to confirm or cancel, so the
      // bridge's generic dialog of the raw arguments is not needed.
      confirmsInWindow: true,
      // Only what the agent knows: the slot and the household size. Never names, emails,
      // phone numbers or addresses.
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: [
          "slotId",
        ],
        properties: {
          slotId: {
            type: "string",
            // An enum of real ids stops the model from inventing slots.
            enum: PantryData.slotIds(),
            description: "Slot id from website_get_pantry_state, with places left.",
          },
        },
      },
      execute: WriteWindow.start,
    };
  }

  /**
   * Check the request with the site's rules, then ask the visitor in this window.
   *
   * :param args: The validated request.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A refusal now, or a promise of the result or the visitor's cancel.
   */
  static start(args, context) {
    const store = new SiteStore();
    // A slot the site would refuse gets no form, only the site's reason. The household
    // size is typed in this window, so the agent never needs to know it.
    const problem = store.slotProblem(args);
    if (problem) {
      return {
        ok: false,
        reason: problem,
      };
    }
    const state = {
      store: store,
      request: args,
      caller: WriteWindow.hostOf(context?.callerOrigin),
      done: false,
    };
    return new Promise(WriteWindow.showForm.bind(null, state));
  }

  /**
   * Show what will happen and the details form, and wait for the visitor.
   *
   * :param state: The store, the request, the caller and whether the form is done.
   * :param resolve: Resolves the action with its result.
   */
  static showForm(state, resolve) {
    state.resolve = resolve;
    document.title = WriteWindow.SITE_NAME;
    WriteWindow.addStyles();
    const box = WriteWindow.element("main", "");
    box.append(
      WriteWindow.intro(state),
      WriteWindow.summaryCard(state),
      WriteWindow.form(state, box),
    );
    document.body.append(WriteWindow.header(), box);
    state.form.elements[WriteWindow.FIELDS[0].name].focus();
  }

  /**
   * Add the site's stylesheet to the page head.
   */
  static addStyles() {
    // Resolved from this module, so the bridge page's own location does not matter.
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    // The pantry's own stylesheet.
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
  }

  /**
   * Make the site's header, with its name, so the visitor sees whose window this is.
   *
   * :return: The header element.
   */
  static header() {
    const header = document.createElement("header");
    header.append(WriteWindow.element("span", WriteWindow.SITE_NAME, "brand"));
    return header;
  }

  /**
   * Say which site asked for this, and where the visitor's details go.
   *
   * :param state: The window's state, with the caller's host.
   * :return: The intro section.
   */
  static intro(state) {
    const intro = WriteWindow.element("section", "", "intro");
    const banner = WriteWindow.element("p", WriteWindow.BANNER, "sim-note");
    banner.id = "simulation-banner";
    banner.setAttribute("role", "note");
    intro.append(
      banner,
      WriteWindow.element("h1", "Request a pickup slot (simulation)"),
      WriteWindow.element("p", `The assistant on ${state.caller} asked us to do this for you. Type your first name here, not in the chat. When you confirm, its chat gets a simulated reference and what was requested, not your name.`),
    );
    return intro;
  }

  /**
   * Show what will happen and what it costs, with the site's own terms.
   *
   * :param state: The window's state, with the store and the request.
   * :return: The summary section.
   */
  static summaryCard(state) {
    const card = WriteWindow.element("section", "", "panel");
    card.setAttribute("aria-label", "What you are confirming");
    // The slot book's own lines: slot, what to bring, and that this is a simulation.
    for (const line of state.store.slotLines(state.request)) {
      card.append(WriteWindow.element("p", line));
    }
    return card;
  }

  /**
   * Make the details form, with the confirm button and Cancel.
   *
   * :param state: The window's state. The form and its error lines are stored on it.
   * :param box: The window's content, replaced once the visitor confirms or cancels.
   * :return: The form.
   */
  static form(state, box) {
    const form = WriteWindow.element("form", "", "panel");
    form.noValidate = true;
    state.form = form;
    state.messages = {};
    // A problem with the request itself, found when the visitor confirms, shows first.
    state.messages.request = WriteWindow.message("request");
    state.messages.request.setAttribute("role", "alert");
    const fieldset = document.createElement("fieldset");
    fieldset.append(WriteWindow.element("legend", "Your details"));
    for (const field of WriteWindow.FIELDS) {
      fieldset.append(WriteWindow.field(state, field));
    }
    const confirmButton = WriteWindow.element("button", WriteWindow.CONFIRM_LABEL);
    confirmButton.type = "submit";
    const cancelButton = WriteWindow.element("button", "Cancel", "secondary");
    cancelButton.type = "button";
    const actions = WriteWindow.element("div", "", "actions");
    actions.append(confirmButton, cancelButton);
    form.append(state.messages.request, fieldset, actions);
    form.addEventListener("submit", WriteWindow.submit.bind(null, state, box));
    cancelButton.addEventListener("click", WriteWindow.cancel.bind(null, state, box));
    return form;
  }

  /**
   * Make one labelled input with its error line.
   *
   * :param state: The window's state. The field's error line is stored on it.
   * :param field: The field from FIELDS.
   * :return: The field's wrapper.
   */
  static field(state, field) {
    const id = `write-${field.name}`;
    const wrap = WriteWindow.element("div", "", "field");
    const label = WriteWindow.element("label", field.label);
    label.htmlFor = id;
    const input = document.createElement("input");
    input.id = id;
    input.name = field.name;
    input.type = field.type;
    input.autocomplete = field.autocomplete;
    input.maxLength = field.maxLength;
    input.required = true;
    state.messages[field.name] = WriteWindow.message(field.name);
    input.setAttribute("aria-describedby", state.messages[field.name].id);
    wrap.append(label, input, state.messages[field.name]);
    return wrap;
  }

  /**
   * Check the details with the site's rules, and make the change when they pass.
   *
   * :param state: The window's state, with the form, the store and the resolver.
   * :param box: The window's content, replaced once the change is made.
   * :param event: The submit event.
   */
  static submit(state, box, event) {
    event.preventDefault();
    if (state.done) {
      return;
    }
    const details = {};
    for (const field of WriteWindow.FIELDS) {
      details[field.name] = state.form.elements[field.name].value;
    }
    // The household size comes from this window, never from the agent.
    const request = { slotId: state.request.slotId, householdSize: Number.parseInt(details.householdSize, 10) };
    // The slot book's own check of the request, plus the first-name field.
    const errors = state.store.detailErrors(request, details);
    WriteWindow.showErrors(state, errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    // The same slot-book call the page's own form makes. Simulated: nothing is sent.
    const done = state.store.submit(request, details);
    state.done = true;
    box.replaceChildren(WriteWindow.confirmation(state, done));
    state.resolve(WriteWindow.result(done));
  }

  /**
   * Show each error under its field, mark the field invalid, and focus the first one.
   *
   * :param state: The window's state, with the form and its error lines.
   * :param errors: The store's errors by field name, empty when all is fine.
   */
  static showErrors(state, errors) {
    let first = null;
    for (const name of Object.keys(state.messages)) {
      const text = errors[name] || "";
      state.messages[name].textContent = text;
      state.messages[name].hidden = !text;
      const input = state.form.elements[name];
      if (input) {
        input.setAttribute("aria-invalid", text ? "true" : "false");
        if (text && !first) {
          first = input;
        }
      }
    }
    first?.focus();
  }

  /**
   * Show the simulated receipt in this window, with its fixed "not an application" words.
   *
   * :param state: The window's state, with the caller's host.
   * :param done: The store's result, with its reference.
   * :return: The confirmation section.
   */
  static confirmation(state, done) {
    const box = WriteWindow.element("section", "", "receipt");
    box.append(
      WriteWindow.element("p", "Simulated — not an application", "badge"),
      WriteWindow.element("h2", "Simulated request created"),
      WriteWindow.element("p", `Reference: ${done.reference}`),
      WriteWindow.element("p", done.summary),
      WriteWindow.element("p", done.message),
      WriteWindow.element("p", `This window closes now. The chat on ${state.caller} gets the reference, not your name.`),
    );
    return box;
  }

  /**
   * End the action without a change, after the visitor clicks Cancel.
   *
   * :param state: The resolver, the caller's host and whether the form is done.
   * :param box: The window's content.
   */
  static cancel(state, box) {
    if (state.done) {
      return;
    }
    state.done = true;
    const notice = WriteWindow.element("section", "", "panel");
    notice.append(
      WriteWindow.element("h2", "Cancelled"),
      WriteWindow.element("p", `Nothing was done. This window closes now, and the chat on ${state.caller} carries on.`),
    );
    box.replaceChildren(notice);
    state.resolve({
      ok: false,
      reason: "The visitor cancelled in this site's window. Nothing was done.",
    });
  }

  /**
   * Describe the result for the calling assistant. It leaves out what the visitor typed:
   * that stays in this site's window.
   *
   * :param done: The store's result.
   * :return: The reference and what was done.
   */
  static result(done) {
    // The reference and what was requested. Never the visitor's details. The wording is
    // fixed here, so no model writes what a receipt means (R3).
    return {
      ok: true,
      simulated: true,
      reference: done.reference,
      summary: done.summary,
      message: done.message,
      note: "Simulated request reference. It is not an application, booking or confirmation of service. The visitor typed their first name and household size in this site's window, which has now closed; neither is included here.",
    };
  }

  /**
   * Give the host of the calling site, for the window's text.
   *
   * :param origin: The caller's origin from the bridge, if any.
   * :return: The host, or "another site" when the origin is missing or not a URL.
   */
  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  /**
   * Make an element with text and an optional class.
   *
   * :param tag: The tag name.
   * :param text: The text.
   * :param className: The class, or "" for none.
   * :return: The element.
   */
  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }

  /**
   * Make a hidden error line for one field.
   *
   * :param name: The field's name, for the line's id.
   * :return: The element.
   */
  static message(name) {
    const line = WriteWindow.element("p", "", "field-error");
    line.id = `write-${name}-error`;
    line.hidden = true;
    return line;
  }
}
