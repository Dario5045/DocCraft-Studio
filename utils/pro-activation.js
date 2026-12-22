export const PRO_ACTIVATION_KEY = "doccraft-studio.pro-activation";

export const PRO_PASS_TYPES = Object.freeze({
  "24h": Object.freeze({ label: "24 hours", durationMs: 24 * 60 * 60 * 1000 }),
  "7d": Object.freeze({ label: "7 days", durationMs: 7 * 24 * 60 * 60 * 1000 }),
  lifetime: Object.freeze({ label: "Lifetime", durationMs: null })
});

const ACTIVATION_CODE_PATTERN = /^DCS-(24H|7D|LIFE)-[A-Z0-9]{4}(?:-[A-Z0-9]{4}){2}$/;
const MAX_ACTIVATION_DATA_CHARACTERS = 1024;

function isActivationRecord(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    Object.keys(value).length === 4 &&
    Object.keys(value).every((key) => ["version", "passType", "activatedAt", "expiresAt"].includes(key)) &&
    value.version === 1 &&
    Object.hasOwn(PRO_PASS_TYPES, value.passType) &&
    Number.isSafeInteger(value.activatedAt) &&
    (value.expiresAt === null || Number.isSafeInteger(value.expiresAt))
  );
}

export function validateActivationCode(code, selectedPass) {
  if (typeof code !== "string" || !code.trim()) {
    return { valid: false, error: "Enter the activation code from your QvaPay purchase." };
  }
  if (code.length > 100) {
    return { valid: false, error: "Activation code is too long. Check that you pasted the complete code." };
  }
  if (!Object.hasOwn(PRO_PASS_TYPES, selectedPass)) {
    return { valid: false, error: "Choose a valid pass type." };
  }

  const normalizedCode = code.trim().toUpperCase();
  const match = ACTIVATION_CODE_PATTERN.exec(normalizedCode);
  if (!match) {
    return { valid: false, error: "Code format should look like DCS-24H-AB12-CD34-EF56." };
  }

  const codePass = match[1] === "24H" ? "24h" : match[1] === "7D" ? "7d" : "lifetime";
  if (codePass !== selectedPass) {
    return { valid: false, error: `This code is for the ${PRO_PASS_TYPES[codePass].label} pass. Select that pass to continue.` };
  }
  return { valid: true, normalizedCode, passType: codePass };
}

export function saveLocalActivation(storage, passType, now = Date.now()) {
  if (!storage) throw new Error("Local storage is unavailable in this browser.");
  if (!Object.hasOwn(PRO_PASS_TYPES, passType)) throw new TypeError("Choose a valid pass type.");
  if (!Number.isSafeInteger(now)) throw new TypeError("Activation time must be a valid timestamp.");

  const durationMs = PRO_PASS_TYPES[passType].durationMs;
  const record = {
    version: 1,
    passType,
    activatedAt: now,
    expiresAt: durationMs === null ? null : now + durationMs
  };
  const serialized = JSON.stringify(record);
  if (serialized.length > MAX_ACTIVATION_DATA_CHARACTERS) {
    throw new RangeError("Local activation data exceeds its safety limit.");
  }
  storage.setItem(PRO_ACTIVATION_KEY, serialized);
  return record;
}

export function readLocalActivation(storage, now = Date.now()) {
  if (!storage) throw new Error("Local storage is unavailable in this browser.");
  const saved = storage.getItem(PRO_ACTIVATION_KEY);
  if (saved === null) return null;
  if (typeof saved !== "string" || saved.length > MAX_ACTIVATION_DATA_CHARACTERS) {
    throw new TypeError("Saved local activation data is invalid or too large.");
  }

  let record;
  try {
    record = JSON.parse(saved);
  } catch (error) {
    throw new SyntaxError(`Saved local activation data is malformed: ${error.message}`);
  }
  if (!isActivationRecord(record)) throw new TypeError("Saved local activation data has an unsupported structure.");
  if (record.expiresAt !== null && record.expiresAt <= now) return { ...record, expired: true };
  return { ...record, expired: false };
}

export function clearLocalActivation(storage) {
  if (!storage) throw new Error("Local storage is unavailable in this browser.");
  storage.removeItem(PRO_ACTIVATION_KEY);
}
