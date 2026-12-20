import { useEffect, useRef, useState } from "react";
import { Camera, Images, RefreshCw, ChevronRight, Check, ListChecks } from "lucide-react";
import { message } from "../lib/client";
import { quantity } from "../lib/copies";
import { join, type Vinyl } from "../lib/records";
import { batchEntries, collectionSnapshot, findBatchItem, pause, type Shelf } from "../lib/batch";
import { Busy, Connect, Cover, ErrorNote, Modal } from "./ui";
import { CopyDialog } from "./copies";
import { releaseUrl } from "../lib/discogs";

type Row = { term: string; label: string; hits: Vinyl[]; error?: string; photo?: File };
type Props = { username: string; close: () => void };
function Thumbnail({ file }: { file: File }) {
  const [url, set] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(file);
    set(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url ? <img className="scan-thumb" src={url} alt={file.name} /> : null;
}
export function Batch({ username, close }: Props) {
  const [shelf, setShelf] = useState<Shelf>();
  const [tick, retry] = useState(0);
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const [codes, type] = useState("");
  const [expanded, expand] = useState(true);
  const [rows, show] = useState<Row[]>([]);
  const [focus, choose] = useState<Vinyl>();
  const [saved, mark] = useState<Set<number>>(new Set());
  const [status, busy] = useState("");
  const job = useRef<AbortController | null>(null);
  const photos = useRef<HTMLInputElement>(null),
    camera = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!username) return;
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    setShelf(undefined);
    collectionSnapshot(signal)
      .then((result) => {
        if (!signal.aborted) setShelf(result);
      })
      .catch((e) => {
        if (!signal.aborted) setError(message(e));
      });
    return () => {
      controller.abort();
      job.current?.abort();
    };
  }, [username, tick]);
  const labels = new Map<string, number>();
  for (const { item } of shelf?.values() ?? []) {
    for (const l of item.label.split(", ").filter(Boolean)) labels.set(l, (labels.get(l) ?? 0) + 1);
  }
  const common = [...labels].sort((a, b) => b[1] - a[1]).slice(0, 3);
  async function check(values: (string | File)[]) {
    if (!shelf || !values.length || status) return;
    const active = new AbortController();
    const { signal } = active;
    job.current = active;
    const batchLabel = label.trim();
    if (values.every((v) => typeof v === "string")) type("");
    expand(false);
    const cache = new Map<string, Vinyl[]>();
    let seen = false;
    for (const [i, value] of values.entries()) {
      if (signal.aborted) break;
      const photo = typeof value === "string" ? undefined : value;
      let term = typeof value === "string" ? value : "";
      const progress = (note: string) => {
        if (!signal.aborted) busy(i + 1 + " / " + values.length + " · " + note);
      };
      progress("Checking Discogs…");
      try {
        if (photo) {
          const { scan } = await import("../lib/recognition");
          if (signal.aborted) break;
          const { fields } = await scan(photo, progress);
          term = fields.barcode || fields.catalog || fields.q;
          if (!term) throw Error("No readable number. Enter it by hand.");
        }
        progress("Checking Discogs…");
        let hits = cache.get(term);
        if (!hits) {
          if (seen) await pause(signal);
          seen = true;
          hits = await findBatchItem(term, batchLabel, shelf, signal);
          cache.set(term, hits);
        }
        if (!signal.aborted) show((prev) => [...prev, { term, label: batchLabel, hits: hits!, photo }]);
      } catch (e) {
        if (!signal.aborted) show((prev) => [...prev, { term, label: batchLabel, hits: [], photo, error: message(e) }]);
      }
    }
    if (!signal.aborted) busy("");
  }
  const disabled = !shelf || !!status;
  const terms = batchEntries(codes);
  return (
    <Modal title="Batch check" close={close}>
      {!username ? (
        <Connect />
      ) : (
        <div className="stack batch-check">
          <div className="heading">
            {shelf ? (
              <strong className="accent">Discogs · {quantity([...shelf.values()].reduce((total, r) => total + r.count, 0))}</strong>
            ) : error ? (
              <ErrorNote>{error}</ErrorNote>
            ) : (
              <Busy>Counting Discogs copies…</Busy>
            )}
            <button className="plain icon" aria-label="Refresh counts" disabled={!!status || (!shelf && !error)} onClick={() => retry((t) => t + 1)}>
              <RefreshCw />
            </button>
          </div>
          {!expanded && (
            <button className="outline" type="button" disabled={!!status} onClick={() => expand(true)}>
              <ListChecks />
              More numbers or photos
            </button>
          )}
          <form
            hidden={!expanded}
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void check(terms);
            }}
          >
            <label>
              Label filter
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="All labels" disabled={!!status} autoComplete="off" />
            </label>
            {!!common.length && (
              <div className="label-choices">
                {common.map(([name]) => (
                  <button
                    type="button"
                    className="plain compact"
                    key={name}
                    disabled={!!status}
                    aria-pressed={name === label}
                    onClick={() => setLabel(label === name ? "" : name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
            <label>
              Catalog numbers
              <textarea
                ref={editor}
                rows={2}
                placeholder="AFR008, ZFR 002, AFR 010"
                autoComplete="off"
                spellCheck={false}
                value={codes}
                onChange={(e) => type(e.target.value)}
                disabled={!!status}
              />
            </label>
            <div className="batch-actions">
              <button
                type="button"
                disabled={disabled}
                className="outline icon"
                aria-label="Take label photo"
                onClick={() => camera.current?.click()}
              >
                <Camera />
              </button>
              <button type="button" disabled={disabled} className="outline" onClick={() => photos.current?.click()}>
                <Images />
                Photos
              </button>
              <button type="submit" className="primary" disabled={disabled || !terms.length}>
                <ListChecks />
                Check{terms.length ? " " + terms.length : ""}
              </button>
            </div>
            <input
              hidden
              ref={camera}
              aria-label="Camera photo"
              type="file"
              capture="environment"
              accept="image/*"
              onChange={(e) => {
                void check(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <input
              hidden
              ref={photos}
              aria-label="Select label photos"
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => {
                void check(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </form>
          {status && (
            <div className="heading">
              <Busy>{status}</Busy>
              <button
                className="plain compact"
                onClick={() => {
                  job.current?.abort();
                  busy("");
                }}
              >
                Stop
              </button>
            </div>
          )}
          {expanded && !rows.length && !status && (
            <small>Separate numbers with commas or lines, or pick several label photos. Checking won’t change your collection.</small>
          )}
          {shelf && !!rows.length && (
            <>
              <div className="heading">
                <h3>Results · {rows.length}</h3>
                <button
                  disabled={!!status}
                  className="plain compact"
                  onClick={() => {
                    expand(true);
                    show([]);
                    mark(new Set());
                  }}
                >
                  Clear results
                </button>
              </div>
              {rows.map(({ term, hits, photo, error, label: filter }, i) => {
                const count = hits.reduce((sum, h) => sum + (shelf.get(h.id!)?.count || 0), 0);
                return (
                  <section className="check-result" key={i}>
                    <div className="result-code">
                      {photo && <Thumbnail file={photo} />}
                      <strong>{term || "Photo " + (i + 1)}</strong>
                      {hits.length > 0 && <strong className={count ? "accent" : ""}>{quantity(count)}</strong>}
                    </div>
                    {filter && !hits.length && <small>{filter}</small>}
                    {!hits.length ? (
                      <div className="heading">
                        <small>{error || "No exact match. Check the code or label."}</small>
                        <button
                          disabled={!!status}
                          className="plain accent compact"
                          onClick={() => {
                            expand(true);
                            type(term);
                            setLabel(filter);
                            requestAnimationFrame(() => {
                              editor.current?.focus();
                              editor.current?.scrollIntoView({ block: "center" });
                            });
                          }}
                        >
                          Edit
                        </button>
                      </div>
                    ) : (
                      <>
                        {hits.length > 1 && <small>{hits.length} pressings · Pick your version</small>}
                        {hits.map((hit) => (
                          <button className="row" key={hit.id} onClick={() => choose(hit)}>
                            <Cover item={hit} />
                            <span className="details">
                              <strong>
                                {hit.artist} — {hit.title}
                              </strong>
                              <small>{join(hit.catalog, hit.label, hit.year, hit.country)}</small>
                              <span className="match-catalog">
                                {saved.has(hit.id!) && <Check />}
                                {quantity(shelf.get(hit.id!)?.count || 0)} · Grade / add
                              </span>
                            </span>
                            <ChevronRight />
                          </button>
                        ))}
                        <a className="match-source" target="_blank" rel="noopener noreferrer" href={releaseUrl(hits[0].id!)}>
                          Data provided by Discogs
                        </a>
                      </>
                    )}
                  </section>
                );
              })}
            </>
          )}
          {focus && (
            <CopyDialog
              key={focus.id}
              item={focus}
              username={username}
              close={() => choose(undefined)}
              update={(data) =>
                setShelf((old) => {
                  if (!old) return old;
                  const next = new Map(old);
                  if (data.copies.length) next.set(focus.id!, { item: focus, count: data.copies.length });
                  else next.delete(focus.id!);
                  return next;
                })
              }
              saved={() => mark((old) => new Set(old).add(focus.id!))}
            />
          )}
        </div>
      )}
    </Modal>
  );
}
