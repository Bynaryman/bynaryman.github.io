import assert from "node:assert/strict";
import test from "node:test";
import { csvText, parseCSV } from "./lib/csv";
import { identify, rankPressings } from "./lib/artwork";
import { candidate, edition, emptySearch, release, releaseId, searchPlans, splitCatalog, rankCatalog } from "./lib/discogs";
import { clues } from "./lib/recognition";
import { blankTrack, bpm, initialFilters, keyFor, matches, merge, pending, record, tempo } from "./lib/records";

const item = record.parse({
  id: 571,
  artist: "Groovë",
  title: "A, B",
  label: "Sampler",
  year: "2008",
  notes: "Shelf 2\nBlue cover",
  tracks: [
    { position: "A1", title: "Mix", bpm: "121" },
    { position: "B1", title: "Dub", bpm: "130.5" },
  ],
});

test("barcode and catalog number take priority over noisy label text", () => {
  const parsed = clues("GROOVE RECORDS\nGB-1234\n1999\n4006381333931\nSide A");
  assert.equal(parsed.year, "1999");
  assert.equal(parsed.barcode, "4006381333931");
  assert.equal(parsed.catalog, "GB-1234");
  assert.equal(parsed.q, "GROOVE RECORDS");
  const plans = searchPlans(parsed, true);
  assert.match(plans[0].query, /barcode=4006381333931/);
  assert.match(plans[1].query, /catno=GB-1234/);
  assert.match(plans[2].query, /q=GROOVE\+RECORDS/);
});

test("advanced search includes all fields, restricts results to vinyl release versions", () => {
  const plan = searchPlans(
    {
      ...emptySearch,
      artist: "One & Two",
      title: "33",
      label: "Some Label",
      catalog: "GB/3",
      year: "1985",
    },
    false
  )[0];
  assert.deepEqual(Object.fromEntries(new URLSearchParams(plan.query)), {
    type: "release",
    format: "Vinyl",
    artist: "One & Two",
    release_title: "33",
    label: "Some Label",
    catno: "GB/3",
    year: "1985",
  });
  assert.equal(releaseId("[r571]"), 571);
  assert.equal(releaseId("https://www.discogs.com/fr/release/571-A-B"), 571);
  assert.equal(releaseId("https://discogs.com/master/571"), null);
  assert.equal(releaseId("1234567890123"), null);
});

test("release details retain subtracks, catalog numbers, credits and identifiers", () => {
  const hit = candidate({
    id: 571,
    title: "Group - A - B",
    format: ["Vinyl"],
    label: ["L"],
    year: "1998",
    catno: "X7",
  });
  assert.equal(hit.title, "A - B");
  const v = release({
    id: 571,
    title: hit.title,
    artists: [{ name: "Group (3)" }],
    labels: [{ name: "Label", catno: "X7" }],
    images: [{ uri: "https://i.discogs.com/fixture.jpeg" }],
    identifiers: [
      { type: "Barcode", value: "999" },
      { type: "Matrix / Runout", value: "A01" },
    ],
    formats: [{ name: "Vinyl", qty: "2", descriptions: ["LP"] }],
    tracklist: [
      { type_: "heading", title: "Side A" },
      {
        type_: "index",
        title: "Suite",
        artists: [{ name: "DJ" }],
        sub_tracks: [
          { type_: "track", position: "A1", title: "Intro", duration: "0:23" },
          { type_: "track", position: "A2", title: "Main" },
        ],
      },
    ],
  });
  assert.equal(v.tracks.length, 2);
  assert.equal(v.tracks[0].artist, "DJ");
  assert.equal(v.tracks[1].title, "Suite / Main");
  assert.equal(v.format, "2× Vinyl, LP");
  assert.equal(v.artist, "Group");
  assert.equal(v.catalog, "X7");
  assert.equal(v.matrix, "A01");
  assert.match(v.cover, /fixture/);
});

test("synced summaries and partial CSV updates keep track order and never replace BPMs", () => {
  const imported = parseCSV('Artist,Title,release_id,Collection BPM\nGroove,Title,571,"B1:90 A2:128"').items[0];
  const mixed = merge(item, imported);
  assert.deepEqual(
    mixed.tracks.map((t) => t.bpm),
    ["121", "130.5", "128"]
  );
  const summary = merge(mixed, { ...item, source: "discogs", notes: "", tracks: [] });
  assert.deepEqual(summary.tracks, mixed.tracks);
  assert.equal(summary.source, "new");
  assert.equal(summary.notes, item.notes);
  const updated = merge(mixed, { ...item, tracks: [blankTrack("B1"), blankTrack("A1")] });
  assert.deepEqual(
    updated.tracks.map((t) => t.bpm),
    ["130.5", "121", "128"]
  );
});

