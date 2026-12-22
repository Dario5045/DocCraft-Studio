export const MAX_SAFE_MONEY_AMOUNT = Number.MAX_SAFE_INTEGER / 100;

function currencyFractionDigits(currency = "USD") {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

export function roundMoney(amount, currency = "USD") {
  if (!Number.isFinite(amount)) throw new TypeError("Money amounts must be finite numbers.");
  const factor = 10 ** currencyFractionDigits(currency);
  if (Math.abs(amount) > Number.MAX_SAFE_INTEGER / factor) {
    throw new RangeError("Money amount exceeds the supported calculation precision.");
  }
  const sign = amount < 0 ? -1 : 1;
  const rounded = sign * Math.round((Math.abs(amount) + Number.EPSILON) * factor) / factor;
  if (!Number.isFinite(rounded)) throw new RangeError("Money amount exceeds the supported calculation range.");
  return rounded;
}

export function formatMoney(amount, currency) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(roundMoney(amount, currency));
  } catch {
    return `${currency} ${roundMoney(amount).toFixed(2)}`;
  }
}

export function calculateLineAmount(quantity, unitPrice, currency = "USD") {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) {
    throw new TypeError("Line item quantity and unit price must be finite numbers.");
  }
  if (quantity < 0 || unitPrice < 0) {
    throw new RangeError("Line item quantity and unit price cannot be negative.");
  }
  return roundMoney(quantity * unitPrice, currency);
}

export function calculateDocumentTotals(documentState) {
  if (!Array.isArray(documentState.items)) throw new TypeError("Document items must be a list.");
  if (!Number.isFinite(documentState.discountRate) || !Number.isFinite(documentState.taxRate)) {
    throw new TypeError("Tax and discount rates must be finite numbers.");
  }
  const currency = documentState.currency;
  const lineAmounts = documentState.items.map((item) => calculateLineAmount(item.quantity, item.unitPrice, currency));
  const subtotal = roundMoney(lineAmounts.reduce((sum, amount) => sum + amount, 0), currency);
  const discount = roundMoney(subtotal * documentState.discountRate / 100, currency);
  const taxableAmount = roundMoney(subtotal - discount, currency);
  const tax = roundMoney(taxableAmount * documentState.taxRate / 100, currency);

  return {
    lineAmounts,
    subtotal,
    discount,
    tax,
    total: roundMoney(taxableAmount + tax, currency)
  };
}
