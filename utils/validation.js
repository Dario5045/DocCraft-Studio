import { MAX_SAFE_MONEY_AMOUNT } from "./money.js";

const DOCUMENT_TYPES = new Set(["invoice", "quote", "contract"]);
const MODES = new Set(["free", "pro_unlocked"]);
const TEMPLATE_STYLES = new Set(["minimal_clean", "executive_pro"]);
const CURRENCIES = new Set([
  "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF", "NZD", "SGD", "INR",
  "MXN", "BRL", "SEK", "NOK", "DKK", "PLN", "CNY", "HKD", "ZAR", "AED", "KRW"
]);

export const DOCUMENT_LIMITS = Object.freeze({
  documentNumber: 100,
  name: 200,
  email: 254,
  address: 2000,
  taxId: 100,
  shortText: 200,
  description: 1000,
  longText: 10000,
  notes: 5000,
  id: 120,
  items: 500,
  clauses: 100,
  payments: 100,
  deliverables: 100,
  profiles: 50
});

function isBoundedString(value, maximum) {
  return typeof value === "string" && value.length <= maximum;
}

function hasOnlyKeys(value, allowedKeys) {
  return value && typeof value === "object" &&
    Object.keys(value).every((key) => allowedKeys.includes(key));
}

function isParty(value, includeTaxId) {
  return Boolean(
    value && typeof value === "object" &&
    hasOnlyKeys(value, includeTaxId ? ["name", "email", "address", "taxId"] : ["name", "email", "address"]) &&
    isBoundedString(value.name, DOCUMENT_LIMITS.name) &&
    isBoundedString(value.email, DOCUMENT_LIMITS.email) &&
    isBoundedString(value.address, DOCUMENT_LIMITS.address) &&
    (!includeTaxId || isBoundedString(value.taxId, DOCUMENT_LIMITS.taxId))
  );
}

function hasSafeItemTotals(items) {
  let subtotal = 0;
  for (const item of items) {
    const lineAmount = item.quantity * item.unitPrice;
    if (!Number.isFinite(lineAmount) || lineAmount < 0 || lineAmount > MAX_SAFE_MONEY_AMOUNT) return false;
    subtotal += lineAmount;
    if (!Number.isFinite(subtotal) || subtotal > MAX_SAFE_MONEY_AMOUNT / 2 - DOCUMENT_LIMITS.items) return false;
  }
  return true;
}

export function isDocumentState(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    hasOnlyKeys(value, [
      "schemaVersion", "mode", "templateStyle", "partyProfiles", "documentType", "number", "issueDate",
      "dueDate", "currency", "issuer", "client", "taxRate", "discountRate", "paymentNotes", "quoteValidDays",
      "quoteScope", "contractScope", "contractValue", "deliverables", "paymentSchedule", "items", "clauses"
    ]) &&
    value.schemaVersion === 3 &&
    DOCUMENT_TYPES.has(value.documentType) &&
    MODES.has(value.mode) &&
    TEMPLATE_STYLES.has(value.templateStyle) &&
    (value.mode === "pro_unlocked" || value.templateStyle === "minimal_clean") &&
    isBoundedString(value.number, DOCUMENT_LIMITS.documentNumber) &&
    CURRENCIES.has(value.currency) &&
    isBoundedString(value.issueDate, 10) &&
    isBoundedString(value.dueDate, 10) &&
    isParty(value.issuer, true) &&
    isParty(value.client, false) &&
    Number.isFinite(value.taxRate) && value.taxRate >= 0 && value.taxRate <= 100 &&
    Number.isFinite(value.discountRate) && value.discountRate >= 0 && value.discountRate <= 100 &&
    isBoundedString(value.paymentNotes, DOCUMENT_LIMITS.notes) &&
    Number.isInteger(value.quoteValidDays) && value.quoteValidDays >= 1 && value.quoteValidDays <= 365 &&
    isBoundedString(value.quoteScope, DOCUMENT_LIMITS.longText) &&
    isBoundedString(value.contractScope, DOCUMENT_LIMITS.longText) &&
    Number.isFinite(value.contractValue) && value.contractValue >= 0 && value.contractValue <= 1_000_000_000_000 &&
    Array.isArray(value.partyProfiles) && value.partyProfiles.length <= DOCUMENT_LIMITS.profiles &&
    value.partyProfiles.every((profile) => profile && hasOnlyKeys(profile, ["id", "name", "issuer", "client"]) &&
      isBoundedString(profile.id, DOCUMENT_LIMITS.id) &&
      isBoundedString(profile.name, DOCUMENT_LIMITS.name) &&
      isParty(profile.issuer, true) && isParty(profile.client, false)) &&
    Array.isArray(value.deliverables) && value.deliverables.length <= DOCUMENT_LIMITS.deliverables &&
    value.deliverables.every((deliverable) => isBoundedString(deliverable, DOCUMENT_LIMITS.description)) &&
    Array.isArray(value.paymentSchedule) && value.paymentSchedule.length <= DOCUMENT_LIMITS.payments &&
    value.paymentSchedule.every((payment) => payment && hasOnlyKeys(payment, ["id", "milestone", "dueDate", "percentage"]) &&
      isBoundedString(payment.id, DOCUMENT_LIMITS.id) &&
      isBoundedString(payment.milestone, DOCUMENT_LIMITS.shortText) && isBoundedString(payment.dueDate, 10) &&
      Number.isFinite(payment.percentage) && payment.percentage >= 0 && payment.percentage <= 100) &&
    Array.isArray(value.items) && value.items.length <= DOCUMENT_LIMITS.items &&
    value.items.every((item) => item && hasOnlyKeys(item, ["id", "description", "quantity", "unitPrice"]) &&
      isBoundedString(item.id, DOCUMENT_LIMITS.id) &&
      isBoundedString(item.description, DOCUMENT_LIMITS.description) &&
      Number.isFinite(item.quantity) && item.quantity >= 0 && item.quantity <= 1_000_000 &&
      Number.isFinite(item.unitPrice) && item.unitPrice >= 0 && item.unitPrice <= 1_000_000_000_000) &&
    hasSafeItemTotals(value.items) &&
    Array.isArray(value.clauses) && value.clauses.length <= DOCUMENT_LIMITS.clauses &&
    value.clauses.every((clause) => clause && hasOnlyKeys(clause, ["id", "title", "body"]) &&
      isBoundedString(clause.id, DOCUMENT_LIMITS.id) &&
      isBoundedString(clause.title, DOCUMENT_LIMITS.shortText) && isBoundedString(clause.body, 5000))
  );
}

