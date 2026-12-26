import { renderDocument } from "../utils/document-renderer.js";
import { escapeHTML } from "../utils/html.js";
import { calculateDocumentTotals, formatMoney } from "../utils/money.js";
import { PRO_CONFIG } from "../data/pro-config.js";
import { DOCUMENT_LIMITS, getDocumentWarnings, validateDocument } from "../utils/validation.js";
import {
  PRO_PASS_TYPES,
  validateActivationCode
} from "../utils/pro-activation.js";
import { createDocumentStore } from "./state/store.js";

const byId = (id) => document.getElementById(id);
const form = byId("document-form");
const status = byId("app-status");
const validation = byId("validation");
const preview = byId("preview");
const entries = byId("entries");
const clauses = byId("clauses");
const paymentSchedule = byId("payment-schedule");
const profilePicker = byId("profile-picker");
const proDialog = byId("pro-dialog");
const SESSION_LICENSE_KEY = "doccraft-studio.verified-license";
let proDialogOpener = null;

function reportStorageError(error) {
  status.textContent = `Local document storage warning: ${error.message}`;
}

let storage;
try {
  storage = window.localStorage;
} catch (error) {
  reportStorageError(error);
}

const store = createDocumentStore({ storage, onStorageError: reportStorageError });
let activeLicense = null;
let licenseExpiryTimer = null;

function updateDocument(updater) {
  try {
    store.update(updater);
    if (status.textContent.startsWith("Document change was not saved:")) status.textContent = "";
    return true;
  } catch (error) {
    status.textContent = `Document change was not saved: ${error.message}`;
    return false;
  }
}

function openProDialog(event) {
  if (proDialog.open) return;
  proDialogOpener = event.currentTarget;
  proDialog.showModal();
  byId("close-pro").focus();
}

function closeProDialog() {
  if (proDialog.open) proDialog.close();
}

function restoreProDialogFocus() {
  const opener = proDialogOpener;
  proDialogOpener = null;
  if (opener && opener.isConnected && !opener.disabled && opener.getClientRects().length > 0) {
    opener.focus();
  } else {
    byId("open-pro").focus();
  }
}

function setField(name, value) {
  return updateDocument((documentState) => {
    const path = name.split(".");
    let target = documentState;
    while (path.length > 1) target = target[path.shift()];
    const key = path[0];
    target[key] = ["taxRate", "discountRate", "quoteValidDays", "contractValue"].includes(name) ? Number(value) : value;
  });
}

function updateNumericInput(field, updater) {
  if (!updateDocument(updater)) {
    field.setCustomValidity("This value exceeds a supported document calculation limit.");
    field.setAttribute("aria-invalid", "true");
  }
}

function syncFieldValue(field, value) {
  if (!field || field.value === String(value)) return;
  const previousMessage = field.validationMessage;
  field.value = value;
  field.setCustomValidity("");
  field.removeAttribute("aria-invalid");
  if (status.textContent === previousMessage) status.textContent = "";
}

function renderEntries(documentState) {
  const rowsMatch = entries.children.length === documentState.items.length &&
    documentState.items.every((item, index) => entries.children[index].dataset.entryId === item.id);
  if (!rowsMatch) {
    entries.replaceChildren();
    documentState.items.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "entry-row";
      row.dataset.entryId = item.id;
      row.innerHTML = `
        <label>Description<input data-item="${index}" data-field="description" maxlength="${DOCUMENT_LIMITS.description}" required></label>
        <label>Quantity<input data-item="${index}" data-field="quantity" type="number" min="0.01" max="1000000" step="any"></label>
        <label>Unit price<input data-item="${index}" data-field="unitPrice" type="number" min="0" max="1000000000000" step="any"></label>
        <button type="button" data-remove-item="${index}" aria-label="Remove line item ${index + 1}">Remove</button>`;
      entries.append(row);
    });
  }
  documentState.items.forEach((item, index) => {
    for (const [key, value] of Object.entries(item)) {
      const field = entries.querySelector(`[data-item="${index}"][data-field="${key}"]`);
      syncFieldValue(field, value);
    }
    const removeButton = entries.querySelector(`[data-remove-item="${index}"]`);
    if (removeButton) removeButton.setAttribute("aria-label", `Remove line item ${index + 1}`);
  });
}

