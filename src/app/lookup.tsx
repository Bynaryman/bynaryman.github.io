import { useEffect, useRef, useState } from "react";
import { Camera, Plus, Search, ScanSearch, SlidersHorizontal, X } from "lucide-react";
import { discogs, message } from "../lib/client";
import { emptyRecord, type Entry, type Vinyl } from "../lib/records";
import { emptySearch, releaseId, type Search as Terms, type SearchPage } from "../lib/discogs";
import { Busy, Connect, ErrorNote, Modal } from "./ui";

import { useSuggestions } from "./suggestions";
import { Compare } from "./compare";
import { matchArtwork, rankPressings } from "../lib/artwork";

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
  artworkKey: string;
  setArtworkKey: (key: string) => void;
  start: { file?: File; query?: string; advanced?: boolean };
  close: () => void;
  username: string;
  records: Entry[];
  open: (r: Entry) => void;
  manual: (v: Vinyl) => void;
  select: (v: Vinyl, images: string[]) => void;
};
export function ArtworkSettings({ enabled, update, current = false }: { enabled: boolean; update: (key: string) => void; current?: boolean }) {
  const [dialog, setDialog] = useState(false);
  const [key, set] = useState("");
  function close() {
    set("");
    setDialog(false);
  }
  return (
    <>
      <button className="plain compact artwork-control" onClick={() => setDialog(true)}>
        <ScanSearch />
        {enabled ? "Art match on · Google" : current ? "Identify by artwork" : "Match by artwork"}
      </button>
      {dialog && (
        <Modal title="Match by artwork" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!enabled && !key.trim()) return;
              update(enabled ? "" : key.trim());
              close();
            }}
          >
            <p>Look up a sleeve or label even when there’s no readable text. Check the suggested pressing against Discogs photos.</p>
            <p>
              {enabled ? "This tab sends" : "Turning this on sends"} a resized copy of{" "}
              {current && !enabled ? "this photo and new scans" : "each new scan"} to Google Cloud Vision. Google may charge for requests.
            </p>
            {!enabled && (
              <>
                <label>
                  Cloud Vision API key
                  <input
                    type="password"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={key}
                    onChange={(e) => set(e.target.value)}
                    required
                  />
                </label>
                <small>
                  Enable{" "}
                  <a href="https://console.cloud.google.com/apis/library/vision.googleapis.com" target="_blank" rel="noopener noreferrer">
                    Cloud Vision
                  </a>{" "}
                  and create an{" "}
                  <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">
                    API key
                  </a>{" "}
                  restricted to it. The key stays in memory until you turn this off or reload.
                </small>
              </>
            )}
            <button className="primary" disabled={!enabled && !key.trim()}>
              {enabled ? "Turn off and forget key" : current ? "Enable and match photo" : "Enable for this tab"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Lookup({ start, close, username, records, open, manual, select, artworkKey, setArtworkKey }: Props) {
  const [fields, setFields] = useState({ ...emptySearch, q: start.query || "" });
  const [advanced, setAdvanced] = useState(!!start.advanced);
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [results, setResults] = useState<SearchPage>();
  const [needsAuth, setNeedsAuth] = useState(false);
  const [auto, setAuto] = useState(false);
  const [editing, setEditing] = useState(false);
  const [file, setFile] = useState(start.file);
  const [preview, setPreview] = useState("");
  const [hints, setHints] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const artwork = useRef<{ queries: string[]; ids: number[] }>({ queries: [], ids: [] });
  const controller = useRef(new AbortController());
  const initialized = useRef(false);
  const valid = Object.values(fields).some((v) => v.trim().length);
  const compare = results && results.results.length > 0 && !editing;
  const suggestions = useSuggestions(
    fields,
    username,
    (edition) => {
      setError("");
      if (preview) {
        setEditing(false);
        setResults({ results: [edition.vinyl], edition, page: 1, pages: 1, total: 1 });
      } else choose(edition.vinyl, edition.images);
    },
    !!username && !compare && !needsAuth && !busy,
    records
  );
  async function search(terms: Terms, scanned = false, page = 1, authorized = !!username) {
    if (controller.current.signal.aborted) return;
    setError("");
    setAuto(scanned);
    if (!authorized) {
      setNeedsAuth(true);
      return;
    }
    setBusy("Searching Discogs…");
    try {
      const lookup = (fields: Terms) => discogs<SearchPage>({ action: "search", fields, page, scanned });
      let data = await lookup(terms);
      const { queries, ids } = artwork.current;
      if (queries.includes(terms.q)) {
        if (page === 1 && terms.q === queries[0] && queries[1] && !data.total && !controller.current.signal.aborted) {
          const alternate = { ...emptySearch, q: queries[1] };
          data = await lookup(alternate);
          setFields(alternate);
        }
        data.results = rankPressings(data.results, ids);
      }
      if (data.results.length) {
        setAdvanced(false);
        setEditing(false);
      }
      setResults((prev) => (page > 1 && prev ? { ...data, results: [...prev.results, ...data.results] } : data));
    } catch (e) {
      setError(message(e));
      if (message(e).includes("reconnect")) setNeedsAuth(true);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function useHint(q: string) {
    const terms = { ...emptySearch, q };
    setFields(terms);
    setAdvanced(false);
    return search(terms);
  }
  async function identify(photo: File, key: string) {
    setResults(undefined);
    setError("");
    setHints([]);
    artwork.current = { queries: [], ids: [] };
    setNote("");
    setAdvanced(false);
    if (key) {
      setBusy("Matching artwork…");
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), 20000);
      const stop = () => abort.abort();
      controller.current.signal.addEventListener("abort", stop);
      try {
        artwork.current = await matchArtwork(photo, key, abort.signal);
        const choices = artwork.current.queries;
        if (choices.length) {
          setHints(choices);
          setBusy("");
          return useHint(choices[0]);
        }
        setNote("No artwork match. Using the label and barcode instead.");
      } catch (e) {
        setNote((abort.signal.aborted ? "Artwork lookup timed out." : message(e)) + " Using the label and barcode instead.");
      } finally {
        clearTimeout(timer);
        controller.current.signal.removeEventListener("abort", stop);
      }
    }
    if (controller.current.signal.aborted) return;
    setBusy("Opening photo…");
    try {
      const { scan } = await import("../lib/recognition");
      const { fields: terms } = await scan(photo, setBusy);
      setFields(terms);
      setBusy("");
      if (!terms.q && !terms.catalog && !terms.barcode) {
        setError("No readable label or barcode. Try another photo or add a search term.");
        return;
      }
      await search(terms, true);
    } catch {
      setBusy("");
      setError("Couldn’t read this photo. Try a JPEG or PNG, or search below.");
    }
  }
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (start.file) void identify(start.file, artworkKey);
    else if (start.query?.trim() && !start.advanced) void search(fields);
    return () => controller.current.abort();
  }, []);
  function change(key: keyof Terms, value: string) {
    artwork.current = { queries: [], ids: [] };
    setFields((f) => ({ ...f, [key]: value }));
    setNote("");
    setResults(undefined);
    setError("");
    setAuto(false);
  }
  function choose(hit: Vinyl, images: string[]) {
    const previous = records.find((r) => r.id === hit.id);
    if (previous) open(previous);
    else select(hit, images);
  }
  return (
    <Modal title={compare ? "Compare pressings" : "Find a pressing"} close={close}>
      <div className="stack lookup">
        {busy && <Busy>{busy}</Busy>}
        <ErrorNote>{error}</ErrorNote>
        {compare ? (
          <Compare
            data={results}
            photo={preview}
            addPhoto={setFile}
            records={records}
            choose={choose}
            edit={() => setEditing(true)}
            busy={!!busy}
            more={() => search(fields, auto, results.page + 1)}
          />
        ) : (
          <>
            {preview && (
              <div className="photo">
                <img alt="Your record" src={preview} />
                {!busy && (
                  <div className="photo-options">
                    <ArtworkSettings
                      enabled={!!artworkKey}
                      current
                      update={(key) => {
                        setArtworkKey(key);
                        if (key && file) void identify(file, key);
                      }}
                    />
                    {artworkKey && file && (
                      <button className="plain compact" onClick={() => identify(file, "")}>
                        Read label or barcode
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {note && <small>{note}</small>}
            {results?.total === 0 && !busy && <p>No matching pressings. Try another image or fewer search terms.</p>}
            {results && results.total > 0 && (
              <button className="plain compact accent" onClick={() => setEditing(false)}>
                Back to photos
              </button>
            )}
            {!busy && hints.length > 0 && (
              <div className="hints">
                <small>Artwork suggestions</small>
                {hints.map((q) => (
                  <button key={q} className="plain compact" onClick={() => useHint(q)}>
                    {q}
                  </button>
                ))}
              </div>
            )}
            {needsAuth ? (
              <Connect
                onConnect={() => {
                  setNeedsAuth(false);
                  if (valid) void search(fields, auto, 1, true);
                }}
              />
            ) : (
              !busy && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    suggestions.close();
                    void search(fields, auto);
                  }}
                >
                  <div className="search-box">
                    <Search />
                    <input
                      {...suggestions.input}
                      placeholder="Artist, title, barcode or link"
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
                            {...suggestions.input}
                            value={fields[key]}
                            inputMode={["year", "barcode"].includes(key) ? "numeric" : "text"}
                            onChange={(e) => change(key, e.target.value)}
                          />
                        </label>
                      ))}
                    </div>
                  )}

                  {suggestions.list}
                  <button className="primary" disabled={!valid || !!busy}>
                    <Search />
                    Search Discogs
                  </button>
                </form>
              )
            )}
          </>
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
