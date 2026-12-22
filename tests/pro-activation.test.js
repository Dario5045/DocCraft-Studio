import test from "node:test";
import assert from "node:assert/strict";
import {
  clearLocalActivation,
  PRO_ACTIVATION_KEY,
  readLocalActivation,
  saveLocalActivation,
  validateActivationCode
} from "../utils/pro-activation.js";

function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
}

test("activation codes validate structure and selected pass without claiming payment verification", () => {
  assert.deepEqual(validateActivationCode(" dcs-24h-ab12-cd34-ef56 ", "24h"), {
    valid: true,
    normalizedCode: "DCS-24H-AB12-CD34-EF56",
    passType: "24h"
  });
  assert.equal(validateActivationCode("", "24h").valid, false);
  assert.match(validateActivationCode("not-a-code", "24h").error, /format/i);
  assert.match(validateActivationCode("DCS-7D-AB12-CD34-EF56", "24h").error, /7 days/i);
  assert.equal(validateActivationCode("DCS-LIFE-AB12-CD34-EF56", "lifetime").valid, true);
});

test("local pass storage records expiry but never stores the activation code", () => {
  const storage = memoryStorage();
  const code = "DCS-7D-AB12-CD34-EF56";
  const now = 1_800_000_000_000;
  const activation = saveLocalActivation(storage, "7d", now);
  const saved = storage.getItem(PRO_ACTIVATION_KEY);

  assert.equal(activation.expiresAt, now + 7 * 24 * 60 * 60 * 1000);
  assert.equal(saved.includes(code), false);
  assert.equal(readLocalActivation(storage, now + 1).passType, "7d");
  assert.equal(readLocalActivation(storage, activation.expiresAt).expired, true);
  clearLocalActivation(storage);
  assert.equal(readLocalActivation(storage), null);
});

test("malformed local pass data is rejected and storage failures are explicit", () => {
  const storage = memoryStorage();
  storage.setItem(PRO_ACTIVATION_KEY, "{broken");
  assert.throws(() => readLocalActivation(storage), /malformed/i);
  assert.throws(() => saveLocalActivation({
    setItem() { throw new Error("quota exceeded"); }
  }, "24h"), /quota exceeded/);
});
