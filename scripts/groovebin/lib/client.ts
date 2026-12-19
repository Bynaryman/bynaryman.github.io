import type { Entry, Vinyl } from "./records";
import { candidate, edition, release, releaseId, searchPlans, type Search, type Detail, type Hits, type Folder } from "./discogs";

export type Save = (vinyl: Vinyl, previous?: Entry, push?: boolean) => Promise<void>;
export type Import = (items: Vinyl[]) => Promise<number>;
export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

// Keep credentials in memory, never in the website, URL, service worker, or storage.
let session: { token: string; username: string } | undefined;
async function request<T>(token: string, path: string, method = "GET"): Promise<T> {
  const response = await fetch("https://api.discogs.com/" + path, {
    method,
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: { Accept: "application/json", Authorization: "Discogs token=" + token },
    signal: AbortSignal.timeout(20000),
  }).catch(() => {
    throw new Error("Discogs is unreachable. Check your connection and try again.");
  });
  if (response.status === 429) throw new Error("Discogs request limit reached. Try again in a minute.");
  if (response.status === 401 || response.status === 403) throw new Error("Discogs denied access. Check your personal token and reconnect.");
  if (response.status === 404) throw new Error("Discogs could not find this release.");
  if (!response.ok) throw new Error("Discogs could not complete this request.");
  return response.json();
}

type Command =
  | { action: "connect"; token: string }
  | { action: "disconnect" }
  | { action: "search"; fields: Search; page: number; scanned: boolean }
  | { action: "release" | "push"; id: number | null }
  | { action: "collection"; page: number };

async function run(cmd: Command) {
  if (cmd.action === "disconnect") {
    session = undefined;
    return { username: "" };
  }
  if (cmd.action === "connect") {
    const token = cmd.token.trim();
    const { username } = await request<{ username: string }>(token, "oauth/identity");
    if (!username || !/^[\w.-]+$/.test(username)) throw new Error("Couldn’t verify this profile.");
    session = { username, token };
    return { username };
  }
  if (!session) throw new Error("Connect Discogs first.");
  const { username, token } = session;
  const root = "users/" + encodeURIComponent(username) + "/collection/";
  if (cmd.action === "collection") {
    const data = await request<Folder>(token, root + "folders/0/releases?per_page=100&page=" + cmd.page);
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
      const detail = edition(await request<Detail>(token, "releases/" + id));
      return { results: [detail.vinyl], edition: detail, total: 1, page: 1, pages: 1 };
    }
    for (const { query, via } of searchPlans(cmd.fields, cmd.scanned)) {
      const data = await request<Hits>(token, "database/search?" + query + "&per_page=25&page=" + cmd.page);
      if (data.results.length)
        return { results: data.results.map(candidate), page: cmd.page, pages: data.pagination.pages, total: data.pagination.items, via };
    }
    return { results: [], page: 1, pages: 0, total: 0 };
  }
  if (!cmd.id) throw new Error("Enter a Discogs release ID.");
  if (cmd.action === "release") return edition(await request<Detail>(token, "releases/" + cmd.id));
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