function renderClauses(documentState) {
  const rowsMatch = clauses.children.length === documentState.clauses.length &&
    documentState.clauses.every((clause, index) => clauses.children[index].dataset.clauseId === clause.id);
  if (!rowsMatch) {
    clauses.replaceChildren();
    documentState.clauses.forEach((clause, index) => {
      const row = document.createElement("div");
      row.className = "clause-row";
      row.dataset.clauseId = clause.id;
      row.innerHTML = `
        <label>Title<input data-clause="${index}" data-field="title" maxlength="${DOCUMENT_LIMITS.shortText}" aria-required="true"></label>
        <button type="button" data-remove-clause="${index}" aria-label="Remove clause ${index + 1}">Remove</button>
        <label>Clause text<textarea data-clause="${index}" data-field="body" rows="3" maxlength="5000" aria-required="true"></textarea></label>`;
      clauses.append(row);
    });
  }
  documentState.clauses.forEach((clause, index) => {
    for (const [key, value] of Object.entries(clause)) {
      const field = clauses.querySelector(`[data-clause="${index}"][data-field="${key}"]`);
      syncFieldValue(field, value);
    }
    const removeButton = clauses.querySelector(`[data-remove-clause="${index}"]`);
    if (removeButton) removeButton.setAttribute("aria-label", `Remove clause ${index + 1}`);
  });
}

function renderPaymentSchedule(documentState) {
  const rowsMatch = paymentSchedule.children.length === documentState.paymentSchedule.length &&
    documentState.paymentSchedule.every((payment, index) => paymentSchedule.children[index].dataset.paymentId === payment.id);
  if (!rowsMatch) {
    paymentSchedule.replaceChildren();
    documentState.paymentSchedule.forEach((payment, index) => {
      const row = document.createElement("div");
      row.className = "payment-row";
      row.dataset.paymentId = payment.id;
      row.innerHTML = `
        <label>Milestone<input data-payment="${index}" data-field="milestone" maxlength="${DOCUMENT_LIMITS.shortText}" required></label>
        <label>Due date<input data-payment="${index}" data-field="dueDate" type="date" required></label>
        <label>Percentage<input data-payment="${index}" data-field="percentage" type="number" min="0" max="100" step="0.01"></label>
        <button type="button" data-remove-payment="${index}" aria-label="Remove payment milestone ${index + 1}">Remove</button>`;
      paymentSchedule.append(row);
    });
  }
  documentState.paymentSchedule.forEach((payment, index) => {
    for (const [key, value] of Object.entries(payment)) {
      const field = paymentSchedule.querySelector(`[data-payment="${index}"][data-field="${key}"]`);
      syncFieldValue(field, value);
    }
    const removeButton = paymentSchedule.querySelector(`[data-remove-payment="${index}"]`);
    if (removeButton) removeButton.setAttribute("aria-label", `Remove payment milestone ${index + 1}`);
  });
}

