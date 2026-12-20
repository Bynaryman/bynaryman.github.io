import { useState } from "react";
import { Check, ChevronDown, Download, FileSpreadsheet, Plus, RefreshCw, Search, SlidersHorizontal, Upload } from "lucide-react";
import { initialFilters, keyFor, matches, pending, type Entry, type Vinyl } from "../lib/records";
import type { SearchPage } from "../lib/discogs";
import { downloadCSV, parseCSV } from "../lib/csv";
import { discogs, message, type Import } from "../lib/client";
import { Busy, Connect, Remember, Empty, ErrorNote, Modal, RecordList } from "./ui";

type Props = {
  records: Entry[];
  loading: boolean;
  open: (r: Entry) => void;
  queue: boolean;
  add: () => void;
  onImport: () => void;
};
const filterLabels = { artist: "Artist", label: "Label", year: "Year", min: "Min BPM", max: "Max BPM" };
export function Library({ records, loading, open, queue, add, onImport }: Props) {
  const [sort, setSort] = useState("recent"),
    [query, setQuery] = useState(""),
    [expanded, setExpanded] = useState(false);
  const [filters, setFilters] = useState(initialFilters),
    [limit, setLimit] = useState(50);
  const base = queue ? records.filter(pending) : records;
  const filtered = base.filter((r) => matches(r, query, filters));
  if (sort === "artist" || sort === "title") filtered.sort((a, b) => a[sort].localeCompare(b[sort]));
  if (sort === "year") filtered.sort((a, b) => Number(b.year) - Number(a.year));
  const active = Object.values(filters).filter(Boolean).length;
  function reset() {
    setQuery("");
    setFilters(initialFilters);
  }
  return (
    <section className="stack library">
      <div className="heading">
        <h1>
          {queue ? "BPM queue" : "Collection"} <small>{base.length}</small>
        </h1>
        {!queue && (
          <div className="actions">
            {records.length > 0 && (
              <button className="outline" onClick={onImport}>
                <Upload />
                Import CSV
              </button>
            )}
            {records.length > 0 && (
              <button disabled={!filtered.length} className="outline" onClick={() => downloadCSV(filtered)}>
                <Download />
                Export {query || active ? "results" : "CSV"}
              </button>
            )}
            <button className="primary" onClick={add}>
              <Plus />
              Add record
            </button>
          </div>
        )}
      </div>
      {queue && <p>Records with missing tempos. Open a record to add BPMs as you listen.</p>}
      {!!base.length && (
        <>
          <div className="search-row">
            <div className="search-box">
              <Search />
              <input
                type="search"
                aria-label="Search collection"
                placeholder="Search records or tracks"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                className={"plain filters " + (active ? "accent" : "")}
                aria-expanded={expanded}
                aria-label="Filters"
                onClick={() => setExpanded(!expanded)}
              >
                <SlidersHorizontal />
                <span>Filters {active || ""}</span>
              </button>
            </div>
            <div className="select">
              <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="recent">Newest added</option>
                <option value="artist">Artist</option>
                <option value="title">Title</option>
                <option value="year">Release year</option>
              </select>
              <ChevronDown />
            </div>
          </div>
          {expanded && (
            <div className="fields filters-list">
              {(Object.keys(filterLabels) as (keyof typeof filterLabels)[]).map((k) => (
                <label key={k}>
                  {filterLabels[k]}
                  <input
                    value={filters[k]}
                    inputMode={["artist", "label"].includes(k) ? "text" : "decimal"}
                    onChange={(e) => setFilters({ ...filters, [k]: e.target.value })}
                  />
                </label>
              ))}
              <button className="plain" onClick={reset}>
                Clear all
              </button>
            </div>
          )}
          {(active > 0 || query) && <small>{filtered.length} matching records</small>}
        </>
      )}
      {loading ? (
        <Busy>Loading collection…</Busy>
      ) : !records.length ? (
        <Empty onImport={onImport} />
      ) : !base.length ? (
        <div className="empty">
          <Check className="accent" />
          <h3>All tracks have BPMs</h3>
        </div>
      ) : !filtered.length ? (
        <div className="empty">
          <p>No matching records.</p>
          <button className="outline" onClick={reset}>
            Clear filters
          </button>
        </div>
      ) : (
        <RecordList records={filtered.slice(0, limit)} open={open} />
      )}
      {filtered.length > limit && (
        <button className="outline more" onClick={() => setLimit(limit + 50)}>
          Show more records
        </button>
      )}
    </section>
  );
}

