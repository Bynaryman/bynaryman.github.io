import test from "node:test";
import assert from "node:assert/strict";
import { batchEntries, exactMatches, indexCopies, type Shelf } from "./lib/batch";
import { candidate } from "./lib/discogs";
import { changeCopy, readCopies, shortGrade } from "./lib/copies";

test("batch parsing preserves repeats, spaces and leading zeroes", () => {
  assert.deepEqual(batchEntries("afr 002, AFR008 ZFR 003\nAFR008; PTM-28"), ["afr 002", "AFR008", "ZFR 003", "AFR008", "PTM-28"]);
  assert.deepEqual(batchEntries("Some Artist - Track, 1234567890123"), ["Some Artist - Track", "1234567890123"]);
});

test("copies count across pages while different pressings, labels and related prefixes stay separate", () => {
  const label = "Flying Rhino Records";
  const item = (id: number, catno: string, name = label) => candidate({ id, title: "Test - Title", catno, label: [name] });
  const first = item(1, "AFR008"),
    other = item(2, "AFR 008"),
    rare = item(3, "AFR-008"),
    different = item(4, "AFR008", "Other");
  const shelf: Shelf = new Map();
  indexCopies(shelf, [first, first, other, different]);
  indexCopies(shelf, [first, other]);
  const hits = exactMatches("afr 008", "Flying Rhino", shelf, [different, item(5, "AFRF008"), item(6, "AFR0081"), rare, first, first]);
  assert.deepEqual(
    hits.map((hit) => [hit.id, shelf.get(hit.id!)?.count || 0]),
    [
      [1, 3],
      [2, 2],
      [3, 0],
    ]
  );
  assert.deepEqual(exactMatches("AFR002", label, shelf, [item(7, "AFRF 002")]), []);
});

const nm = "Near Mint (NM or M-)",
  vg = "Very Good (VG)",
  vgp = "Very Good Plus (VG+)";
const fields = [
  { id: 7, type: "dropdown", name: "Media Condition", options: [nm, vg, vgp] },
  { id: 8, type: "dropdown", name: "Sleeve Condition", options: ["No Cover", nm, vg, vgp] },
];
function sample(instance_id: number, folder_id = 1) {
  return {
    id: 11,
    instance_id,
    folder_id,
    date_added: "2026-03-20T08:30:45-07:00",
    notes: [
      { field_id: 3, value: "Personal note" },
      { field_id: 7, value: nm },
    ],
  };
}
function mockCollection() {
  const rows = [sample(101), sample(102, 5)];
  const writes: string[] = [];
  async function request<T>(path: string, value?: string | null): Promise<T> {
    if (value === undefined) {
      if (path === "fields") return { fields } as T;
      assert.equal(path, "releases/11");
      return { releases: rows, pagination: { items: rows.length } } as T;
    }
    writes.push(path);
    if (value === null) {
      assert.equal(path, "folders/1/releases/11");
      const added = sample(103);
      added.notes = [];
      rows.push(added);
      return { instance_id: 103 } as T;
    }
    const parts = path.split("/");
    const row = rows.find((r) => r.instance_id === +parts[5] && r.folder_id === +parts[1]);
    assert.ok(row);
    row.notes = row.notes.filter((n) => n.field_id !== +parts[7]);
    row.notes.push({ field_id: +parts[7], value });
    return undefined as T;
  }
  return { request, rows, writes };
}

test("edit only the selected instance, skipping unchanged grades and preserving notes", async () => {
  const { request, rows, writes } = mockCollection();
  const before = await readCopies(request, 11);
  const after = await changeCopy(request, 11, { instance: 102, before, grades: { media: nm, sleeve: vgp } });
  assert.deepEqual(writes, ["folders/5/releases/11/instances/102/fields/8"]);
  assert.deepEqual(rows[0], sample(101));
  assert.equal(rows[1].notes[0].value, "Personal note");
  assert.equal(shortGrade(after.copies[1].sleeve), "VG+");
  assert.equal(shortGrade(after.copies[1].media), "NM");
});

test("explicit third copy gets its own grades, stale retries cannot create a fourth", async () => {
  const { request, writes } = mockCollection();
  const before = await readCopies(request, 11);
  const input = { instance: null, before, grades: { media: vg, sleeve: "No Cover" } };
  const after = await changeCopy(request, 11, input);
  assert.equal(after.copies.length, 3);
  assert.equal(after.copies[2].media, vg);
  await assert.rejects(changeCopy(request, 11, input), /changed/);
  assert.deepEqual(writes, ["folders/1/releases/11", "folders/1/releases/11/instances/103/fields/7", "folders/1/releases/11/instances/103/fields/8"]);
});

test("stale grades, missing instances and unsupported grades do not write", async () => {
  const { request, writes, rows } = mockCollection();
  const before = await readCopies(request, 11);
  const grades = { media: vg, sleeve: vgp };
  await assert.rejects(changeCopy(request, 11, { instance: 999, before, grades }), /missing/);
  await assert.rejects(changeCopy(request, 11, { instance: null, before, grades: { media: "Not graded", sleeve: "" } }), /unavailable/);
  rows[0].notes[1].value = vg;
  await assert.rejects(changeCopy(request, 11, { instance: 101, before, grades }), /changed/);
  assert.equal(writes.length, 0);
});

test("a lost response after adding a copy is not replayed", async () => {
  const { request, rows, writes } = mockCollection();
  const before = await readCopies(request, 11);
  async function interrupted<T>(path: string, value?: string | null) {
    const data = await request<T>(path, value);
    if (value === null) throw Error("Lost connection");
    return data;
  }
  const input = { instance: null, before, grades: { media: vgp, sleeve: vg } };
  await assert.rejects(changeCopy(interrupted, 11, input), /Lost/);
  assert.equal(rows.length, 3);
  await assert.rejects(changeCopy(request, 11, input), /changed/);
  assert.equal(writes.length, 1);
});