function render(documentState) {
  byId("document-type").value = documentState.documentType;
  for (const [name, value] of Object.entries({
    number: documentState.number,
    currency: documentState.currency,
    issueDate: documentState.issueDate,
    dueDate: documentState.dueDate,
    templateStyle: documentState.templateStyle,
    paymentNotes: documentState.paymentNotes,
    quoteValidDays: documentState.quoteValidDays,
    quoteScope: documentState.quoteScope,
    contractScope: documentState.contractScope,
    contractValue: documentState.contractValue,
    "issuer.name": documentState.issuer.name,
    "issuer.email": documentState.issuer.email,
    "issuer.address": documentState.issuer.address,
    "issuer.taxId": documentState.issuer.taxId,
    "client.name": documentState.client.name,
    "client.email": documentState.client.email,
    "client.address": documentState.client.address,
    taxRate: documentState.taxRate,
    discountRate: documentState.discountRate
  })) {
    const field = form.elements.namedItem(name);
    syncFieldValue(field, value);
  }

  const isContract = documentState.documentType === "contract";
  const isQuote = documentState.documentType === "quote";
  const isPro = documentState.mode === "pro_unlocked";
  form.elements.namedItem("quoteScope").required = isQuote;
  form.elements.namedItem("contractScope").required = isContract;
  const executiveOption = form.elements.namedItem("templateStyle").querySelector('option[value="executive_pro"]');
  executiveOption.disabled = !isPro;
  byId("pro-style-locked").hidden = isPro;
  byId("add-entry").disabled = documentState.items.length >= DOCUMENT_LIMITS.items;
  byId("add-clause").disabled = documentState.clauses.length >= DOCUMENT_LIMITS.clauses;
  byId("add-payment").disabled = documentState.paymentSchedule.length >= DOCUMENT_LIMITS.payments;
  byId("entries-section").hidden = isContract;
  byId("clauses-section").hidden = !isContract;
  byId("rates-fieldset").hidden = isContract;
  byId("due-date-field").hidden = isContract;
  byId("payment-notes-field").hidden = documentState.documentType !== "invoice";
  byId("quote-fields").hidden = !isQuote;
  byId("contract-fields").hidden = !isContract;
  const deliverablesField = form.elements.namedItem("deliverables");
  const deliverablesValue = documentState.deliverables.join("\n");
  syncFieldValue(deliverablesField, deliverablesValue);
  renderEntries(documentState);
  renderClauses(documentState);
  renderPaymentSchedule(documentState);
  renderProfiles(documentState);
  renderProStatus(documentState);
  preview.innerHTML = renderDocument(documentState);

  const errors = validateDocument(documentState);
  const warnings = getDocumentWarnings(documentState);
  validation.innerHTML = `${errors.length
    ? `<strong>Complete or correct these fields before exporting:</strong><ul>${errors.map((error) => `<li>${escapeHTML(error)}</li>`).join("")}</ul>`
    : "<p>Document is ready to export.</p>"}${warnings.map((warning) =>
    `<p class="validation-warning">${escapeHTML(warning)}</p>`).join("")}`;
}

function renderProfiles(documentState) {
  const selectedProfile = profilePicker.value;
  profilePicker.replaceChildren(new Option("Select a saved profile", ""));
  documentState.partyProfiles.forEach((profile) => {
    const option = new Option(profile.name, profile.id);
    profilePicker.add(option);
  });
  if (documentState.partyProfiles.some((profile) => profile.id === selectedProfile)) {
    profilePicker.value = selectedProfile;
  }

  const locked = documentState.mode !== "pro_unlocked";
  byId("profile-lock-note").textContent = locked
    ? "Unlock Pro to save and reuse multiple issuer and client profiles."
    : "Profiles are saved only in this browser and are included in its local storage.";
  byId("profile-name").disabled = locked;
  byId("save-profile").disabled = locked || documentState.partyProfiles.length >= DOCUMENT_LIMITS.profiles;
  profilePicker.disabled = locked || documentState.partyProfiles.length === 0;
  byId("apply-profile").disabled = locked || !profilePicker.value;
  byId("delete-profile").disabled = locked || !profilePicker.value;
}

function renderProStatus(documentState) {
  const unlocked = documentState.mode === "pro_unlocked";
  const proStatus = byId("pro-status");
  byId("open-pro").textContent = unlocked ? "Pro active" : "Unlock Pro";
  if (unlocked) {
    proStatus.classList.add("is-active");
    proStatus.classList.remove("is-inactive");
    const passLabel = PRO_PASS_TYPES[activeLicense.passType].label;
    const expiryLabel = activeLicense.expiresAt
      ? ` Expires ${new Date(activeLicense.expiresAt).toLocaleString("en-US")}.`
      : " No expiration.";
    proStatus.textContent = `Active ${passLabel} Pro pass.${expiryLabel}`;
  } else {
    proStatus.classList.add("is-inactive");
    proStatus.classList.remove("is-active");
    proStatus.textContent = "No active Pro pass.";
  }
}

