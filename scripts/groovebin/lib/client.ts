import { readCopies, changeCopy, type Change } from "./copies";
import type { Entry, Vinyl } from "./records";
import { saveLogin, readLogin, forgetLogin, type Login } from "./login";
import { candidate, edition, rankCatalog, release, releaseId, searchPlans, type Search, type Detail, type Hits, type Folder } from "./discogs";

export type Save = (vinyl: Vinyl, previous?: Entry, push?: boolean) => Promise<void>;
export type Import = (items: Vinyl[]) => Promise<number>;
export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

let session: Login | undefined;
let profile = { username: "", remembered: false };
const listeners = new Set<() => void>();
export const getProfile = () => profile;
export function subscribeProfile(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function setSession(login?: Login) {
  session = login;
  profile = { username: login?.username ?? "", remembered: !!login?.id };
  listeners.forEach((listener) => listener());
}

// Only send the random ID of a removed login to other tabs, never credentials.
const changes = typeof window !== "undefined" && "BroadcastChannel" in window ? new BroadcastChannel("groovebin-discogs") : null;
changes?.addEventListener("message", ({ data }) => {
  if (session?.id && data === session.id) setSession();
});
export async function restoreProfile() {
  try {
    setSession(await readLogin());
  } catch {
    // Private browsing or a missing device key must not block local catalog use.
    setSession();
  }
}
async function forget(id: string) {
  try {
    await forgetLogin(id);
    changes?.postMessage(id);
  } catch {
    throw new Error("Couldn’t remove the saved token. Try again or revoke it in Discogs settings.");
  }
}
async function remember(login: Login) {
  try {
    return await saveLogin(login);
  } catch {
    throw new Error("Couldn’t save the token in this browser. Uncheck Remember on this device to connect for this tab.");
  }
}
async function request<T>(token: string, path: string, method = "GET", signal?: AbortSignal, value?: string | null): Promise<T> {
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(20000);
  const response = await fetch("https://api.discogs.com/" + path, {
    method,
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: {
      Accept: "application/json",
      Authorization: "Discogs token=" + token,
      ...(typeof value === "string" ? { "Content-Type": "application/json" } : {}),
    },
    body: typeof value === "string" ? JSON.stringify({ value }) : undefined,
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => {
    throw new Error("Discogs is unreachable. Check your connection and try again.");
  });
  if (response.status === 429) throw new Error("Discogs request limit reached. Try again in a minute.");
  if (response.status === 401 && session?.token === token) {
    const invalid = session;
    if (invalid.id) await forget(invalid.id);
    if (session === invalid) setSession();
  }
  if (response.status === 401 || response.status === 403) throw new Error("Discogs denied access. Check your personal token and reconnect.");
  if (response.status === 404) throw new Error("Discogs could not find this release.");
  if (!response.ok) throw new Error("Discogs could not complete this request.");
  if (response.status === 204) return undefined as T;
  return response.json();
}

type Command =
  | { action: "connect"; token: string; remember?: boolean }
  | { action: "remember"; enabled: boolean }
  | { action: "disconnect" }
  | { action: "search"; fields: Search; page: number; scanned: boolean; signal?: AbortSignal }
  | { action: "release" | "push"; id: number | null; signal?: AbortSignal }
  | { action: "copies"; id: number; signal?: AbortSignal }
  | { action: "changeCopy"; id: number; change: Change; username: string }
  | { action: "collection"; page: number; signal?: AbortSignal };

async function run(cmd: Command) {
  if (cmd.action === "disconnect") {
    if (session?.id) await forget(session.id);
    setSession();
    return { username: "" };
  }
  if (cmd.action === "connect") {
    const token = cmd.token.trim();
    const { username } = await request<{ username: string }>(token, "oauth/identity");
    if (!username || !/^[\w.-]+$/.test(username)) throw new Error("Couldn’t verify this profile.");
    const login = { username, token };
    if (cmd.remember) setSession({ ...login, id: await remember(login) });
    else {
      if (session?.id) await forget(session.id);
      setSession(login);
    }
    return { username };
  }
  if (!session) throw new Error("Connect Discogs first.");
  const { username, token } = session;
  if (cmd.action === "remember") {
    if (cmd.enabled && !session.id) setSession({ username, token, id: await remember(session) });
    else if (!cmd.enabled && session.id) {
      await forget(session.id);
      setSession({ username, token });
    }
    return profile;
  }
  const root = "users/" + encodeURIComponent(username) + "/collection/";
  if (cmd.action === "copies" || cmd.action === "changeCopy") {
    const current = session;
    const call = <T>(path: string, value?: string | null) => {
      if (current !== session) throw Error("Discogs account changed. Please reopen this record.");
      return request<T>(token, root + path, value === undefined ? "GET" : "POST", cmd.action === "copies" ? cmd.signal : undefined, value);
    };
    if (cmd.action === "copies") return readCopies(call, cmd.id);
    if (cmd.username !== username) throw Error("Reconnect your Discogs account.");
    const write = () => changeCopy(call, cmd.id, cmd.change);
    return navigator.locks?.request("groovebin-" + username + "-" + cmd.id, write) ?? write();
  }
  if (cmd.action === "collection") {
    const data = await request<Folder>(token, root + "folders/0/releases?per_page=100&page=" + cmd.page, "GET", cmd.signal);
    return {
      page: cmd.page,
      pages: data.pagination.pages,
      total: data.pagination.items,
      results: data.releases.map((r) => ({ ...release(r.basic_information), source: "discogs" })),
    };
  }
  if (cmd.action === "search") {
    const id = releaseId(cmd.fields.q);
    if (id) {
      const detail = edition(await request<Detail>(token, "releases/" + id, "GET", cmd.signal));
      return { results: [detail.vinyl], edition: detail, total: 1, page: 1, pages: 1 };
    }
    for (const { query, via } of searchPlans(cmd.fields, cmd.scanned)) {
      const data = await request<Hits>(token, "database/search?" + query + "&per_page=25&page=" + cmd.page, "GET", cmd.signal);
      if (data.results.length)
        return {
          results: rankCatalog(data.results.map(candidate), cmd.fields),
          page: cmd.page,
          pages: data.pagination.pages,
          total: data.pagination.items,
          via,
        };
    }
    return { results: [], page: 1, pages: 0, total: 0 };
  }
  if (!cmd.id) throw new Error("Enter a Discogs release ID.");
  if (cmd.action === "release") return edition(await request<Detail>(token, "releases/" + cmd.id, "GET", cmd.signal));
  const id = cmd.id;
  async function addIfMissing() {
    const data = await request<{ releases: unknown[] }>(token, root + "releases/" + id);
    if (!Array.isArray(data.releases)) throw new Error("Couldn’t check your Discogs collection.");
    if (data.releases.length) return { already: true };
    await request(token, root + "folders/1/releases/" + id, "POST");
    return { already: false };
  }
  return navigator.locks?.request("groovebin-" + username + "-" + cmd.id, addIfMissing) ?? addIfMissing();
}
export const discogs = <T>(cmd: Command) => run(cmd) as Promise<T>;
