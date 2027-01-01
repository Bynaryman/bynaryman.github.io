import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";

const scope = "https://example.test/scan/groovebin/";
const bundle = readFileSync("dist/sw.js", "utf8");

function loadWorker() {
  const handlers = {};
  const cached = new Map();
  const deleted = [];
  const cache = {
    async addAll(requests) {
      for (const { url } of requests) {
        assert.ok(url.startsWith(scope), url);
        const file = url.slice(scope.length);
        assert.ok(statSync("dist/" + file).isFile(), file);
        cached.set(url, file);
      }
    },
    async match(url) {
      return cached.get(url);
    },
  };
  const caches = {
    async open(name) {
      assert.ok(name.startsWith("groovebin:" + scope + ":"), name);
      return cache;
    },
    async keys() {
      return ["other", "groovebin:" + scope + ":old", "groovebin:https://example.test/other/:old"];
    },
    async delete(key) {
      deleted.push(key);
    },
  };
  const self = {
    registration: { scope },
    clients: { claim() {} },
    addEventListener(name, fn) { handlers[name] = fn; },
  };
  runInNewContext(bundle, { self, location: new URL(scope), caches, Request, URL });
  function fire(name, request) {
    let result;
    const capture = (promise) => { result = promise; };
    handlers[name]({ request, waitUntil: capture, respondWith: capture });
    return result;
  }
  return { fire, cached, deleted };
}

test("a nested installation can open offline without loading the OCR engine", async () => {
  const { fire, cached } = loadWorker();
  await fire("install");
  for (const name of ["groovebin.js", "groovebin.css", "assets/js/theme.js", "assets/fonts/VT323-Regular.woff2"]) {
    assert.ok(cached.has(scope + name), name);
  }
  assert.equal(await fire("fetch", new Request(scope + "?launcher=app")), "index.html");
  assert.ok(!cached.has(scope + "scan/worker.min.js"));
  assert.ok(statSync("dist/scan/worker.min.js").isFile());
});

test("an upgrade only clears old caches for the current installation", async () => {
  const { fire, deleted } = loadWorker();
  await fire("activate");
  assert.deepEqual(deleted, ["groovebin:" + scope + ":old"]);
});

test("the worker leaves credentials, remote photos and unlisted files alone", () => {
  const { fire } = loadWorker();
  for (const url of ["https://api.discogs.com/oauth/identity", "https://i.discogs.com/label.jpg", scope + "records.csv"]) {
    assert.equal(fire("fetch", new Request(url)), undefined);
  }
  assert.equal(fire("fetch", new Request(scope, { method: "POST" })), undefined);
});