function configureCheckout() {
  const checkout = byId("qvapay-checkout");
  const checkoutCard = byId("qvapay-card");
  const note = byId("checkout-setup-note");
  const checkoutInstructions = byId("checkout-instructions");
  const passType = byId("pro-pass-type").value;
  const pass = PRO_PASS_TYPES[passType];
  const codeExamples = {
    "24h": "DCS-24H-AB12-CD34-EF56",
    "7d": "DCS-7D-AB12-CD34-EF56",
    lifetime: "DCS-LIFE-AB12-CD34-EF56"
  };
  byId("activation-code").placeholder = codeExamples[passType];
  checkoutInstructions.textContent = PRO_CONFIG.checkoutInstructions;
  checkout.disabled = false;
  checkoutCard.classList.add("is-ready");
  checkoutCard.classList.remove("is-unconfigured", "has-error");
  note.textContent = `A secure QvaPay checkout will be created for the ${pass.label} pass.`;
}

async function openCheckout() {
  const checkout = byId("qvapay-checkout");
  if (checkout.disabled) return;

  const note = byId("checkout-setup-note");
  const checkoutCard = byId("qvapay-card");
  checkout.disabled = true;
  checkout.setAttribute("aria-busy", "true");
  note.textContent = "Creating your secure QvaPay checkout...";
  try {
    const response = await fetch(PRO_CONFIG.apiEndpoints.createCheckout, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: byId("pro-pass-type").value })
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("The checkout service returned an invalid response.");
    }
    if (!response.ok) throw new Error(result.error || "The checkout service could not create an invoice.");

    if (typeof result.checkoutUrl !== "string") {
      throw new Error("The checkout service did not return a valid QvaPay URL.");
    }
    const destination = new URL(result.checkoutUrl);
    if (destination.protocol !== "https:" || destination.username || destination.password || destination.port ||
      !["qvapay.com", "www.qvapay.com"].includes(destination.hostname)) {
      throw new Error("The checkout service returned an untrusted QvaPay URL.");
    }
    checkoutCard.classList.remove("has-error", "is-unconfigured");
    checkoutCard.classList.add("is-ready");
    note.textContent = "Checkout opened. After payment, return to this page to activate your license.";
    window.location.assign(destination.href);
  } catch (error) {
    checkoutCard.classList.add("has-error");
    checkoutCard.classList.remove("is-ready");
    note.textContent = `Checkout could not be created: ${error.message}`;
  } finally {
    checkout.disabled = false;
    checkout.removeAttribute("aria-busy");
  }
}

function setActivationMessage(message, type = "") {
  const activationMessage = byId("activation-message");
  activationMessage.textContent = message;
  activationMessage.classList.toggle("is-error", type === "error");
  activationMessage.classList.toggle("is-success", type === "success");
}

function isVerifiedLicense(response, passType) {
  if (!response || response.valid !== true || response.plan !== passType) return false;
  if (passType === "lifetime") return response.expiresAt === null;
  const expiry = Date.parse(response.expiresAt);
  return Number.isFinite(expiry) && expiry > Date.now();
}

async function requestLicenseVerification(code) {
  const response = await fetch(PRO_CONFIG.apiEndpoints.verifyLicense, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code })
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The license service returned an invalid response.");
  }
  if (!response.ok) {
    throw new Error(result.error || "The license service could not verify this code.");
  }
  return result;
}

function saveSessionLicense(code) {
  try {
    window.sessionStorage.setItem(SESSION_LICENSE_KEY, code);
    return true;
  } catch {
    return false;
  }
}

function clearSessionLicense() {
  try {
    window.sessionStorage.removeItem(SESSION_LICENSE_KEY);
  } catch {
    return false;
  }
  return true;
}

function scheduleLicenseExpiry() {
  if (licenseExpiryTimer !== null) clearTimeout(licenseExpiryTimer);
  if (!activeLicense || activeLicense.expiresAt === null) return;
  licenseExpiryTimer = setTimeout(() => {
    activeLicense = null;
    clearSessionLicense();
    store.setMode("free");
    setActivationMessage("Your Pro pass has expired.", "error");
  }, Math.max(0, Date.parse(activeLicense.expiresAt) - Date.now()));
}

