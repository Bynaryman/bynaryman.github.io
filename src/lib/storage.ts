import { openDB, type DBSchema } from "idb";
import { keyFor, merge, record, type Entry, type Vinyl } from "./records";

interface Library extends DBSchema {
  records: { key: string; value: Entry };
}
function open() {
  return openDB<Library>("groovebin", 1, {
    upgrade(db) {
      db.createObjectStore("records", { keyPath: "key" });
    },
  });
}
let connection: ReturnType<typeof open> | undefined;
const database = () => (connection ??= open());
export async function listRecords() {
  return (await database()).getAll("records");
}
const conflict = "This record changed in another tab. Reload before editing it again.";
const duplicate = "That pressing is already in your collection.";
// Read and write in the same transaction so simultaneous imports cannot overwrite a BPM edit.
export async function saveRecords(items: Vinyl[], importing = false, previous?: Entry) {
  const validated = items.map((v) => record.parse(v));
  const tx = (await database()).transaction("records", "readwrite");
  let added = 0;
  const entries: Entry[] = [];
  try {
    const time = Date.now();
    for (const vinyl of validated) {
      const key = keyFor(vinyl);
      const old = await tx.store.get(previous?.key || key);
      if (previous && old?.revision !== previous.revision) throw new Error(conflict);
      if (old && !importing && !previous) throw new Error(duplicate);
      if (previous && key !== previous.key) {
        if (await tx.store.get(key)) throw new Error(duplicate);
        await tx.store.delete(previous.key);
      }
      const updated = importing && old ? record.parse(merge(old, vinyl)) : vinyl;
      const entry: Entry = {
        ...updated,
        key,
        source: old?.source || updated.source,
        created: old?.created ?? time - entries.length,
        revision: (old?.revision || 0) + 1,
      };
      await tx.store.put(entry);
      entries.push(entry);
      if (!old) added++;
    }
    await tx.done;
    return { entries, added };
  } catch (e) {
    try {
      tx.abort();
    } catch {
      /* The browser may have aborted the transaction already. */
    }
    await tx.done.catch(() => {});
    throw e;
  }
}
export async function removeRecord(previous: Entry) {
  const tx = (await database()).transaction("records", "readwrite");
  const old = await tx.store.get(previous.key);
  if (old?.revision !== previous.revision) throw new Error(conflict);
  await tx.store.delete(previous.key);
  await tx.done;
}
