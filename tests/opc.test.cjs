const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const page = readFileSync(join(__dirname, "../assets/courses/opc/correction-45e55ed5ce3ab4.html"), "utf8");

test("OPC publishes only the empty reader and its marking scheme", () => {
  const payload = JSON.parse(page.match(/<script [^>]*id="payload"[^>]*>([\s\S]*?)<\/script>/)[1]);
  assert.equal(payload.portable, true);
  assert.deepEqual(payload.list, []);
  assert.deepEqual(payload.ref, {});
  assert.deepEqual(payload.refLoc, []);
  assert.equal(payload.criteria.length, 16);
  assert.equal(
    payload.criteria.reduce((total, row) => total + row.weight, 0),
    20
  );
  assert.doesNotMatch(page, /smart-link\/|\/home\/|mybox\.inria|_groupe\d\d\.tar\.gz["']\s*,\s*"frac"/i);
});

test("OPC is a single downloadable document with external connections blocked", () => {
  assert.match(page, /name="robots" content="noindex,nofollow"/);
  assert.match(page, /default-src 'none'/);
  assert.match(page, /connect-src 'none'/);
  assert.match(page, /form-action 'none'/);
  assert.match(page, /download="correction-locale\.html"/);
  assert.doesNotMatch(page, /<(?:script|img|link|iframe)\b[^>]*\s(?:src|href)=["']https?:/i);
});