type TransferProps = {
  csv: boolean;
  username: string;
  close: () => void;
  remembered: boolean;
  transfer: Import;
  done: () => void;
};
export function Transfer({ csv, username, close, remembered, transfer, done }: TransferProps) {
  const [batch, setBatch] = useState<ReturnType<typeof parseCSV>>(),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const [result, setResult] = useState("");
  async function file(f: File) {
    setError("");
    setBusy("Reading CSV…");
    setBatch(undefined);
    try {
      setBatch(parseCSV(await f.text()));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  async function run() {
    setError("");
    setBusy("Preparing records…");
    try {
      let count = 0,
        total = 0;
      if (csv && batch) {
        total = batch.items.length;
        count = await transfer(batch.items);
      } else {
        const seen = new Set<string>();
        let page = 1;
        while (true) {
          setBusy("Syncing Discogs · page " + page + "…");
          const data = await discogs<SearchPage>({ action: "collection", page });
          const unique: Vinyl[] = [];
          for (const item of data.results) {
            const key = keyFor(item);
            if (seen.has(key)) continue;
            unique.push(item);
            seen.add(key);
          }
          count += await transfer(unique);
          total += unique.length;
          if (page >= data.pages) break;
          page++;
        }
      }
      setResult(total + " records processed · " + count + " new · " + (total - count) + " already in your collection");
    } catch (e) {
      setError(message(e) + " Completed batches are saved. It’s safe to retry.");
    } finally {
      setBusy("");
    }
  }
  return (
    <Modal title={csv ? "Import CSV" : username ? "Discogs profile" : "Connect Discogs"} close={close} busy={!!busy}>
      <div className="stack">
        {result ? (
          <>
            <h3>{csv ? "Import" : "Sync"} complete</h3>
            <p>{result}</p>
            <button className="primary" onClick={done}>
              View collection
            </button>
          </>
        ) : csv ? (
          <>
            <p>Choose your Discogs collection export or a Groovebin CSV. Matching pressing IDs are merged. Existing BPMs are kept.</p>
            <label className="picker">
              <FileSpreadsheet />
              Choose CSV
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={!!busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void file(f);
                  e.target.value = "";
                }}
              />
            </label>
            {batch && (
              <>
                <h3>{batch.items.length} unique records</h3>
                <small>
                  {batch.duplicates} repeated rows · {batch.skipped} invalid rows skipped
                </small>
                <div className="preview-list">
                  {batch.items.slice(0, 5).map((v) => (
                    <div key={keyFor(v)}>
                      {v.artist} · {v.title}
                    </div>
                  ))}
                </div>
                <button className="primary" disabled={!!busy} onClick={run}>
                  Import records
                </button>
              </>
            )}
          </>
        ) : username ? (
          <>
            <h3>
              Connected as{" "}
              <a
                className="text-link"
                target="_blank"
                rel="noopener noreferrer"
                href={"https://www.discogs.com/user/" + encodeURIComponent(username)}
              >
                {username}
              </a>
            </h3>
            <p>Sync imports your Discogs records and keeps your BPMs and notes. Open a record to load its tracks.</p>
            <Remember
              checked={remembered}
              disabled={!!busy}
              change={async (enabled) => {
                setError("");
                setBusy("Updating sign-in…");
                try {
                  await discogs({ action: "remember", enabled });
                } catch (e) {
                  setError(message(e));
                } finally {
                  setBusy("");
                }
              }}
            />
            <button className="primary" disabled={!!busy} onClick={run}>
              <RefreshCw />
              Sync collection
            </button>
            <button
              className="outline"
              disabled={!!busy}
              onClick={async () => {
                try {
                  setBusy("Disconnecting…");
                  await discogs({ action: "disconnect" });
                  close();
                } catch (e) {
                  setError(message(e));
                } finally {
                  setBusy("");
                }
              }}
            >
              Disconnect
            </button>
          </>
        ) : (
          <Connect />
        )}
        {busy && <Busy>{busy}</Busy>}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}
