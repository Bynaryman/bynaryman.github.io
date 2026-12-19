import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { record } from "./lib/records";
import { listRecords, saveRecords, removeRecord } from "./lib/storage";
import { discogs } from "./lib/client";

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
