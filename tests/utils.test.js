import test from "node:test";
import assert from "node:assert/strict";
import { addDaysToISODate, formatISODate } from "../utils/dates.js";
import { escapeHTML } from "../utils/html.js";

test("date helpers use strict ISO dates and handle leap days", () => {
  assert.equal(formatISODate(new Date(2026, 11, 20)), "2026-12-20");
  assert.equal(addDaysToISODate("2024-02-28", 1), "2024-02-29");
  assert.equal(addDaysToISODate("2024-02-28", 2), "2024-03-01");
  assert.equal(addDaysToISODate("2026-02-30", 1), "");
  assert.equal(addDaysToISODate("not-a-date", 1), "");
  assert.equal(addDaysToISODate("2026-01-01", 1.5), "");
});

test("HTML escaping handles all attribute and text metacharacters", () => {
  assert.equal(escapeHTML(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});