export function validateDocument(document) {
  const errors = [];
  const required = [
    ["Document number", document.number],
    ["Issue date", document.issueDate],
    ["Your name", document.issuer.name],
    ["Your email", document.issuer.email],
    ["Client name", document.client.name],
    ["Client email", document.client.email]
  ];

  for (const [label, value] of required) {
    if (!value.trim()) errors.push(`${label} is required.`);
  }
  if (!CURRENCIES.has(document.currency)) errors.push("Choose a supported currency.");

  for (const [label, value] of [["Your email", document.issuer.email], ["Client email", document.client.email]]) {
    if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors.push(`${label} must be a valid email address.`);
  }

  for (const [label, value] of [["Tax rate", document.taxRate], ["Discount", document.discountRate]]) {
    if (!Number.isFinite(value) || value < 0 || value > 100) errors.push(`${label} must be between 0 and 100%.`);
  }

  if (document.documentType === "contract") {
    if (!document.contractScope.trim()) errors.push("Contract scope is required.");
    if (!Number.isFinite(document.contractValue)) errors.push("Contract value must be a valid number.");
    else if (document.contractValue < 0) errors.push("Contract value cannot be negative.");
    if (!document.deliverables.some((deliverable) => deliverable.trim())) errors.push("Add at least one deliverable.");
    document.paymentSchedule.forEach((payment, index) => {
      if (!payment.milestone.trim()) errors.push(`Payment milestone ${index + 1} needs a description.`);
      if (!payment.dueDate) errors.push(`Payment milestone ${index + 1} needs a due date.`);
      if (!Number.isFinite(payment.percentage) || payment.percentage < 0 || payment.percentage > 100) {
        errors.push(`Payment milestone ${index + 1} must be between 0 and 100%.`);
      }
    });
    if (!document.clauses.length) errors.push("Add at least one contract clause.");
    document.clauses.forEach((clause, index) => {
      if (!clause.title.trim() || !clause.body.trim()) errors.push(`Clause ${index + 1} needs a title and text.`);
    });
  } else {
    if (document.documentType === "quote") {
      if (!document.quoteScope.trim()) errors.push("Quote scope is required.");
      if (!Number.isInteger(document.quoteValidDays) || document.quoteValidDays < 1 || document.quoteValidDays > 365) {
        errors.push("Offer validity must be between 1 and 365 days.");
      }
    }
    document.items.forEach((item, index) => {
      if (!item.description.trim()) errors.push(`Line item ${index + 1} needs a description.`);
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) errors.push(`Line item ${index + 1} needs a quantity greater than zero.`);
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) errors.push(`Line item ${index + 1} needs a non-negative unit price.`);
    });
  }

  return errors;
}

export function getDocumentWarnings(document) {
  const warnings = [];
  if (document.documentType !== "contract" && Array.isArray(document.items) && document.items.length === 0) {
    warnings.push("No line items are listed. You can still export this document.");
  }
  if (document.documentType === "contract" && Array.isArray(document.paymentSchedule)) {
    if (document.paymentSchedule.length === 0) {
      warnings.push("No payment milestones are listed. You can still export this contract.");
    } else if (document.paymentSchedule.every((payment) => Number.isFinite(payment.percentage))) {
      const total = Math.round(document.paymentSchedule.reduce((sum, payment) => sum + payment.percentage, 0) * 100) / 100;
      if (total !== 100) {
        warnings.push(`Payment milestones total ${total}%, not 100%. This does not block export.`);
      }
    }
  }
  return warnings;
}
