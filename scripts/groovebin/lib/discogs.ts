import { emptyRecord, type Track, type Vinyl } from "./records";

export const emptySearch = {
  q: "",
  artist: "",
  title: "",
  label: "",
  catalog: "",
  year: "",
  barcode: "",
};
export type Search = typeof emptySearch;
export type Edition = { vinyl: Vinyl; images: string[] };
export type SearchPage = { results: Vinyl[]; pages: number; page: number; total: number; via?: string; edition?: Edition };
export const releaseUrl = (id: number) => "https://www.discogs.com/release/" + id;

type Artist = { name: string; anv?: string; join?: string };
type Cut = {
  type_: string;
  title: string;
  position?: string;
  artists?: Artist[];
  duration?: string;
  sub_tracks?: Cut[];
};
type Format = { name: string; qty?: string; descriptions?: string[]; text?: string };
type DiscogsRelease = {
  id: number;
  title: string;
  artists?: Artist[];
  labels?: { name: string; catno: string }[];
  formats?: Format[];
  genres?: string[];
  styles?: string[];
  country?: string;
  year?: number;
  identifiers?: { type: string; value: string }[];
  images?: { uri?: string; uri150?: string; type?: string }[];
  tracklist?: Cut[];
  cover_image?: string;
  thumb?: string;
};
type SearchResult = Omit<DiscogsRelease, "year"> & {
  year?: string;
  label?: string[];
  catno?: string;
  format?: string[];
  genre?: string[];
  style?: string[];
  barcode?: string[];
};
const artistNames = (list: Artist[] = []) =>
  list
    .map((a, i) => (a.anv || a.name).replace(/ \(\d+\)$/, "") + (i === list.length - 1 ? "" : a.join && a.join !== "," ? " " + a.join + " " : ", "))
    .join("");
