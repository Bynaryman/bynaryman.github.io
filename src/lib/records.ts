import { z } from "zod";

const field = z.string().trim().max(1200).default("");
export const bpm = z
  .string()
  .trim()
  .refine((value) => value === "" || (/^\d{1,3}([.]\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 400));
export const track = z.object({
  position: field,
  title: field,
  artist: field,
  duration: field,
  bpm: bpm.default(""),
});
export const record = z.object({
  id: z.number().int().positive().safe().nullable().default(null),
  artist: z.string().trim().min(1).max(1200),
  title: z.string().trim().min(1).max(1200),
  label: field,
  catalog: field,
  year: field,
  country: field,
  format: field,
  genre: field,
  style: field,
  barcode: field,
  matrix: field,
  notes: z.string().max(15000).default(""),
  // Only render artwork from Discogs, even when a CSV contains external URLs.
  cover: field.refine((url) => !url || /^https:\/\/(?:[a-z0-9-]+\.)*discogs\.com\//i.test(url)),
  tracks: z.array(track).max(1000).default([]),
  source: z.enum(["new", "csv", "discogs"]).default("new"),
});
export type Vinyl = z.infer<typeof record>;
export type Track = z.infer<typeof track>;
export type Entry = Vinyl & { key: string; created: number; revision: number };
export const blankTrack = (position = "") => track.parse({ position });
export const emptyRecord = (): Vinyl => ({
  ...record.parse({ artist: "-", title: "-" }),
  artist: "",
  title: "",
});
export const join = (...items: (string | null | undefined)[]) => items.filter(Boolean).join(" · ");
export const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase().replace(/\s+/g, " ");
export const keyFor = (r: Vinyl) =>
  r.id ? "r" + r.id : "m" + JSON.stringify([r.artist, r.title, r.label, r.catalog, r.year, r.country].map(normalize));

export const pending = (r: Vinyl) => !r.tracks.length || r.tracks.some((t) => !t.bpm || t.title === "Unassigned tempo" || (!t.title && !!r.id));
export const completed = (r: Vinyl) => r.tracks.filter((t) => t.bpm).length;
export function tempos(r: Vinyl) {
  const values = r.tracks.filter((t) => t.bpm).map((t) => Number(t.bpm));
  if (!values.length) return "Needs BPM";
  const min = Math.min(...values),
    max = Math.max(...values);
  return (min === max ? min : min + "–" + max) + " BPM";
}

// A collection page or CSV can be less detailed than a release. Never replace
// track data with a summary, or assign a tempo by row number after a reorder.
export function merge(old: Vinyl, incoming: Vinyl): Vinyl {
  const merged: Vinyl = { ...old };
  for (const key of ["artist", "title", "label", "year", "catalog", "country", "genre", "style", "format", "matrix", "barcode", "cover"] as const) {
    if (incoming[key] && (!old[key] || incoming.source !== "csv")) merged[key] = incoming[key];
  }
  merged.notes = old.notes || incoming.notes;
  if (!incoming.tracks.length) return merged;
  // Full release details dictate order. Partial CSV updates only fill missing fields.
  const partial = incoming.source === "csv";
  const left = new Set(partial ? incoming.tracks : old.tracks);
  const tracks = (partial ? old.tracks : incoming.tracks).map((t) => {
    const candidates = [...left].filter((o) => t.position && normalize(o.position) === normalize(t.position));
    const match =
      candidates.length === 1
        ? candidates[0]
        : [...left].find((o) => t.title && normalize(o.title) === normalize(t.title) && (!o.position || !t.position || candidates.includes(o)));
    if (!match) return t;
    left.delete(match);
    return {
      position: t.position || match.position,
      title: t.title || match.title,
      artist: t.artist || match.artist,
      duration: t.duration || match.duration,
      bpm: partial ? t.bpm || match.bpm : match.bpm || t.bpm,
    };
  });
  return { ...merged, tracks: [...tracks, ...left] };
}

export const initialFilters = { artist: "", label: "", year: "", min: "", max: "" };
export function matches(r: Vinyl, query: string, filters: typeof initialFilters) {
  const fields = [
    r.artist,
    r.title,
    r.catalog,
    r.label,
    r.year,
    r.country,
    r.barcode,
    r.notes,
    r.genre,
    r.style,
    String(r.id || ""),
    ...r.tracks.map((t) => join(t.title, t.artist, t.bpm)),
  ];
  const text = normalize(fields.join(" "));
  return (
    normalize(query)
      .split(" ")
      .every((part) => text.includes(part)) &&
    (["artist", "label", "year"] as const).every((k) => normalize(r[k]).includes(normalize(filters[k]))) &&
    ((!filters.min && !filters.max) ||
      r.tracks.some((t) => t.bpm && (!filters.min || Number(t.bpm) >= Number(filters.min)) && (!filters.max || Number(t.bpm) <= Number(filters.max))))
  );
}

export function tempo(taps: number[]) {
  if (taps.length < 2) return "";
  const average = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
  const value = Math.round(600000 / average) / 10;
  return value > 0 && value <= 400 ? String(value) : "";
}
