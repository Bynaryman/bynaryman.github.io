import { openDB, type DBSchema } from "idb";

export type Login = { username: string; token: string; id?: string };
interface Credentials extends DBSchema {
  login: { key: string; value: { id: string; key: CryptoKey; iv: Uint8Array<ArrayBuffer>; encrypted: ArrayBuffer } };
}

// Keep this database independent of the catalog, exports and offline cache.
// A non-exportable key avoids a plaintext token on disk. Code running under
// this same origin can still use the key, so persistence requires consent.
function database() {
  return openDB<Credentials>("groovebin-discogs", 1, {
    upgrade(db) {
      db.createObjectStore("login");
    },
  });
}

export async function saveLogin({ username, token }: Login) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const id = crypto.randomUUID();
  const bytes = new TextEncoder().encode(JSON.stringify({ username, token }));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes);
  const db = await database();
  try {
    await db.put("login", { id, key, iv, encrypted }, "current");
    return id;
  } finally {
    db.close();
  }
}

export async function readLogin(): Promise<Login | undefined> {
  const db = await database();
  try {
    const saved = await db.get("login", "current");
    if (!saved) return;
    const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: saved.iv }, saved.key, saved.encrypted);
    const { username, token } = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof username !== "string" || !/^[\w.-]+$/.test(username) || typeof token !== "string" || !token || !saved.id)
      throw new Error("Unreadable Discogs login.");
    return { username, token, id: saved.id };
  } finally {
    db.close();
  }
}

export async function forgetLogin(id: string) {
  const db = await database();
  try {
    // A delayed response from an old tab must not erase a newer login.
    const tx = db.transaction("login", "readwrite");
    if ((await tx.store.get("current"))?.id === id) await tx.store.delete("current");
    await tx.done;
  } finally {
    db.close();
  }
}