const cover = (url = "") => (/^https:\/\/(?:[a-z0-9-]+\.)*discogs\.com\//i.test(url) && !/\/spacer\.gif(?:[?#]|$)/i.test(url) ? url : "");

// Keep the full set in the open comparison only. The catalog stores one cover.
function gallery(data: DiscogsRelease) {
  const images = (data.images || []).map((image) => cover(image.uri) || cover(image.uri150)).filter(Boolean);
  if (!images.length) images.push(cover(data.cover_image) || cover(data.thumb));
  return [...new Set(images.filter(Boolean))];
}
export function edition(data: DiscogsRelease): Edition {
  return { vinyl: release(data), images: gallery(data) };
}
const formats = (list: Format[] = []) =>
  list.map((f) => (Number(f.qty) > 1 ? f.qty + "× " : "") + [f.name, ...(f.descriptions || []), f.text].filter(Boolean).join(", ")).join(" / ");

function cuts(list: Cut[], prefix = "", position = "", artist = ""): Track[] {
  return list.flatMap((cut) => {
    if (cut.type_ === "heading") return [];
    const title = [prefix, cut.title].filter(Boolean).join(" / ");
    const name = artistNames(cut.artists) || artist;
    if (cut.sub_tracks?.length) return cuts(cut.sub_tracks, title, cut.position || position, name);
    return [{ position: cut.position || position, artist: name, title, duration: cut.duration || "", bpm: "" }];
  });
}
export function release(data: DiscogsRelease): Vinyl {
  const values = (type: string) => data.identifiers?.filter((i) => i.type === type).map((i) => i.value) || [];
  const labels = data.labels || [];
  return {
    ...emptyRecord(),
    id: data.id,
    artist: artistNames(data.artists) || "Unknown artist",
    title: data.title,
    label: [...new Set(labels.map((l) => l.name))].join(", "),
    catalog: [...new Set(labels.map((l) => l.catno))].join(", "),
    year: String(data.year || ""),
    country: data.country || "",
    genre: data.genres?.join(", ") || "",
    style: data.styles?.join(", ") || "",
    format: formats(data.formats),
    barcode: values("Barcode")[0] || "",
    matrix: values("Matrix / Runout").join(" • ").slice(0, 1200),
    tracks: cuts(data.tracklist || []),
    cover: gallery(data)[0] || "",
  };
}
export function candidate(hit: SearchResult): Vinyl {
  const [artist, ...rest] = hit.title.split(" - ");
  return {
    ...emptyRecord(),
    id: hit.id,
    artist: rest.length ? artist : "Unknown artist",
    title: rest.join(" - ") || hit.title,
    year: String(hit.year || ""),
    country: hit.country || "",
    label: hit.label?.[0] || "",
    catalog: hit.catno || "",
    format: hit.format?.join(", ") || "",
    cover: cover(hit.cover_image) || cover(hit.thumb),
    genre: hit.genre?.join(", ") || "",
    style: hit.style?.join(", ") || "",
    barcode: hit.barcode?.[0] || "",
  };
}
export type Hits = { results: SearchResult[]; pagination: { pages: number; items: number } };
export type Folder = {
  releases: { basic_information: DiscogsRelease }[];
  pagination: Hits["pagination"];
};
export type Detail = DiscogsRelease;

export function releaseId(value: string) {
  const match = value.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?discogs\.com\/(?:[a-z]{2}\/)?release\/|(?:\[?r|r:|#)\s*)(\d+)(?:\].*|[-/?#].*)?$/i);
  return match && Number.isSafeInteger(+match[1]) ? +match[1] : null;
}

const compact = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

// Discogs indexes catalog numbers separately from keywords. Preserve the
// original query as a fallback for band names that resemble catalog codes.
export function splitCatalog(q: string) {
  const match = /(?:^|\s)([a-z]{2,6})([-./ ]?)(\d{2,7}[a-z]?)(?=\s|$)/i.exec(q);
  if (!match || (match[2] === " " && (/^(19|20)\d{2}$/.test(match[3]) || (q.trim() === match[0].trim() && match[1].length > 4)))) return;
  return { catalog: compact(match[0]), q: q.replace(match[0], " ").trim().replace(/\s+/g, " ") };
}

export function rankCatalog(results: Vinyl[], fields: Search) {
  const catalog = compact(fields.catalog || splitCatalog(fields.q)?.catalog || "");
  if (!catalog) return results;
  const exact = (v: Vinyl) => Number(compact(v.catalog) === catalog);
  return [...results].sort((a, b) => exact(b) - exact(a));
}

export function searchPlans(fields: Search, scanned: boolean) {
  const base: Record<string, string> = { type: "release", format: "Vinyl" };
  const q = fields.q.trim();
  const barcode = fields.barcode || (/^(?:\d[ -]?){8,14}$/.test(q) ? q.replace(/\D/g, "") : "");
  const all = {
    artist: fields.artist,
    release_title: fields.title,
    label: fields.label,
    catno: fields.catalog,
    year: fields.year,
    barcode,
    q: barcode && !fields.barcode ? "" : q,
  };
  const clean = (data: Record<string, string>) =>
    new URLSearchParams({
      ...base,
      ...Object.fromEntries(Object.entries(data).filter(([, v]) => v.trim())),
    }).toString();
  const plans = [];
  if (scanned && barcode) plans.push({ query: clean({ barcode }), via: "barcode" });
  if (scanned && fields.catalog) plans.push({ query: clean({ catno: fields.catalog }), via: "catalog number" });
  if (scanned && q && q !== barcode) plans.push({ query: clean({ q }), via: "label text" });
  if (!scanned && !barcode && !fields.catalog) {
    const parts = splitCatalog(q);
    if (parts) plans.push({ query: clean({ ...all, catno: parts.catalog, q: parts.q }), via: "catalog number" });
  }
  if (!scanned || !plans.length) plans.push({ query: clean(all), via: "" });
  return plans;
}