test("CSV re-import keeps tracks, notes, leading zeroes, accents and safely exported titles", () => {
  const input = { ...item, barcode: "0000123456789", title: "=1+1" };
  const text = csvText([input]);
  assert.match(text, /'=1\+1/);
  const { items } = parseCSV("\uFEFF" + text);
  assert.deepEqual(items, [{ ...input, source: "csv" }]);
  assert.throws(() => parseCSV("abc,xyz\n0,1"));
});

test("Discogs export groups identical IDs, separates different pressings and rejects invalid IDs", () => {
  const input =
    "Catalog#,Artist,Title,Label,Format,Released,release_id,Collection BPM\n" +
    "SV-1,Sampler,Tempo,L,Vinyl,2002,800,123\nSV-1,Sampler,Tempo,L,Vinyl,2002,800,123\n" +
    "SV-1,Sampler,Tempo,L,Vinyl,2002,801,126\nSV-1,Sampler,Tempo,L,Vinyl,2002,x,125";
  const { items, duplicates, skipped } = parseCSV(input);
  assert.equal(duplicates, 1);
  assert.equal(skipped, 1);
  assert.equal(items.length, 2);
  assert.notEqual(keyFor(items[0]), keyFor(items[1]));
  assert.equal(items[0].catalog, "SV-1");
  assert.equal(items[0].tracks[0].bpm, "123");
  assert.equal(pending(items[0]), true);
});

test("filters compare both BPM bounds against the same track", () => {
  const filters = {
    ...initialFilters,
    artist: "groove",
    label: "sample",
    year: "2008",
    min: "122",
    max: "130",
  };
  assert.equal(matches(item, "Dub", filters), false);
  assert.equal(matches(item, "Dub", { ...filters, max: "131" }), true);
  assert.equal(pending(item), false);
  assert.equal(pending({ ...item, tracks: [] }), true);
});
test("tap tempo uses elapsed beats, only plausible numeric values are stored", () => {
  assert.equal(tempo([0]), "");
  assert.equal(tempo([0, 500, 1000, 1500]), "120");
  assert.equal(tempo([1, 1]), "");
  assert.equal(bpm.safeParse("0").success, false);
  assert.equal(bpm.safeParse("abc").success, false);
});

test("album identification uses matching Discogs page names even without label text", () => {
  const hints = identify({
    pagesWithMatchingImages: [
      { url: "https://discogs.com.example.com/release/123", pageTitle: "Ignore" },
      { url: "https://www.discogs.com/fr/release/52", pageTitle: "<b>Artist</b> – Sleeve (1994, Vinyl) - Discogs" },
      { url: "https://www.discogs.com/master/12", pageTitle: "Artist – Sleeve | Releases | Discogs" },
    ],
    bestGuessLabels: [{ label: "album cover" }, { label: "Another album vinyl" }],
    webEntities: [{ description: "LP record" }, { description: "Gramophone record" }],
  });
  assert.deepEqual(hints.queries, ["Artist Sleeve", "Another album"]);
  assert.deepEqual(hints.ids, [52]);
  assert.deepEqual(rankPressings([{ id: 4 }, { id: 52 }, { id: 6 }], hints.ids), [{ id: 52 }, { id: 4 }, { id: 6 }]);
  assert.deepEqual(identify({ bestGuessLabels: [{ label: "vinyl record" }] }).queries, []);
});
test("photo comparison keeps the release gallery apart from stored records and rejects off-site images", () => {
  const front = "https://i.discogs.com/cover.jpg",
    label = "https://i.discogs.com/side-b.jpg";
  const { vinyl, images } = edition({
    id: 42,
    title: "Demo",
    images: [
      { uri: "https://i.discogs.com.evil.example/fake" },
      { uri: front, uri150: front + "-small" },
      { uri: front },
      { uri150: label },
      { uri: "https://st.discogs.com/path/spacer.gif" },
    ],
  });
  assert.deepEqual(images, [front, label]);
  assert.equal(vinyl.cover, front);
  assert.ok(!("images" in vinyl));
  assert.equal(candidate({ id: 42, title: "Demo", cover_image: "https://st.discogs.com/path/spacer.gif", thumb: front }).cover, front);
});

test("combined searches recognize an artist with a catalog code and preserve free text as fallback", () => {
  for (const q of ["messiah ptm28", "Messiah PTM-28", "ptm 28 messiah", "Messiah ptm.28"]) {
    const plans = searchPlans({ ...emptySearch, q }, false);
    const p = new URLSearchParams(plans[0].query);
    assert.equal(p.get("catno"), "PTM28");
    assert.equal(p.get("q")?.toLowerCase(), "messiah");
    assert.equal(p.get("format"), "Vinyl");
    assert.equal(new URLSearchParams(plans[1].query).get("q"), q);
  }
  assert.equal(splitCatalog("Love 1998"), undefined);
  assert.equal(splitCatalog("Messiah"), undefined);
  assert.equal(searchPlans({ ...emptySearch, q: "PTM28" }, false)[0].query, "type=release&format=Vinyl&catno=PTM28");
  const results = ["PTM280", "ptm-28", "PTM 28", "PTM29"].map((catno, i) => candidate({ id: i + 1, title: "Test", catno }));
  assert.deepEqual(
    rankCatalog(results, { ...emptySearch, q: "messiah ptm28" }).map((hit) => hit.id),
    [2, 3, 1, 4]
  );
  assert.deepEqual(
    rankCatalog(results, { ...emptySearch, catalog: "ptm28" }).map((hit) => hit.id),
    [2, 3, 1, 4]
  );
});
