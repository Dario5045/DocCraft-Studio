export const STORAGE_KEY = "doccraft-studio.document";
export const MAX_STORED_DOCUMENT_CHARACTERS = 1_000_000;

export function readSavedDocument(storage, key = STORAGE_KEY) {
  const saved = storage.getItem(key);
  if (saved === null) return null;
  if (typeof saved !== "string") throw new TypeError("Saved document data must be text.");
  if (saved.length > MAX_STORED_DOCUMENT_CHARACTERS) {
    throw new RangeError("Saved document exceeds the 1,000,000-character storage safety limit.");
  }
  try {
    return JSON.parse(saved);
  } catch (error) {
    throw new SyntaxError(`Saved document contains invalid JSON: ${error.message}`);
  }
}

export function saveDocument(storage, document, key = STORAGE_KEY) {
  const serialized = JSON.stringify(document);
  if (serialized.length > MAX_STORED_DOCUMENT_CHARACTERS) {
    throw new RangeError("Document exceeds the 1,000,000-character storage safety limit.");
  }
  storage.setItem(key, serialized);
}

