import test from "node:test";
import assert from "node:assert/strict";
import { createExampleDocument } from "../data/examples.js";
import { createDocumentStore } from "../src/state/store.js";
import { isDocumentState, validateDocument } from "../utils/validation.js";

function memoryStorage(initialValue = null) {
  const values = new Map(initialValue === null ? [] : [["doccraft-studio.document", initialValue]]);
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
}

test("example document is valid and stored state is restored", () => {
  const storage = memoryStorage();
  const initialStore = createDocumentStore({ storage });
  initialStore.update((state) => { state.number = "INV-42"; });

  const restoredStore = createDocumentStore({ storage });
  assert.equal(restoredStore.getState().number, "INV-42");
  assert.deepEqual(validateDocument(createExampleDocument()), []);
});

test("reset clears editable details and empty item lists remain exportable warnings", () => {
  const store = createDocumentStore({ storage: memoryStorage() });
  store.reset("invoice");
  const state = store.getState();

  assert.equal(state.items.length, 0);
  assert.ok(validateDocument(state).includes("Document number is required."));
  assert.equal(validateDocument(state).some((error) => /line item/i.test(error)), false);
  assert.equal(state.mode, "free");
});

test("changing document type preserves entered details", () => {
  const store = createDocumentStore({ storage: memoryStorage() });
  store.update((state) => { state.issuer.name = "My Studio"; });
  store.setDocumentType("quote");

  assert.equal(store.getState().documentType, "quote");
  assert.equal(store.getState().issuer.name, "My Studio");
});

test("invalid saved data reports an error and uses a usable initial document", () => {
  const errors = [];
  const store = createDocumentStore({
    storage: memoryStorage("{broken"),
    onStorageError: (error) => errors.push(error)
  });

  assert.equal(errors.length, 1);
  assert.equal(store.getState().documentType, "invoice");
});

test("saved version one documents are migrated and rewritten", () => {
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
  delete previous.partyProfiles;
  const storage = memoryStorage(JSON.stringify(previous));

  const store = createDocumentStore({ storage });
  assert.equal(store.getState().schemaVersion, 3);
  assert.equal(JSON.parse(storage.getItem("doccraft-studio.document")).schemaVersion, 3);
});

test("Pro styles are gated and the local entitlement and profiles survive a new document", () => {
  const store = createDocumentStore({ storage: memoryStorage() });
  assert.throws(() => store.setTemplateStyle("executive_pro"), /requires Pro/);

  store.setMode("pro_unlocked");
  store.setTemplateStyle("executive_pro");
  store.update((state) => {
    state.partyProfiles.push({
      id: "profile-1",
      name: "Primary studio",
      issuer: { ...state.issuer },
      client: { ...state.client }
    });
  });
  store.reset("invoice");

  const state = store.getState();
  assert.equal(state.mode, "pro_unlocked");
  assert.equal(state.templateStyle, "executive_pro");
  assert.equal(state.partyProfiles.length, 1);

  store.setMode("free");
  assert.equal(store.getState().templateStyle, "minimal_clean");
  assert.equal(store.getState().partyProfiles.length, 1);
});

test("oversized or structurally unreasonable saved data is rejected before use", () => {
  const errors = [];
  const oversizedStore = createDocumentStore({
    storage: memoryStorage(" ".repeat(1_000_001)),
    onStorageError: (error) => errors.push(error)
  });
  assert.equal(oversizedStore.getState().schemaVersion, 3);
  assert.match(errors[0].message, /1,000,000-character/);

  const excessiveItems = createExampleDocument();
  excessiveItems.items = Array.from({ length: 501 }, (_, index) => ({
    id: `item-${index}`, description: "Item", quantity: 1, unitPrice: 1
  }));
  assert.equal(isDocumentState(excessiveItems), false);

  const excessiveText = createExampleDocument();
  excessiveText.issuer.address = "x".repeat(2001);
  assert.equal(isDocumentState(excessiveText), false);

  const negativeRate = createExampleDocument();
  negativeRate.taxRate = -1;
  assert.equal(isDocumentState(negativeRate), false);

  const nonNumericAmount = createExampleDocument();
  nonNumericAmount.items[0].unitPrice = Number.NaN;
  assert.equal(isDocumentState(nonNumericAmount), false);

  const negativeMilestone = createExampleDocument("contract");
  negativeMilestone.paymentSchedule[0].percentage = -1;
  assert.equal(isDocumentState(negativeMilestone), false);

  const excessiveMoneyAmount = createExampleDocument();
  excessiveMoneyAmount.items = [{
    id: "extreme",
    description: "Outside precise calculation limits",
    quantity: 1_000_000,
    unitPrice: 1_000_000_000_000
  }];
  assert.equal(isDocumentState(excessiveMoneyAmount), false);

  const unexpectedNestedData = createExampleDocument();
  unexpectedNestedData.extra = { deeply: { nested: { content: "not part of this schema" } } };
  assert.equal(isDocumentState(unexpectedNestedData), false);
});

test("storage quota failures keep a usable in-memory document and report each failed write", () => {
  const errors = [];
  const store = createDocumentStore({
    storage: {
      getItem: () => null,
      setItem: () => { throw new Error("QuotaExceededError"); }
    },
    onStorageError: (error) => errors.push(error)
  });

  assert.equal(store.getState().schemaVersion, 3);
  store.update((state) => { state.number = "IN-MEMORY-ONLY"; });
  assert.equal(store.getState().number, "IN-MEMORY-ONLY");
  assert.equal(errors.length, 2);
  assert.ok(errors.every((error) => /QuotaExceededError/.test(error.message)));

  const noStorageStore = createDocumentStore();
  assert.equal(noStorageStore.getState().documentType, "invoice");
});