async function activateLicense() {
  const codeField = byId("activation-code");
  const button = byId("activate-code");
  const validationResult = validateActivationCode(codeField.value, byId("pro-pass-type").value);
  if (!validationResult.valid) {
    setActivationMessage(validationResult.error, "error");
    codeField.setAttribute("aria-invalid", "true");
    codeField.focus();
    return;
  }

  codeField.removeAttribute("aria-invalid");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  setActivationMessage("Verifying your license…");
  try {
    const result = await requestLicenseVerification(validationResult.normalizedCode);
    if (!isVerifiedLicense(result, validationResult.passType)) {
      setActivationMessage("This license is invalid, expired, or does not match the selected pass.", "error");
      codeField.setAttribute("aria-invalid", "true");
      return;
    }

    activeLicense = { passType: result.plan, expiresAt: result.expiresAt };
    store.setMode("pro_unlocked");
    scheduleLicenseExpiry();
    const sessionSaved = saveSessionLicense(validationResult.normalizedCode);
    codeField.value = "";
    setActivationMessage(
      sessionSaved
        ? "License verified. Pro is active for this browser tab."
        : "License verified. Pro is active for this session; it will need verification again after reload.",
      "success"
    );
  } catch (error) {
    setActivationMessage(`License verification failed: ${error.message}`, "error");
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

async function restoreSessionLicense() {
  let code;
  try {
    code = window.sessionStorage.getItem(SESSION_LICENSE_KEY);
  } catch {
    return;
  }
  if (!code) return;

  const passType = Object.keys(PRO_PASS_TYPES).find((type) => validateActivationCode(code, type).valid);
  if (!passType) {
    clearSessionLicense();
    setActivationMessage("The saved license code is invalid. Enter the code again to activate Pro.", "error");
    return;
  }

  byId("pro-pass-type").value = passType;
  configureCheckout();
  try {
    const result = await requestLicenseVerification(code);
    if (!isVerifiedLicense(result, passType)) {
      clearSessionLicense();
      setActivationMessage("The saved Pro pass is invalid or has expired.", "error");
      return;
    }
    activeLicense = { passType: result.plan, expiresAt: result.expiresAt };
    store.setMode("pro_unlocked");
    scheduleLicenseExpiry();
    setActivationMessage("Your Pro pass has been verified for this browser tab.", "success");
  } catch (error) {
    setActivationMessage(`Could not restore the Pro pass: ${error.message}`, "error");
  }
}

function createId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function addItem() {
  if (store.getState().items.length >= DOCUMENT_LIMITS.items) return;
  updateDocument((documentState) => {
    documentState.items.push({ id: `item-${Date.now()}`, description: "", quantity: 1, unitPrice: 0 });
  });
}

function addClause() {
  if (store.getState().clauses.length >= DOCUMENT_LIMITS.clauses) return;
  updateDocument((documentState) => {
    documentState.clauses.push({ id: `clause-${Date.now()}`, title: "", body: "" });
  });
}

async function downloadHTML() {
  if (!canExport()) return;
  const documentState = store.getState();
  const stylesheetURL = new URL("../styles/document-templates.css", import.meta.url);
  const stylesheet = await fetch(stylesheetURL).then((response) => {
    if (!response.ok) throw new Error(`Could not load document styles (${response.status}).`);
    return response.text();
  });
  const content = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHTML(documentState.number || "DocCraft document")}</title><style>${stylesheet}</style></head><body>${renderDocument(documentState)}</body></html>`;
  const url = URL.createObjectURL(new Blob([content], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  const filename = (documentState.number || "doccraft-document").replace(/[<>:"/\\|?*\x00-\x1F]/g, "-");
  link.download = `${filename}.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  status.textContent = "HTML document downloaded.";
}

function createDocumentSummary(documentState) {
  const totals = calculateDocumentTotals(documentState);
  const typeLabel = {
    invoice: "Invoice",
    quote: "Quote",
    contract: "Freelance Contract"
  }[documentState.documentType];
  const lines = [
    `${typeLabel}: ${documentState.number || "Untitled"}`,
    `Issue date: ${documentState.issueDate || "—"}`,
    `From: ${documentState.issuer.name || "—"}`,
    `To: ${documentState.client.name || "—"}`
  ];

  if (documentState.documentType === "invoice") {
    lines.push(`Due date: ${documentState.dueDate || "—"}`);
  } else if (documentState.documentType === "quote") {
    lines.push(`Offer validity: ${documentState.quoteValidDays} days`);
  } else {
    lines.push(`Contract value: ${formatMoney(documentState.contractValue, documentState.currency)}`);
    lines.push("Payment schedule:");
    documentState.paymentSchedule.forEach((payment) => {
      const amount = documentState.contractValue * payment.percentage / 100;
      lines.push(`- ${payment.milestone || "Milestone"} | ${payment.dueDate || "—"} | ${payment.percentage}% | ${formatMoney(amount, documentState.currency)}`);
    });
  }

  if (documentState.items.length) {
    lines.push("Line items:");
    documentState.items.forEach((item, index) => {
      lines.push(`- ${item.description || "Item"} | ${item.quantity} × ${formatMoney(item.unitPrice, documentState.currency)} | ${formatMoney(totals.lineAmounts[index], documentState.currency)}`);
    });
  }

  if (documentState.documentType !== "contract") {
    lines.push(`Subtotal: ${formatMoney(totals.subtotal, documentState.currency)}`);
    lines.push(`Discount: ${formatMoney(totals.discount, documentState.currency)}`);
    lines.push(`Tax: ${formatMoney(totals.tax, documentState.currency)}`);
    lines.push(`${documentState.documentType === "invoice" ? "Total due" : "Estimated total"}: ${formatMoney(totals.total, documentState.currency)}`);
  }

  return lines.join("\n");
}

function canExport() {
  if (!form.reportValidity()) {
    form.querySelectorAll(":invalid").forEach((field) => field.setAttribute("aria-invalid", "true"));
    status.textContent = "Please correct the highlighted form fields before exporting.";
    return false;
  }
  const errors = validateDocument(store.getState());
  if (errors.length) {
    status.textContent = "Please correct the validation messages before exporting.";
    return false;
  }
  return true;
}

async function copyDocumentSummary() {
  if (!navigator.clipboard || !navigator.clipboard.writeText) {
    throw new Error("Clipboard access is unavailable in this browser context.");
  }
  await navigator.clipboard.writeText(createDocumentSummary(store.getState()));
  status.textContent = "Document summary copied to clipboard.";
}

function duplicateDocument() {
  const current = store.getState();
  const label = current.number || current.documentType;
  const confirmed = window.confirm(
    `Create a working copy of "${label}"? The copy will replace the current editor document. Cancel to leave it unchanged.`
  );
  if (!confirmed) return;

  const suffix = " (Copy)";
  const baseNumber = current.number || `New ${current.documentType}`;
  const number = `${baseNumber.slice(0, DOCUMENT_LIMITS.documentNumber - suffix.length)}${suffix}`;
  if (updateDocument((documentState) => { documentState.number = number; })) {
    status.textContent = `Working copy created as "${number}".`;
  }
}

function validateNumericInput(field) {
  const previousMessage = field.validationMessage;
  field.setCustomValidity("");
  const fieldLabel = field.closest("label")?.childNodes[0]?.textContent.trim() || field.name || field.dataset.field || "This value";
  let message = "";
  if (field.value.trim() === "" || !Number.isFinite(Number(field.value))) {
    message = `${fieldLabel} must be a valid number.`;
  } else if (field.validity.rangeUnderflow || field.validity.rangeOverflow || field.validity.stepMismatch || field.validity.badInput) {
    message = field.validationMessage;
  }
  field.setCustomValidity(message);
  if (message) {
    field.setAttribute("aria-invalid", "true");
    status.textContent = message;
  } else {
    field.removeAttribute("aria-invalid");
    if (status.textContent === previousMessage) status.textContent = "";
  }
  return !message;
}

function validateDeliverablesInput(field) {
  const previousMessage = field.validationMessage;
  const deliverables = field.value.split(/\r?\n/);
  let message = "";
  if (deliverables.length > DOCUMENT_LIMITS.deliverables) {
    message = `Use no more than ${DOCUMENT_LIMITS.deliverables} deliverables.`;
  } else {
    const longIndex = deliverables.findIndex((deliverable) => deliverable.length > DOCUMENT_LIMITS.description);
    if (longIndex !== -1) {
      message = `Deliverable ${longIndex + 1} must be ${DOCUMENT_LIMITS.description} characters or fewer.`;
    }
  }
  field.setCustomValidity(message);
  if (message) {
    field.setAttribute("aria-invalid", "true");
    status.textContent = message;
  } else {
    field.removeAttribute("aria-invalid");
    if (status.textContent === previousMessage) status.textContent = "";
  }
  return !message;
}

form.addEventListener("input", (event) => {
  const field = event.target;
  if (field.type === "number" && !validateNumericInput(field)) return;
  if (field.matches("input, select, textarea") && field.type !== "number") {
    if (field.validity.valid) field.removeAttribute("aria-invalid");
    else field.setAttribute("aria-invalid", "true");
  }
  if (field.matches("[data-item]")) {
    const index = Number(field.dataset.item);
    const key = field.dataset.field;
    const updater = (documentState) => {
      documentState.items[index][key] = key === "description" ? field.value : Number(field.value);
    };
    if (field.type === "number") updateNumericInput(field, updater);
    else updateDocument(updater);
    return;
  }
  if (field.matches("[data-clause]")) {
    const index = Number(field.dataset.clause);
    const key = field.dataset.field;
    updateDocument((documentState) => {
      documentState.clauses[index][key] = field.value;
    });
    return;
  }
  if (field.matches("[data-payment]")) {
    const index = Number(field.dataset.payment);
    const key = field.dataset.field;
    const updater = (documentState) => {
      documentState.paymentSchedule[index][key] = key === "percentage" ? Number(field.value) : field.value;
    };
    if (field.type === "number") updateNumericInput(field, updater);
    else updateDocument(updater);
    return;
  }
  if (field.name === "deliverables") {
    if (!validateDeliverablesInput(field)) return;
    updateDocument((documentState) => {
      documentState.deliverables = field.value.split(/\r?\n/);
    });
    return;
  }
  if (field.name === "templateStyle") return;
  if (field.name) {
    if (!setField(field.name, field.value) && field.type === "number") {
      field.setCustomValidity("This value exceeds a supported document calculation limit.");
    }
  }
});

entries.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-item]");
  if (!button) return;
  updateDocument((documentState) => documentState.items.splice(Number(button.dataset.removeItem), 1));
});

