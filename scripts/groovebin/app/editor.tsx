import { Fragment, useEffect, useRef, useState } from "react";
import { AudioLines, Camera, Check, Disc3, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { discogs, message, type Save } from "../lib/client";
import { blankTrack, bpm, completed, join, merge, tempo, type Entry, type Track, type Vinyl } from "../lib/records";
import { CopySummary } from "./copies";
import { Inspect } from "./compare";
import { useSuggestions } from "./suggestions";
import { emptySearch, releaseUrl, type Edition } from "../lib/discogs";
import { Busy, Connect, Cover, Details, ErrorNote, Modal } from "./ui";

function Tap({ apply, close, title }: { apply: (value: string) => void; close: () => void; title: string }) {
  const [taps, setTaps] = useState<number[]>([]);
  const value = tempo(taps);
  function hit() {
    const time = performance.now();
    setTaps((old) => (time - old[old.length - 1] > 2400 ? [time] : [...old.slice(-11), time]));
  }
  return (
    <Modal title="Tap tempo" close={close}>
      <div className="stack centered">
        <strong>{title}</strong>
        <button className="tap" onClick={hit}>
          <AudioLines />
          {value ? value + " BPM" : "Tap to the beat"}
        </button>
        <small>{taps.length} taps · Pause for 2.4 seconds to restart</small>
        <div className="actions">
          <button className="outline" onClick={() => setTaps([])}>
            <RotateCcw />
            Reset
          </button>
          <button className="primary" disabled={!value} onClick={() => apply(value)}>
            Use BPM
          </button>
        </div>
      </div>
    </Modal>
  );
}

const metadata = {
  artist: "Artist",
  title: "Title",
  label: "Label",
  catalog: "Catalog number",
  year: "Year",
  country: "Country",
  barcode: "Barcode",
  format: "Format",
};
type Props = {
  item: Vinyl;
  images?: string[];
  previous?: Entry;
  manual?: boolean;
  username: string;
  save: Save;
  remove: (r: Entry) => Promise<void>;
  close: () => void;
  scanNext: () => void;
  back: boolean;
};
export function Editor({ item, images, previous, manual, username, save, remove, close, scanNext, back }: Props) {
  const [v, set] = useState(item),
    [editing, setEditing] = useState(!!manual),
    [editingTracks, setEditingTracks] = useState(!!manual);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [tap, setTap] = useState<number | null>(null);
  const [push, setPush] = useState(false),
    [confirm, setConfirm] = useState(false),
    [auth, setAuth] = useState(false);
  const [gallery, setGallery] = useState(images ?? []);
  const [inspecting, setInspecting] = useState(false);
  const loaded = useRef(false);
  const fields = { ...emptySearch, artist: v.artist, title: v.title, label: v.label, catalog: v.catalog, year: v.year, barcode: v.barcode };
  // A single box can also contain a combined artist and catalog query.
  if (!v.catalog && (!v.artist || !v.title)) {
    fields.q = v.artist || v.title;
    fields.artist = fields.title = "";
  }
  const suggestions = useSuggestions(
    fields,
    username,
    ({ vinyl, images }) => {
      setGallery(images);
      set((old) => ({ ...merge(old, vinyl), id: vinyl.id }));
      setEditing(false);
      setEditingTracks(!vinyl.tracks.length);
      setError("");
    },
    !!manual && editing && !v.id && !busy
  );

  const partial = !item.tracks.length || item.tracks.some((t) => !t.title || t.title === "Unassigned tempo");
  function updateTrack(index: number, fields: Partial<Track>) {
    set((old) => ({
      ...old,
      tracks: old.tracks.map((t, i) => (i === index ? { ...t, ...fields } : t)),
    }));
  }
  async function fetchTracks() {
    setBusy("Loading Discogs details…");
    setError("");
    try {
      const { vinyl, images } = await discogs<Edition>({ action: "release", id: v.id });
      setGallery(images);
      set((old) => merge(old, vinyl));
      if (!vinyl.tracks.length) setError("This pressing has no listed tracks. You can add them below.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    if (previous && partial && item.id && username && !loaded.current) {
      loaded.current = true;
      void fetchTracks();
    }
  }, [username]);
  async function submit(next: boolean) {
    setError("");
    if (!v.artist.trim() || !v.title.trim()) {
      setEditing(true);
      setError("Enter both artist and title.");
      return;
    }
    if (v.tracks.some((t) => !bpm.safeParse(t.bpm).success)) {
      setError("Use a BPM above 0 and up to 400, with at most two decimal places.");
      return;
    }
    setBusy(push ? "Saving and checking Discogs…" : "Saving…");
    try {
      await save({ ...v, tracks: v.tracks.filter((t) => t.position || t.title || t.bpm) }, previous, push);
      if (next) scanNext();
    } catch (e) {
      setError(message(e));
      setBusy("");
    }
  }
  return (
    <Modal title={previous ? "Record details" : manual && editing ? "Manual entry" : "Review pressing"} close={close} busy={!!busy}>
      <div className="stack">
        {(!editing || v.cover) && (
          <div className="record-info">
            {v.cover ? (
              <button type="button" className="plain inspect-art" aria-label="View artwork" onClick={() => setInspecting(true)}>
                <Cover item={v} key={v.cover} />
              </button>
            ) : (
              <Cover item={v} />
            )}
            <Details item={v} />
            {!editing && (
              <button className="plain icon" aria-label="Edit details" onClick={() => setEditing(true)}>
                <Pencil />
              </button>
            )}
          </div>
        )}
        {inspecting && <Inspect initial={gallery[0] || v.cover} images={gallery} close={() => setInspecting(false)} />}
        {editing && (
          <div className="fields">
            {(Object.keys(metadata) as (keyof typeof metadata)[]).map((k) => (
              <Fragment key={k}>
                <label>
                  {metadata[k]}
                  {k === "artist" || k === "title" ? " *" : ""}
                  <input
                    {...(manual && !v.id && k !== "country" && k !== "format" && k !== "year" ? suggestions.input : {})}
                    maxLength={1200}
                    inputMode={["year", "barcode"].includes(k) ? "numeric" : "text"}
                    value={v[k]}
                    onChange={(e) => set({ ...v, [k]: e.target.value })}
                  />
                </label>
                {k === "catalog" && suggestions.list}
              </Fragment>
            ))}
            {!previous?.id && (
              <label>
                Discogs release ID
                <input
                  inputMode="numeric"
                  placeholder="Optional"
                  value={v.id || ""}
                  onChange={(e) => set({ ...v, id: Number(e.target.value.replace(/\D/g, "")) || null })}
                />
              </label>
            )}
          </div>
        )}
        {v.id && (
          <div className="heading">
            <a className="text-link" href={releaseUrl(v.id)} rel="noopener noreferrer" target="_blank">
              <Disc3 />
              Discogs #{v.id}
            </a>
            <button className="plain compact" disabled={!!busy} onClick={() => (username ? fetchTracks() : setAuth(!auth))}>
              {v.tracks.length ? "Refresh details" : "Load tracks"}
            </button>
          </div>
        )}
        {username && !!v.id && !editing && <CopySummary key={v.id} item={v} username={username} />}
        {auth && !username && (
          <Connect
            onConnect={() => {
              setAuth(false);
              if (!previous || !partial) void fetchTracks();
            }}
          />
        )}
        {join(v.genre, v.style) && <small>{join(v.genre, v.style)}</small>}
        {(v.matrix || v.barcode) && (
          <details>
            <summary>Pressing identifiers</summary>
            {v.matrix && <p>Matrix / Runout · {v.matrix}</p>}
            {v.barcode && <p>Barcode · {v.barcode}</p>}
          </details>
        )}
        <div className="heading">
          <h3>
            Tracklist <small>{v.tracks.length ? completed(v) + " / " + v.tracks.length + " BPMs" : "Optional"}</small>
          </h3>
          {v.tracks.length > 0 && (
            <button className="plain compact" onClick={() => setEditingTracks(!editingTracks)}>
              {editingTracks ? "Done" : "Edit tracks"}
            </button>
          )}
        </div>
        <small>Enter BPM now or come back in the BPM queue. Tap the waveform to measure a track.</small>
        <div className="tracks">
          {v.tracks.map((t, i) => (
            <div className="track" key={i}>
              {editingTracks ? (
                <>
                  <input
                    placeholder="A1"
                    aria-label={"Position " + (i + 1)}
                    value={t.position}
                    onChange={(e) => updateTrack(i, { position: e.target.value })}
                  />
                  <input
                    placeholder="Track title"
                    aria-label={"Track title " + (i + 1)}
                    value={t.title}
                    onChange={(e) => updateTrack(i, { title: e.target.value })}
                  />
                  <button
                    className="plain icon"
                    aria-label={"Remove track " + (i + 1)}
                    onClick={() => set({ ...v, tracks: v.tracks.filter((_, idx) => idx !== i) })}
                  >
                    <X />
                  </button>
                </>
              ) : (
                <>
                  <span className="pos">{t.position || i + 1}</span>
                  <div className="details">
                    <strong>{t.title || "Untitled track"}</strong>
                    {join(t.artist, t.duration) && <small>{join(t.artist, t.duration)}</small>}
                  </div>
                </>
              )}
              <div className="tempo">
                <input
                  aria-label={"BPM " + (t.position || i + 1)}
                  placeholder="BPM"
                  inputMode="decimal"
                  maxLength={6}
                  value={t.bpm}
                  onChange={(e) => updateTrack(i, { bpm: e.target.value.replace(",", ".") })}
                />
                <button className="icon outline" aria-label={"Tap tempo " + (t.position || i + 1)} onClick={() => setTap(i)}>
                  <AudioLines />
                </button>
              </div>
            </div>
          ))}
          <button
            className="plain compact"
            onClick={() => {
              setEditingTracks(true);
              set({ ...v, tracks: [...v.tracks, blankTrack()] });
            }}
          >
            <Plus />
            Add track
          </button>
        </div>
        <label>
          Notes
          <textarea
            rows={2}
            placeholder="Location, condition or listening notes"
            value={v.notes}
            maxLength={15000}
            onChange={(e) => set({ ...v, notes: e.target.value })}
          />
        </label>
        {username && v.id && (
          <label className="check">
            <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
            Also add to Discogs if missing
          </label>
        )}
        {previous && (
          <button className="plain danger compact" onClick={() => setConfirm(true)}>
            <Trash2 />
            Remove from Groovebin
          </button>
        )}
        <div className="dialog-foot stack">
          {busy && <Busy>{busy}</Busy>}
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            {back && (
              <button className="plain compact back" disabled={!!busy} onClick={close}>
                Matches
              </button>
            )}
            <button className={previous ? "primary" : "outline"} disabled={!!busy} onClick={() => submit(false)}>
              <Check />
              {previous ? "Save changes" : "Save"}
            </button>
            {!previous && (
              <button className="primary" disabled={!!busy} onClick={() => submit(true)}>
                <Camera />
                Save &amp; scan next
              </button>
            )}
          </div>
        </div>
      </div>
      {tap !== null && (
        <Tap
          close={() => setTap(null)}
          title={join(v.tracks[tap].position, v.tracks[tap].title) || "Track " + (tap + 1)}
          apply={(value) => {
            updateTrack(tap, { bpm: value });
            setTap(null);
          }}
        />
      )}
      {confirm && previous && (
        <Modal title="Remove record?" close={() => setConfirm(false)}>
          <div className="stack">
            <p>This removes {previous.title} and its BPMs from Groovebin. Your Discogs collection stays unchanged.</p>
            <div className="actions">
              <button className="outline" onClick={() => setConfirm(false)}>
                Cancel
              </button>
              <button
                className="outline danger"
                onClick={async () => {
                  setConfirm(false);
                  setBusy("Removing…");
                  try {
                    await remove(previous);
                  } catch (e) {
                    setBusy("");
                    setError(message(e));
                  }
                }}
              >
                Remove record
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
