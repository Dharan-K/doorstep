// Binds the "Your details" form to private-state.js. After saving, the inputs are cleared
// and only the NAMES of saved fields are shown, so the values do not stay in the DOM.
// The form carries data-nsdeploy-ignore, so the runtime never treats it as a host form.
import { clearDetails, filledFields, setDetails } from "./private-state.js";

const LABELS = {
  area: "district",
  household_size: "household size",
  monthly_income: "monthly income",
  children_under_3: "children under 3",
  case_type: "kind of legal problem",
  notes: "situation notes",
};

/**
 * Read the form into typed values. Empty inputs are left out.
 *
 * :param form: The details form.
 * :return: The values.
 */
export function readDetailsForm(form) {
  const text = (name) => form.elements[name].value.trim();
  const integer = (name) => (text(name) === "" ? undefined : Number.parseInt(text(name), 10));
  const number = (name) => (text(name) === "" ? undefined : Number(text(name)));
  const values = {
    area: text("area") || undefined,
    household_size: integer("household_size"),
    monthly_income: number("monthly_income"),
    children_under_3: integer("children_under_3"),
    case_type: text("case_type") || undefined,
    notes: text("notes") || undefined,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || (typeof value === "number" && !Number.isFinite(value))) {
      delete values[key];
    }
  }
  return values;
}

/**
 * Wire the form, the clear button and the saved-fields line.
 *
 * :param doc: The document.
 */
export function startDetailsPanel(doc) {
  const form = doc.getElementById("details-form");
  const saved = doc.getElementById("details-saved");
  const show = () => {
    const names = filledFields().map((field) => LABELS[field] || field);
    saved.textContent = names.length
      ? `Saved on this device: ${names.join(", ")}. Values are hidden. To change one, enter it again and save.`
      : "Nothing saved yet.";
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    setDetails(readDetailsForm(form));
    form.reset();
    show();
  });
  doc.getElementById("details-clear").addEventListener("click", () => {
    clearDetails();
    form.reset();
    show();
  });
  show();
}