clauses.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-clause]");
  if (!button) return;
  updateDocument((documentState) => documentState.clauses.splice(Number(button.dataset.removeClause), 1));
});

paymentSchedule.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-payment]");
  if (!button) return;
  updateDocument((documentState) => documentState.paymentSchedule.splice(Number(button.dataset.removePayment), 1));
});

byId("document-type").addEventListener("change", (event) => {
  try {
    store.setDocumentType(event.target.value);
  } catch (error) {
    status.textContent = `Document type could not be changed: ${error.message}`;
  }
});
byId("load-example").addEventListener("click", () => {
  store.loadExample();
  if (status.textContent.startsWith("Document change was not saved:")) status.textContent = "";
});
byId("reset-document").addEventListener("click", () => {
  store.reset();
  if (status.textContent.startsWith("Document change was not saved:")) status.textContent = "";
  else if (!status.textContent.startsWith("Local document storage warning:")) status.textContent = "New blank document created.";
});
byId("add-entry").addEventListener("click", addItem);
byId("add-clause").addEventListener("click", addClause);
byId("add-payment").addEventListener("click", () => {
  if (store.getState().paymentSchedule.length >= DOCUMENT_LIMITS.payments) return;
  updateDocument((documentState) => {
    documentState.paymentSchedule.push({ id: `payment-${Date.now()}`, milestone: "", dueDate: "", percentage: 0 });
  });
});
byId("download-html").addEventListener("click", () => {
  downloadHTML().catch((error) => { status.textContent = `HTML export failed: ${error.message}`; });
});
byId("copy-summary").addEventListener("click", () => {
  copyDocumentSummary().catch((error) => { status.textContent = `Could not copy summary: ${error.message}`; });
});
byId("duplicate-document").addEventListener("click", duplicateDocument);
byId("print-document").addEventListener("click", () => {
  if (!canExport()) return;
  window.print();
});

