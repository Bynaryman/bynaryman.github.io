import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Disc3, LoaderCircle, X } from "lucide-react";
import { discogs, message } from "../lib/client";
import { releaseUrl, type Search, type SearchPage, type Edition } from "../lib/discogs";
import { join, merge, type Entry, type Vinyl } from "../lib/records";
import { Connect, Cover, Modal } from "./ui";

// Search only record identifiers. Never send the notes, BPMs or other draft fields.
export function useSuggestions(fields: Search, username: string, pick: (edition: Edition) => void, enabled = true, records: Entry[] = []) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [connect, setConnect] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState<number>();
  const [result, setResult] = useState<{ key: string; page?: SearchPage; error?: string }>();
  const last = useRef(0);
  const request = useRef<AbortController | null>(null);
  const key = JSON.stringify(fields);
  const valid =
    [fields.q, fields.artist, fields.title, fields.catalog, fields.label].join("").trim().length >= 3 || fields.barcode.trim().length >= 8;
  const show = enabled && open && valid;
  const current = result?.key === key ? result : undefined;
  const hits = current?.page?.results.slice(0, 5) ?? [];

  useEffect(() => {
    setActive(-1);
    setLoading(undefined);
    setResult(undefined);
    if (!show || !username) return;
    const pending = new AbortController();
    request.current = pending;
    const timer = setTimeout(
      async () => {
        last.current = Date.now();
        try {
          const page = await discogs<SearchPage>({ action: "search", fields: JSON.parse(key), scanned: false, page: 1, signal: pending.signal });
          if (!pending.signal.aborted) setResult({ key, page });
        } catch (e) {
          if (!pending.signal.aborted) setResult({ key, error: message(e) });
        }
      },
      Math.max(450, 1000 - (Date.now() - last.current))
    );
    return () => {
      clearTimeout(timer);
      pending.abort();
    };
  }, [key, show, username]);

  function close() {
    request.current?.abort();
    setOpen(false);
  }
  async function choose(hit: Vinyl) {
    const signal = request.current?.signal;
    if (loading || !signal || signal.aborted) return;
    setLoading(hit.id!);
    try {
      const detail = current?.page?.edition ?? (await discogs<Edition>({ action: "release", id: hit.id, signal }));
      if (signal.aborted) return;
      if (detail.vinyl.id !== hit.id) throw new Error("Discogs returned a different pressing. Try again.");
      close();
      // A release can lack a cover even when the search result has one.
      pick({ ...detail, vinyl: merge(hit, detail.vinyl) });
    } catch (e) {
      if (!signal.aborted) setResult({ key, page: current?.page, error: message(e) });
    } finally {
      if (!signal.aborted) setLoading(undefined);
    }
  }
  function keyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !show) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (hits.length && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? (active + 1) % hits.length : active <= 0 ? hits.length - 1 : active - 1;
      setActive(next);
      document.getElementById(listId + "-" + next)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && (hits[active] || hits.length === 1)) {
      event.preventDefault();
      void choose(hits[active] ?? hits[0]);
    }
  }
  const input = {
    role: "combobox",
    autoComplete: "off",
    "aria-autocomplete": "list" as const,
    "aria-expanded": !!(show && hits.length),
    "aria-controls": show && hits.length ? listId : undefined,
    "aria-activedescendant": show && hits[active] ? listId + "-" + active : undefined,
    onInput: () => setOpen(true),
    onFocus: () => setOpen(true),
    onKeyDown: keyboard,
  };
  const list = show && (
    <section className="matches" aria-label="Discogs suggestions">
      <div className="match-heading">
        {!username ? (
          <button type="button" className="plain compact accent" onClick={() => setConnect(true)}>
            <Disc3 />
            Connect for suggestions
          </button>
        ) : (
          <span role="status">
            {loading
              ? "Filling record…"
              : !current
                ? "Searching Discogs…"
                : current.error
                  ? current.error
                  : hits.length
                    ? "Discogs · Select a pressing"
                    : "No vinyl matches. Try fewer terms."}
          </span>
        )}
        <button type="button" className="plain icon" aria-label="Dismiss suggestions" onClick={close}>
          <X />
        </button>
      </div>
      {connect && !username && (
        <Modal title="Connect Discogs" close={() => setConnect(false)}>
          <Connect onConnect={() => setConnect(false)} />
        </Modal>
      )}
      {hits.length > 0 && (
        <div role="listbox" aria-label="Matching pressings" id={listId}>
          {hits.map((hit, i) => (
            <button
              type="button"
              className="row"
              role="option"
              aria-selected={i === active}
              id={listId + "-" + i}
              key={hit.id}
              onClick={() => choose(hit)}
              disabled={!!loading}
            >
              <Cover item={hit} />
              <span className="details">
                <strong>
                  {hit.artist} — {hit.title}
                </strong>
                <span className="match-catalog">{join(hit.catalog, hit.label)}</span>
                <small>{join(hit.year, hit.country, hit.format)}</small>
                {records.some((r) => r.id === hit.id) && (
                  <small className="accent">
                    <Check />
                    In collection
                  </small>
                )}
              </span>
              {loading === hit.id && <LoaderCircle className="spin" />}
            </button>
          ))}
        </div>
      )}
      {hits.length > 0 && (
        <small className="match-source">
          <a target="_blank" rel="noopener noreferrer" href={releaseUrl(hits[active]?.id ?? hits[0].id!)}>
            Data provided by Discogs
          </a>
        </small>
      )}
    </section>
  );
  return { input, list, close };
}
