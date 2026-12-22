import { addDaysToISODate } from "./dates.js";
import { escapeHTML } from "./html.js";
import { calculateDocumentTotals, formatMoney, roundMoney } from "./money.js";

function formattedText(value) {
  return escapeHTML(value || "—").replace(/\n/g, "<br>");
}

function partyCard(label, party) {
  return `<section class="party-card"><p class="eyebrow">${label}</p><h2>${escapeHTML(party.name || "—")}</h2>
    ${party.email ? `<p>${escapeHTML(party.email)}</p>` : ""}
    ${party.address ? `<p>${formattedText(party.address)}</p>` : ""}</section>`;
}

function itemTable(documentState, totals) {
  const rows = documentState.items.length
    ? documentState.items.map((item, index) => `<tr><td>${escapeHTML(item.description || "—")}</td>
      <td class="numeric">${escapeHTML(item.quantity)}</td>
      <td class="numeric">${formatMoney(item.unitPrice, documentState.currency)}</td>
      <td class="numeric">${formatMoney(totals.lineAmounts[index], documentState.currency)}</td></tr>`).join("")
    : '<tr><td class="empty-row" colspan="4">No line items added.</td></tr>';
  return `<table class="line-items"><thead><tr><th scope="col">Description</th><th class="numeric" scope="col">Qty</th>
    <th class="numeric" scope="col">Unit price</th><th class="numeric" scope="col">Amount</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function invoiceMarkup(documentState, totals) {
  return `<div class="document-heading"><div><p class="eyebrow">Payment request</p><h1>Invoice</h1></div>
    <div class="document-number"><span>Invoice no.</span><strong>${escapeHTML(documentState.number || "—")}</strong></div></div>
    <div class="meta-grid"><p><span>Issued</span><strong>${escapeHTML(documentState.issueDate || "—")}</strong></p>
      <p><span>Due date</span><strong>${escapeHTML(documentState.dueDate || "—")}</strong></p></div>
    <div class="party-grid">${partyCard("From", documentState.issuer)}${partyCard("Bill to", documentState.client)}</div>
    ${itemTable(documentState, totals)}
    <div class="totals"><p><span>Subtotal</span><strong>${formatMoney(totals.subtotal, documentState.currency)}</strong></p>
      <p><span>Discount (${escapeHTML(documentState.discountRate)}%)</span><strong>−${formatMoney(totals.discount, documentState.currency)}</strong></p>
      <p><span>Tax (${escapeHTML(documentState.taxRate)}%)</span><strong>${formatMoney(totals.tax, documentState.currency)}</strong></p>
      <p class="grand-total"><span>Total due</span><strong>${formatMoney(totals.total, documentState.currency)}</strong></p></div>
    ${documentState.issuer.taxId ? `<p class="small-note">Tax ID: ${escapeHTML(documentState.issuer.taxId)}</p>` : ""}
    <section class="payment-note"><h2>Payment notes</h2><p>${formattedText(documentState.paymentNotes)}</p></section>`;
}

function quoteMarkup(documentState, totals) {
  const validDate = addDaysToISODate(documentState.issueDate, documentState.quoteValidDays) || "—";
  return `<div class="document-heading"><div><p class="eyebrow">Project proposal</p><h1>Quote</h1></div>
    <div class="document-number"><span>Quote no.</span><strong>${escapeHTML(documentState.number || "—")}</strong></div></div>
    <div class="meta-grid"><p><span>Prepared</span><strong>${escapeHTML(documentState.issueDate || "—")}</strong></p>
      <p><span>Offer valid through</span><strong>${escapeHTML(validDate)}</strong></p></div>
    <div class="party-grid">${partyCard("Prepared by", documentState.issuer)}${partyCard("Prepared for", documentState.client)}</div>
    <section class="scope-block"><p class="eyebrow">Project scope</p><p>${formattedText(documentState.quoteScope)}</p></section>
    <h2 class="section-title">Investment breakdown</h2>${itemTable(documentState, totals)}
    <div class="totals"><p><span>Subtotal</span><strong>${formatMoney(totals.subtotal, documentState.currency)}</strong></p>
      <p><span>Discount (${escapeHTML(documentState.discountRate)}%)</span><strong>−${formatMoney(totals.discount, documentState.currency)}</strong></p>
      <p><span>Tax (${escapeHTML(documentState.taxRate)}%)</span><strong>${formatMoney(totals.tax, documentState.currency)}</strong></p>
      <p class="grand-total"><span>Estimated total</span><strong>${formatMoney(totals.total, documentState.currency)}</strong></p></div>
    <p class="small-note">This quote is valid for ${escapeHTML(documentState.quoteValidDays)} days from the issue date.</p>`;
}

function contractMarkup(documentState) {
  const schedule = documentState.paymentSchedule.map((payment) => {
    const amount = roundMoney(documentState.contractValue * payment.percentage / 100, documentState.currency);
    return `<tr><td>${escapeHTML(payment.milestone)}</td><td>${escapeHTML(payment.dueDate || "—")}</td>
      <td class="numeric">${escapeHTML(payment.percentage)}%</td>
      <td class="numeric">${formatMoney(amount, documentState.currency)}</td></tr>`;
  }).join("");
  const scheduleRows = schedule || '<tr><td class="empty-row" colspan="4">No payment milestones listed.</td></tr>';
  return `<div class="document-heading"><div><p class="eyebrow">Independent services agreement</p><h1>Freelance Contract</h1></div>
    <div class="document-number"><span>Agreement no.</span><strong>${escapeHTML(documentState.number || "—")}</strong></div></div>
    <p class="contract-intro">This agreement is made on <strong>${escapeHTML(documentState.issueDate || "—")}</strong> between:</p>
    <div class="party-grid">${partyCard("Freelancer", documentState.issuer)}${partyCard("Client", documentState.client)}</div>
    <section class="scope-block"><p class="eyebrow">1. Scope of work</p><p>${formattedText(documentState.contractScope)}</p></section>
    <section class="scope-block"><p class="eyebrow">2. Deliverables</p><ul class="deliverables">${documentState.deliverables.filter((entry) => entry.trim()).map((entry) => `<li>${escapeHTML(entry)}</li>`).join("")}</ul></section>
    <section><p class="eyebrow">3. Fees and payment schedule</p><p>Total contract value: <strong>${formatMoney(documentState.contractValue, documentState.currency)}</strong></p>
      <table class="line-items"><thead><tr><th scope="col">Milestone</th><th scope="col">Due date</th><th class="numeric" scope="col">Share</th><th class="numeric" scope="col">Amount</th></tr></thead>
      <tbody>${scheduleRows}</tbody></table></section>
    ${documentState.clauses.length ? `<section class="terms"><p class="eyebrow">4. Additional terms</p><ol>${documentState.clauses.map((clause) =>
    `<li><strong>${escapeHTML(clause.title)}</strong><p>${formattedText(clause.body)}</p></li>`).join("")}</ol></section>` : ""}
    <div class="signature-grid"><section class="signature"><div class="signature-line"></div><strong>${escapeHTML(documentState.issuer.name || "Freelancer")}</strong><span>Freelancer signature</span><span>Date: __________________</span></section>
      <section class="signature"><div class="signature-line"></div><strong>${escapeHTML(documentState.client.name || "Client")}</strong><span>Client signature</span><span>Date: __________________</span></section></div>`;
}

export function renderDocument(documentState) {
  const totals = calculateDocumentTotals(documentState);
  const content = documentState.documentType === "invoice"
    ? invoiceMarkup(documentState, totals)
    : documentState.documentType === "quote"
      ? quoteMarkup(documentState, totals)
      : contractMarkup(documentState);
  return `<article class="document document--${escapeHTML(documentState.templateStyle)} document--${escapeHTML(documentState.documentType)}">${content}</article>`;
}

