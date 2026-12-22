export function migrateDocumentState(documentState) {
  if (documentState?.schemaVersion === 1) {
    documentState = {
      ...documentState,
      schemaVersion: 2,
      templateStyle: "minimal_clean",
      paymentNotes: "",
      quoteValidDays: 30,
      quoteScope: "",
      contractScope: "",
      contractValue: 0,
      deliverables: [],
      paymentSchedule: []
    };
  }

  if (documentState?.schemaVersion === 2) {
    documentState = {
      ...documentState,
      schemaVersion: 3,
      templateStyle: documentState.mode === "free" ? "minimal_clean" : documentState.templateStyle,
      partyProfiles: []
    };
  }

  return documentState;
}
