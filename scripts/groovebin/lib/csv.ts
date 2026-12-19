import Papa from "papaparse";
import { bpm, emptyRecord, keyFor, merge, record, type Track, type Vinyl } from "./records";

const header = (name: string) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[\W_]+/g, "");
export function parseCSV(text: string) {
  const csv = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), {
    header: true,
    transformHeader: header,
    skipEmptyLines: "greedy",
    delimitersToGuess: [",", ";", "\t"],
    transform: (raw) => raw.trim().replace(/^'(?=[=+\-@\t\r])/, ""),
  });
  const fields = csv.meta.fields || [];
  if (!fields.includes("artist") || !fields.includes("title")) throw new Error("Choose a Discogs or Groovebin CSV with Artist and Title columns.");
  if (csv.errors.some((e) => e.type === "Quotes" || e.code === "TooManyFields"))
    throw new Error("Couldn’t read this CSV. Check quotation marks and columns.");
  const byKey = new Map<string, Vinyl>();
  let skipped = 0,
    duplicates = 0;
  for (const row of csv.data) {
    const rawId = row.releaseid?.trim().replace(/^\[?r(\d+)\]?$/i, "$1");
    if (rawId && !/^[1-9]\d*$/.test(rawId)) {
      skipped++;
      continue;
    }
    const vinyl = emptyRecord();
    Object.assign(vinyl, {
      artist: row.artist,
      title: row.title,
      id: rawId ? +rawId : null,
      label: row.label,
      year: row.released || row.year,
      catalog: row.catalog || row.catno || row.catalognumber,
      format: row.format,
      country: row.country,
      genre: row.genre,
      style: row.style,
      barcode: row.barcode,
      matrix: row.matrix,
      notes: row.collectionnotes || row.notes || "",
      cover: row.cover,
      source: "csv",
    });
    const tracks: Track[] = [];
    const tempo = row.bpm || row.collectionbpm || "";
    const add = (position: string, title: string, value: string) => {
      const rate = value.replace(",", ".");
      if (!bpm.safeParse(rate).success) {
        vinyl.notes += (vinyl.notes ? "\n" : "") + [position, "BPM", value].filter(Boolean).join(" ");
      }
      tracks.push({
        position,
        title,
        artist: row.trackartist || "",
        duration: row.duration || "",
        bpm: bpm.safeParse(rate).success ? rate : "",
      });
    };
    if (row.position || row.track || row.tracktitle) add(row.position || "", row.tracktitle || row.track || "", tempo);
    else if (tempo) {
      // A Discogs custom field can describe several tracks or just a record-level tempo.
      const parts = [...tempo.matchAll(/\b([A-Z]\d{0,2})\s*[:= -]\s*(\d{2,3}(?:\.\d+)?)\b/gi)];
      if (parts.length) for (const [, pos, value] of parts) add(pos, "", value);
      else if (bpm.safeParse(tempo.replace(",", ".")).success) add("", "Unassigned tempo", tempo);
      else vinyl.notes += (vinyl.notes ? "\n" : "") + "BPM " + tempo;
    }
    for (const [k, v] of Object.entries(row)) {
      const pos = k.match(/^(?:collection)?bpm([a-z]\d{0,2})$/i);
      if (pos && v) add(pos[1].toUpperCase(), "", v);
    }
    const validated = record.safeParse({ ...vinyl, tracks });
    if (!validated.success) {
      skipped++;
      continue;
    }
    const v = validated.data,
      key = keyFor(v);
    const prev = byKey.get(key);
    if (!prev) byKey.set(key, v);
    else {
      const combined = merge(prev, v);
      if (combined.tracks.length === prev.tracks.length) duplicates++;
      byKey.set(key, combined);
    }
  }
  if (!byKey.size) throw new Error("No usable records found. Check the artist, title and release IDs.");
  return { items: [...byKey.values()], skipped, duplicates };
}
export function csvText(items: Vinyl[]) {
  return Papa.unparse(
    items.flatMap((v) =>
      (v.tracks.length ? v.tracks : [null]).map((t) => ({
        "Catalog#": v.catalog,
        Artist: v.artist,
        Title: v.title,
        Label: v.label,
        Format: v.format,
        Released: v.year,
        release_id: v.id || "",
        Country: v.country,
        Genre: v.genre,
        Style: v.style,
        Barcode: v.barcode,
        Matrix: v.matrix,
        "Collection Notes": v.notes,
        Cover: v.cover,
        Position: t?.position || "",
        "Track title": t?.title || "",
        "Track artist": t?.artist || "",
        Duration: t?.duration || "",
        BPM: t?.bpm || "",
      }))
    ),
    { escapeFormulae: true }
  );
}
export function downloadCSV(items: Vinyl[]) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", csvText(items)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "groovebin-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
