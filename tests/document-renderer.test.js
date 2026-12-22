import test from "node:test";
import assert from "node:assert/strict";
import { createExampleDocument } from "../data/examples.js";
import { migrateDocumentState } from "../data/migrations.js";
import { renderDocument } from "../utils/document-renderer.js";
import { calculateDocumentTotals, formatMoney, roundMoney } from "../utils/money.js";
import { getDocumentWarnings, validateDocument } from "../utils/validation.js";

test("money calculations round line items and percentage amounts to cents", () => {
  const document = createExampleDocument();
  document.items = [
    { id: "a", description: "Thirds", quantity: 3, unitPrice: 0.1 },
    { id: "b", description: "Another", quantity: 1, unitPrice: 0.1 }
  ];
  document.discountRate = 10;
  document.taxRate = 8.25;

  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(-1.005), -1.01);
  assert.deepEqual(calculateDocumentTotals(document), {
    lineAmounts: [0.3, 0.1],
    subtotal: 0.4,
    discount: 0.04,
    tax: 0.03,
    total: 0.39
  });
});

test("currency display uses stable English formatting", () => {
  assert.equal(formatMoney(2450, "USD"), "$2,450.00");
  assert.equal(formatMoney(2450, "EUR"), "€2,450.00");
  assert.equal(roundMoney(1.6, "JPY"), 2);
  assert.equal(formatMoney(2450, "JPY"), "¥2,450");
  for (const currency of [
    "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF", "NZD", "SGD", "INR",
    "MXN", "BRL", "SEK", "NOK", "DKK", "PLN", "CNY", "HKD", "ZAR", "AED", "KRW"
  ]) {
    assert.doesNotThrow(() => formatMoney(2450.55, currency), currency);
  }
  assert.throws(() => roundMoney(Number.POSITIVE_INFINITY), /finite numbers/);
  assert.throws(() => roundMoney(1e14), /precision/);
  assert.throws(() => calculateDocumentTotals({
    items: [{ quantity: -1, unitPrice: 10 }],
    discountRate: 0,
    taxRate: 0,
    currency: "USD"
  }), /cannot be negative/);
  assert.throws(() => roundMoney(Number.NaN), /finite numbers/);
  assert.throws(() => calculateDocumentTotals({
    items: [{ quantity: Number.NaN, unitPrice: 10 }],
    discountRate: 0,
    taxRate: 0,
    currency: "USD"
  }), /finite numbers/);
});

test("empty item and payment tables render cleanly and only show non-blocking warnings", () => {
  const invoice = createExampleDocument("invoice");
  invoice.items = [];
  assert.deepEqual(validateDocument(invoice), []);
  assert.deepEqual(calculateDocumentTotals(invoice), {
    lineAmounts: [],
    subtotal: 0,
    discount: 0,
    tax: 0,
    total: 0
  });
  assert.match(renderDocument(invoice), /No line items added\./);
  assert.deepEqual(getDocumentWarnings(invoice), ["No line items are listed. You can still export this document."]);

  const contract = createExampleDocument("contract");
  contract.paymentSchedule = [];
  assert.deepEqual(validateDocument(contract), []);
  assert.match(renderDocument(contract), /No payment milestones listed\./);
  assert.deepEqual(getDocumentWarnings(contract), ["No payment milestones are listed. You can still export this contract."]);

  contract.paymentSchedule = createExampleDocument("contract").paymentSchedule.slice(0, 1);
  assert.deepEqual(validateDocument(contract), []);
  assert.match(getDocumentWarnings(contract)[0], /total 40%, not 100%.*does not block export/);
});

test("maximum supported user text renders without truncation or markup interpretation", () => {
  const quote = createExampleDocument("quote");
  quote.quoteScope = `${"x".repeat(9998)}<&`;
  quote.items = [{ id: "long", description: "x".repeat(1000), quantity: 1, unitPrice: 0 }];
  const html = renderDocument(quote);
  assert.ok(html.includes(`${"x".repeat(9998)}&lt;&amp;`));
  assert.ok(html.includes("x".repeat(1000)));
});

test("invoice and quote templates include their required sections and totals", () => {
  const invoice = createExampleDocument("invoice");
  const invoiceHTML = renderDocument(invoice);
  assert.match(invoiceHTML, /Payment notes/);
  assert.match(invoiceHTML, /Total due/);
  assert.match(invoiceHTML, /document--minimal_clean/);

  const quote = createExampleDocument("quote");
  const quoteHTML = renderDocument(quote);
  assert.match(quoteHTML, /Project scope/);
  assert.match(quoteHTML, /Offer valid through/);
  assert.match(quoteHTML, /Investment breakdown/);

  quote.templateStyle = "executive_pro";
  assert.match(renderDocument(quote), /document--executive_pro/);
});

test("freelance contract template includes scope, deliverables, payment and signatures", () => {
  const contract = createExampleDocument("contract");
  const html = renderDocument(contract);

  assert.deepEqual(validateDocument(contract), []);
  assert.match(html, /Freelance Contract/);
  assert.match(html, /Scope of work/);
  assert.match(html, /Deliverables/);
  assert.match(html, /payment schedule/i);
  assert.match(html, /Due date/);
  assert.match(html, /\d{4}-\d\d-\d\d/);
  assert.match(html, /Freelancer signature/);
  assert.match(html, /Client signature/);
  assert.match(html, /Total contract value: <strong>\$2,450\.00<\/strong>/);
  assert.match(html, /Project start deposit<\/td>\s*<td>[^<]+<\/td>\s*<td class="numeric">40%<\/td>\s*<td class="numeric">\$980\.00<\/td>/);
});

test("version one saved documents migrate to the current document schema", () => {
  const previous = createExampleDocument();
  previous.schemaVersion = 1;
  delete previous.templateStyle;
  delete previous.paymentNotes;
  delete previous.quoteValidDays;
  delete previous.quoteScope;
  delete previous.contractScope;
  delete previous.contractValue;
  delete previous.deliverables;
  delete previous.paymentSchedule;

  const migrated = migrateDocumentState(previous);
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.templateStyle, "minimal_clean");
  assert.deepEqual(migrated.paymentSchedule, []);
  assert.deepEqual(migrated.partyProfiles, []);
  assert.deepEqual(validateDocument(migrated), []);
});