byId("open-pro").addEventListener("click", openProDialog);
byId("preview-unlock-pro").addEventListener("click", openProDialog);
byId("close-pro").addEventListener("click", closeProDialog);
byId("qvapay-checkout").addEventListener("click", () => {
  openCheckout().catch((error) => {
    byId("qvapay-card").classList.add("has-error");
    byId("checkout-setup-note").textContent = `Could not open QvaPay checkout: ${error.message}`;
  });
});
proDialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && proDialog.open) {
    event.preventDefault();
    closeProDialog();
  }
});
proDialog.addEventListener("close", restoreProDialogFocus);
proDialog.addEventListener("click", (event) => {
  const bounds = proDialog.getBoundingClientRect();
  const clickedOutside = event.clientX < bounds.left || event.clientX > bounds.right ||
    event.clientY < bounds.top || event.clientY > bounds.bottom;
  if (event.target === proDialog || clickedOutside) closeProDialog();
});
byId("pro-pass-type").addEventListener("change", configureCheckout);
byId("activate-code").addEventListener("click", activateLicense);
byId("activation-code").addEventListener("input", (event) => {
  event.target.removeAttribute("aria-invalid");
  if (byId("activation-message").classList.contains("is-error")) setActivationMessage("");
});
byId("profile-picker").addEventListener("change", () => renderProfiles(store.getState()));
byId("save-profile").addEventListener("click", () => {
  const documentState = store.getState();
  const name = byId("profile-name").value.trim();
  if (documentState.mode !== "pro_unlocked") {
    status.textContent = "Unlock Pro to save party profiles.";
    return;
  }
  if (!name) {
    status.textContent = "Enter a name for this profile.";
    byId("profile-name").focus();
    return;
  }
  if (documentState.partyProfiles.length >= DOCUMENT_LIMITS.profiles) {
    status.textContent = `You can save up to ${DOCUMENT_LIMITS.profiles} profiles on this browser.`;
    return;
  }
  if (documentState.partyProfiles.some((profile) => profile.name.toLowerCase() === name.toLowerCase())) {
    status.textContent = "A profile with this name already exists.";
    return;
  }
  const saved = updateDocument((next) => {
    next.partyProfiles.push({
      id: createId("profile"),
      name,
      issuer: { ...next.issuer },
      client: { ...next.client }
    });
  });
  if (saved) status.textContent = `Saved profile "${name}" on this browser.`;
});
byId("apply-profile").addEventListener("click", () => {
  const profile = store.getState().partyProfiles.find((entry) => entry.id === profilePicker.value);
  if (!profile) {
    status.textContent = "Select a saved profile first.";
    return;
  }
  const applied = updateDocument((documentState) => {
    documentState.issuer = { ...profile.issuer };
    documentState.client = { ...profile.client };
  });
  if (applied) status.textContent = `Applied profile "${profile.name}".`;
});
byId("delete-profile").addEventListener("click", () => {
  const profile = store.getState().partyProfiles.find((entry) => entry.id === profilePicker.value);
  if (!profile) return;
  const deleted = updateDocument((documentState) => {
    documentState.partyProfiles = documentState.partyProfiles.filter((entry) => entry.id !== profile.id);
  });
  if (deleted) status.textContent = `Deleted profile "${profile.name}" from this browser.`;
});
form.elements.namedItem("templateStyle").addEventListener("change", (event) => {
  try {
    store.setTemplateStyle(event.target.value);
  } catch (error) {
    status.textContent = error.message;
  }
});
configureCheckout();
if (store.getState().mode === "pro_unlocked") store.setMode("free");
store.subscribe(render);
render(store.getState());
restoreSessionLicense();
