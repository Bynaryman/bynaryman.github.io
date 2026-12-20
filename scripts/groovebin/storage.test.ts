import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { record } from "./lib/records";
import { emptySearch, type SearchPage } from "./lib/discogs";
import { listRecords, saveRecords, removeRecord } from "./lib/storage";
import { discogs, getProfile, restoreProfile } from "./lib/client";
import { readLogin, forgetLogin, saveLogin } from "./lib/login";
import { openDB } from "idb";

test("local library retains edits across repeated 110-record imports and rejects stale revisions", async () => {
  const items = Array.from({ length: 110 }, (_, i) => record.parse({ id: 900 + i, title: "Title " + i, artist: "Artist", source: "discogs" }));
  const first = await saveRecords(items, true);
  assert.equal(first.added, 110);
  const old = first.entries[0];
  await saveRecords([record.parse({ ...old, tracks: [{ position: "A1", title: "Cut", bpm: "128" }] })], false, old);
  assert.equal((await saveRecords(items, true)).added, 0);
  const fresh = await listRecords();
  assert.equal(fresh.length, 110);
  assert.equal(fresh.find((r) => r.id === old.id)?.tracks[0].bpm, "128");
  await assert.rejects(saveRecords([old]), /already/);
  await assert.rejects(removeRecord(old), /another tab/);
  await removeRecord(fresh[0]);
  assert.equal((await listRecords()).length, 109);
});

test("the catalog client contacts only Discogs, with an in-memory token and no duplicate writes", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (raw: string, init: RequestInit) => {
    const url = new URL(raw);
    assert.equal(url.origin, "https://api.discogs.com");
    assert.equal(new Headers(init.headers).get("Authorization"), "Discogs token=test-only");
    assert.equal(init.cache, "no-store");
    if (url.pathname === "/oauth/identity") return Response.json({ username: "tester" });
    if (url.pathname === "/users/tester/collection/releases/1") return Response.json({ releases: count ? [{ id: 1 }] : [] });
    if (url.pathname === "/users/tester/collection/folders/1/releases/1" && init.method === "POST") {
      count++;
      return Response.json({ instance_id: 1 });
    }
    throw Error("Unexpected request");
  });
  await discogs({ action: "connect", token: "test-only" });
  await discogs({ action: "push", id: 1 });
  await discogs({ action: "push", id: 1 });
  assert.equal(count, 1);
  await discogs({ action: "disconnect" });
  await assert.rejects(discogs({ action: "collection", page: 1 }), /Connect/);
});

test("remembering a verified profile is optional and a restart never needs the network", async (t) => {
  let calls = 0;
  let status = 200;
  t.mock.method(globalThis, "fetch", async (raw: string, init: RequestInit) => {
    calls++;
    assert.equal(new URL(raw).origin, "https://api.discogs.com");
    assert.equal(new Headers(init.headers).get("Authorization"), "Discogs token=test-credential");
    if (status !== 200) return new Response(null, { status });
    return Response.json({ username: "fixture" });
  });
  const credentials = { action: "connect" as const, token: "test-credential" };
  await discogs(credentials);
  assert.deepEqual(getProfile(), { username: "fixture", remembered: false });
  assert.equal(await readLogin(), undefined);
  await restoreProfile();
  assert.equal(getProfile().username, "");
  status = 401;
  await assert.rejects(discogs({ ...credentials, remember: true }), /reconnect/);
  assert.equal(await readLogin(), undefined);

  status = 200;
  await discogs({ ...credentials, remember: true });
  const db = await openDB("groovebin-discogs");
  const saved = await db.get("login", "current");
  db.close();
  assert.deepEqual(Object.keys(saved).sort(), ["encrypted", "id", "iv", "key"]);
  assert.equal(saved.key.extractable, false);
  assert.equal(saved.key.algorithm.name, "AES-GCM");
  await restoreProfile();
  assert.deepEqual(getProfile(), { username: "fixture", remembered: true });
  assert.equal(calls, 3);

  status = 429;
  await assert.rejects(discogs({ action: "collection", page: 1 }), /request limit/);
  assert.equal((await readLogin())?.username, "fixture");
  await discogs({ action: "remember", enabled: false });
  assert.deepEqual(getProfile(), { username: "fixture", remembered: false });
  assert.equal(await readLogin(), undefined);
  await discogs({ action: "remember", enabled: true });
  assert.ok(await readLogin());
  await discogs({ action: "disconnect" });
  await restoreProfile();
  assert.equal(getProfile().username, "");
  assert.equal(await readLogin(), undefined);

  status = 200;
  await discogs({ ...credentials, remember: true });
  await restoreProfile();
  status = 401;
  await assert.rejects(discogs({ action: "release", id: 12 }), /reconnect/);
  assert.equal(getProfile().username, "");
  assert.equal(await readLogin(), undefined);
});
test("forgetting an older sign-in cannot erase its replacement", async () => {
  const old = await saveLogin({ username: "older", token: "fixture-1" });
  const latest = await saveLogin({ username: "newer", token: "fixture-2" });
  await forgetLogin(old);
  assert.equal((await readLogin())?.id, latest);
  await forgetLogin(latest);
});

test("autocomplete retries a free-text query only when the catalog search misses", async (t) => {
  const calls: string[][] = [];
  t.mock.method(globalThis, "fetch", async (raw: string, init: RequestInit) => {
    const url = new URL(raw);
    assert.equal(init.method, "GET");
    if (url.pathname === "/oauth/identity") return Response.json({ username: "tester" });
    assert.equal(url.pathname, "/database/search");
    const q = url.searchParams.get("q") || "";
    const cat = url.searchParams.get("catno") || "";
    calls.push([q, cat]);
    const results = cat === "AB12" ? [] : [{ id: 1, title: "Test - Title", catno: cat || "AB-12", cover_image: "https://i.discogs.com/test.jpg" }];
    return Response.json({ results, pagination: { pages: 1, items: results.length } });
  });
  await discogs({ action: "connect", token: "test-only" });
  try {
    const search = (q: string, signal?: AbortSignal) =>
      discogs<SearchPage>({ action: "search", fields: { ...emptySearch, q }, scanned: false, page: 1, signal });
    const data = await search("test AB12");
    assert.equal(data.results[0].cover, "https://i.discogs.com/test.jpg");
    assert.equal((await search("test AB13")).results[0].catalog, "AB13");
    await assert.rejects(search("test AB14", AbortSignal.abort()), { name: "AbortError" });
    assert.deepEqual(calls, [
      ["test", "AB12"],
      ["test AB12", ""],
      ["test", "AB13"],
    ]);
  } finally {
    await discogs({ action: "disconnect" });
  }
});
