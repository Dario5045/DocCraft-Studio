import { addDaysToISODate, formatISODate } from "../utils/dates.js";

function dateOffset(days) {
  return addDaysToISODate(formatISODate(new Date()), days);
}

export function createExampleDocument(documentType = "invoice") {
  const common = {
    schemaVersion: 3,
    mode: "free",
    templateStyle: "minimal_clean",
    partyProfiles: [],
    documentType,
    number: documentType === "invoice" ? "INV-2026-014" : documentType === "quote" ? "QUO-2026-014" : "CON-2026-014",
    issueDate: dateOffset(0),
    dueDate: dateOffset(14),
    currency: "USD",
    issuer: {
      name: "Northstar Creative Studio",
      email: "hello@northstar.example",
      address: "88 Market Street\nAustin, TX 78701\nUnited States",
      taxId: "US-TX-482901"
    },
    client: {
      name: "Harbor & Pine",
      email: "accounts@harborpine.example",
      address: "14 King Street\nLondon EC2V 8EA\nUnited Kingdom"
    },
    taxRate: 8.25,
    discountRate: 5,
    paymentNotes: "Please pay by bank transfer within 14 days. Include the invoice number as your payment reference.",
    quoteValidDays: 30,
    quoteScope: "Develop a cohesive visual identity that reflects the client's positioning and can be applied consistently across digital and print materials.",
    contractScope: "Create a complete visual identity system for the client's upcoming product launch, including discovery, design, and final handoff.",
    contractValue: 2450,
    deliverables: [
      "Primary and secondary logo artwork (SVG, PDF, and PNG)",
      "Color and typography specifications",
      "A concise brand guidelines document"
    ],
    paymentSchedule: [
      { id: "payment-deposit", milestone: "Project start deposit", dueDate: dateOffset(0), percentage: 40 },
      { id: "payment-review", milestone: "Design approval", dueDate: dateOffset(14), percentage: 40 },
      { id: "payment-handoff", milestone: "Final delivery", dueDate: dateOffset(28), percentage: 20 }
    ],
    items: [
      { id: "item-brand", description: "Brand identity design", quantity: 1, unitPrice: 1800 },
      { id: "item-guidelines", description: "Brand guidelines and asset handoff", quantity: 1, unitPrice: 650 }
    ],
    clauses: [
      { id: "clause-scope", title: "Scope of work", body: "The freelancer will deliver the agreed design services described in the attached project brief." },
      { id: "clause-payment", title: "Payment terms", body: "The client will pay the agreed fees within 14 calendar days of receiving an invoice." },
      { id: "clause-rights", title: "Intellectual property", body: "Upon full payment, the freelancer grants the client the agreed rights to the final approved deliverables." }
    ]
  };

  return common;
}

export function createEmptyDocument(documentType = "invoice") {
  return {
    ...createExampleDocument(documentType),
    number: "",
    issuer: { name: "", email: "", address: "", taxId: "" },
    client: { name: "", email: "", address: "" },
    taxRate: 0,
    discountRate: 0,
    paymentNotes: "",
    quoteValidDays: 30,
    quoteScope: "",
    contractScope: "",
    contractValue: 0,
    deliverables: [],
    paymentSchedule: [],
    partyProfiles: [],
    items: [],
    clauses: []
  };
}
