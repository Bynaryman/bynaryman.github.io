import { emptySearch, type SearchPage } from "./discogs";
import { discogs } from "./client";
import { normalize, type Vinyl } from "./records";

export type Owned = { item: Vinyl; count: number };
export type Shelf = Map<number, Owned>;
const compact = (s: string) => normalize(s).replace(/[^a-z0-9]/g, "");
export function catalogKey(text: string) {
  const key = compact(text);
  return /^[a-z]{2,8}\d{1,7}[a-z]?$/.test(key) ? key : "";
}
export function batchEntries(text: string) {
  // Preserve occurrences: two physical copies can have the same catalog number.
  return text.split(/[\n,;]+/).flatMap((part) => {
    const term = part.trim();
    if (!term) return [];
    const sequence = term.match(/[a-z]{2,6}[-./ ]?\d{2,7}[a-z]?\b/gi);
    return sequence && sequence.length > 1 && compact(sequence.join("")) === compact(term) ? sequence : [term];
  });
}
export function indexCopies(shelf: Shelf, items: Vinyl[]) {
  for (const item of items)
    if (item.id) {
      const old = shelf.get(item.id);
      shelf.set(item.id, { item, count: (old?.count || 0) + 1 });
    }
}
export async function collectionSnapshot(signal: AbortSignal) {
  const shelf: Shelf = new Map();
  for (let page = 1; ; page++) {
    const data = await discogs<SearchPage>({ action: "collection", page, signal });
    indexCopies(shelf, data.results);
    if (page >= data.pages) {
      if ([...shelf.values()].reduce((sum, r) => sum + r.count, 0) !== data.total)
        throw Error("Your collection changed during the check. Reload it to count copies.");
      return shelf;
    }
    await pause(signal);
  }
}
export function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, 1100);
    function stop() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", stop, { once: true });
  });
}
export function exactMatches(terms: string, label: string, shelf: Shelf, hits: Vinyl[]) {
  const code = catalogKey(terms),
    barcode = /^\d{8,14}$/.test(terms);
  const items = new Map<number, Vinyl>();
  function add(item: Vinyl, owned: boolean) {
    if (!item.id) return;
    if (label && !normalize(item.label).includes(normalize(label))) return;
    if (code) {
      if (!item.catalog.split(",").some((s) => compact(s) === code)) return;
    } else if (owned && !(barcode && item.barcode === terms)) return;
    if (!items.has(item.id)) items.set(item.id, item);
  }
  for (const { item } of shelf.values()) add(item, true);
  for (const hit of hits) add(hit, false);
  return [...items.values()].sort((a, b) => (shelf.get(b.id!)?.count || 0) - (shelf.get(a.id!)?.count || 0));
}
export async function findBatchItem(terms: string, label: string, shelf: Shelf, signal: AbortSignal) {
  const code = catalogKey(terms);
  const fields = { ...emptySearch, label, ...(code ? { catalog: code.toUpperCase() } : { q: terms }) };
  const page = await discogs<SearchPage>({ action: "search", scanned: false, fields, page: 1, signal });
  return exactMatches(terms, label, shelf, page.results);
}
