import { useEffect, useRef, useState } from "react";
import { Camera, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { discogs, message } from "../lib/client";
import { emptyRecord, type Entry, type Vinyl } from "../lib/records";
import { emptySearch, releaseId, type Search as Terms, type SearchPage } from "../lib/discogs";
import { Busy, Connect, Cover, Details, ErrorNote, Modal } from "./ui";

export function LiveCamera({ done, fallback }: { done: (file: File) => void; fallback: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let stream: MediaStream | undefined,
      active = true;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } },
        audio: false,
      })
      .then((s) => {
        stream = s;
        if (!active) return stop();
        video.current!.srcObject = s;
      })
      .catch(() => {
        if (active) setError("Camera unavailable. Allow camera access or choose a saved photo.");
      });
    return () => {
      active = false;
      stop();
    };
  }, []);
  function snap() {
    const v = video.current!,
      canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    canvas.toBlob(
      (b) => {
        if (b) done(new File([b], "record.jpg", { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.95
    );
  }
  return (
    <div className="stack">
      {!error && <video autoPlay muted playsInline ref={video} onCanPlay={() => setReady(true)} />}
      <ErrorNote>{error}</ErrorNote>
      {ready && (
        <button className="primary" onClick={snap}>
          <Camera />
          Capture
        </button>
      )}
      <button className="outline" onClick={fallback}>
        Choose photo
      </button>
    </div>
  );
}

const labels = {
  artist: "Artist",
  title: "Title",
  catalog: "Catalog number",
  label: "Label",
  barcode: "Barcode",
  year: "Year",
};
type Props = {
  start: { file?: File; query?: string; advanced?: boolean };
  close: () => void;
  username: string;
  connected: (name: string) => void;
  records: Entry[];
  open: (r: Entry) => void;
  manual: (v: Vinyl) => void;
  select: (v: Vinyl) => void;
};
export function Lookup({ start, close, username, connected, records, open, manual, select }: Props) {
  const [fields, setFields] = useState({ ...emptySearch, q: start.query || "" });
  const [advanced, setAdvanced] = useState(!!start.advanced),
    [text, setText] = useState("");
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [results, setResults] = useState<SearchPage>();
  const [needsAuth, setNeedsAuth] = useState(false);
  const [auto, setAuto] = useState(false);
  const [preview, setPreview] = useState("");
  const initialized = useRef(false);
  const valid = Object.values(fields).some((v) => v.trim().length);
  async function search(terms: Terms, scanned = false, page = 1, authorized = !!username) {
    setError("");
    setAuto(scanned);
    if (!authorized) {
      setNeedsAuth(true);
      return;
    }
    setBusy("Searching Discogs…");
    try {
      const data = await discogs<SearchPage>({ action: "search", fields: terms, page, scanned });
      if (scanned && data.results.length) setAdvanced(false);
      setResults((prev) => (page > 1 && prev ? { ...data, results: [...prev.results, ...data.results] } : data));
    } catch (e) {
      setError(message(e));
      if (message(e).includes("reconnect")) setNeedsAuth(true);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    if (start.file) {
      const url = URL.createObjectURL(start.file);
      setPreview(url);
      return () => URL.revokeObjectURL(url);
    }
  }, [start.file]);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (start.file) {
      setBusy("Opening photo…");
      import("../lib/recognition")
        .then((m) => m.scan(start.file!, setBusy))
        .then(({ fields: terms, text }) => {
          setText(text);
          setFields(terms);
          setAdvanced(true);
          setBusy("");
          if (!terms.q && !terms.catalog && !terms.barcode) {
            setError("No clear text or barcode found. Try a closer photo or enter details.");
            return;
          }
          return search(terms, true);
        })
        .catch((e) => {
          setBusy("");
          setError("Couldn’t read this photo. Try a clear, upright label or enter the details. " + message(e));
        });
    } else if (start.query?.trim() && !start.advanced) void search(fields);
  }, []);
  function change(key: keyof Terms, value: string) {
    setFields((f) => ({ ...f, [key]: value }));
    setResults(undefined);
    setError("");
    setAuto(false);
  }
  async function choose(hit: Vinyl) {
    const previous = records.find((r) => r.id === hit.id);
    if (previous) return open(previous);
    setBusy("Loading pressing and tracklist…");
    setError("");
    try {
      const vinyl = hit.tracks.length ? hit : (await discogs<{ vinyl: Vinyl }>({ action: "release", id: hit.id })).vinyl;
      select(vinyl);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  return (
    <Modal title="Find a pressing" close={close}>
      <div className="stack">
        {preview && (
          <div className="photo">
            <img alt="Record photo" src={preview} />
            <div>
              <strong>{text ? "Scan complete" : "Record photo"}</strong>
              <small>Processed on this device</small>
              {text && (
                <details>
                  <summary>Recognized text</summary>
                  <p>{text}</p>
                </details>
              )}
            </div>
          </div>
        )}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void search(fields);
          }}
        >
          <div className="search-box">
            <Search />
            <input
              placeholder="Keywords, release link or [r12345]"
              aria-label="Keywords"
              value={fields.q}
              onChange={(e) => change("q", e.target.value)}
            />
            {fields.q && (
              <button type="button" className="icon plain" aria-label="Clear keywords" onClick={() => change("q", "")}>
                <X />
              </button>
            )}
            <button
              type="button"
              aria-label="Search fields"
              aria-expanded={advanced}
              className={"icon plain " + (advanced ? "accent" : "")}
              onClick={() => setAdvanced(!advanced)}
            >
              <SlidersHorizontal />
            </button>
          </div>
          {!advanced && Object.keys(labels).some((k) => fields[k as keyof Terms]) && (
            <button className="plain compact" type="button" onClick={() => setAdvanced(true)}>
              {Object.keys(labels)
                .map((k) => fields[k as keyof Terms])
                .filter(Boolean)
                .join(" · ")}{" "}
              · Edit
            </button>
          )}
          {advanced && (
            <div className="fields">
              {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
                <label key={key}>
                  {labels[key]}
                  <input
                    value={fields[key]}
                    inputMode={["year", "barcode"].includes(key) ? "numeric" : "text"}
                    onChange={(e) => change(key, e.target.value)}
                  />
                </label>
              ))}
            </div>
          )}
          {!needsAuth && (
            <button className="primary" disabled={!valid || !!busy}>
              <Search />
              Search Discogs
            </button>
          )}
        </form>
        {busy && <Busy>{busy}</Busy>}
        <ErrorNote>{error}</ErrorNote>
        {needsAuth && (
          <Connect
            onConnect={(name) => {
              connected(name);
              setNeedsAuth(false);
              if (valid) void search(fields, auto, 1, true);
            }}
          />
        )}
        {results && (
          <section className="stack">
            <h3>
              {results.total
                ? results.total.toLocaleString() + " matching pressing" + (results.total === 1 ? "" : "s") + (results.via ? " by " + results.via : "")
                : "No matching pressings"}
            </h3>
            {!results.total && <p>Try fewer terms or check the catalog number on the center label.</p>}
            <div className="record-list">
              {results.results.map((hit, i) => (
                <button disabled={!!busy} className="row" key={hit.id + "-" + i} onClick={() => choose(hit)}>
                  <Cover item={hit} />
                  <Details item={hit} />
                  {records.some((r) => r.id === hit.id) && <small className="accent">In collection</small>}
                </button>
              ))}
            </div>
            {results.page < results.pages && (
              <button className="outline" disabled={!!busy} onClick={() => search(fields, auto, results.page + 1)}>
                Load more
              </button>
            )}
          </section>
        )}
        <button
          className="plain more"
          onClick={() =>
            manual({
              ...emptyRecord(),
              ...fields,
              title: fields.title || (!releaseId(fields.q) ? fields.q : ""),
              id: releaseId(fields.q),
            })
          }
        >
          <Plus />
          Enter manually
        </button>
      </div>
    </Modal>
  );
}
