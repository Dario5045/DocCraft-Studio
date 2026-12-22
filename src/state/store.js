import { createEmptyDocument, createExampleDocument } from "../../data/examples.js";
import { migrateDocumentState } from "../../data/migrations.js";
import { readSavedDocument, saveDocument } from "../../utils/storage.js";
import { isDocumentState } from "../../utils/validation.js";

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createDocumentStore({ storage, onStorageError = () => {} } = {}) {
  let state = createExampleDocument();
  const listeners = new Set();

  if (storage) {
    try {
      let saved = readSavedDocument(storage);
      if (saved !== null) {
        saved = migrateDocumentState(saved);
        if (!isDocumentState(saved)) throw new Error("Saved document has an unsupported or invalid structure.");
        state = saved;
        saveDocument(storage, state);
      } else {
        saveDocument(storage, state);
      }
    } catch (error) {
      onStorageError(error);
    }
  }

  function persist() {
    if (!storage) return;
    try {
      saveDocument(storage, state);
    } catch (error) {
      onStorageError(error);
    }
  }

  function notify() {
    const snapshot = copy(state);
    listeners.forEach((listener) => listener(snapshot));
  }

  function update(updater) {
    const next = copy(state);
    updater(next);
    if (!isDocumentState(next)) throw new TypeError("The update would create an invalid document state.");
    state = next;
    persist();
    notify();
  }

  return {
    getState: () => copy(state),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update,
    loadExample(documentType = state.documentType) {
      state = {
        ...createExampleDocument(documentType),
        mode: state.mode,
        templateStyle: state.templateStyle,
        partyProfiles: state.partyProfiles
      };
      persist();
      notify();
    },
    setDocumentType(documentType) {
      update((documentState) => { documentState.documentType = documentType; });
    },
    setMode(mode) {
      update((documentState) => {
        documentState.mode = mode;
        if (mode === "free") documentState.templateStyle = "minimal_clean";
      });
    },
    setTemplateStyle(templateStyle) {
      if (templateStyle === "executive_pro" && state.mode !== "pro_unlocked") {
        throw new Error("Executive Pro requires Pro to be unlocked on this device.");
      }
      update((documentState) => { documentState.templateStyle = templateStyle; });
    },
    reset(documentType = state.documentType) {
      state = {
        ...createEmptyDocument(documentType),
        mode: state.mode,
        templateStyle: state.templateStyle,
        partyProfiles: state.partyProfiles
      };
      persist();
      notify();
    }
  };
}
