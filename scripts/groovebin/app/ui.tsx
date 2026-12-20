import { useEffect, useRef, useState, type ReactNode } from "react";
import { Disc3, LoaderCircle, X, FileSpreadsheet, Check, AudioLines, Link2 } from "lucide-react";
import { completed, join, pending, tempos, type Vinyl, type Entry } from "../lib/records";
import { discogs, message } from "../lib/client";

export function Modal({ title, children, close, busy = false }: { title: string; children: ReactNode; close: () => void; busy?: boolean }) {
  const node = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = node.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    node.current!.scrollTop = 0;
  }, [title]);
  return (
    <dialog
      ref={node}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === node.current && !busy) close();
      }}
    >
      <div className="dialog-body">
        <div className="heading dialog-head">
          <h2>{title}</h2>
          <button className="icon plain" aria-label="Close" disabled={busy} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Busy({ children }: { children: ReactNode }) {
  return (
    <div className="busy" role="status">
      <LoaderCircle className="spin" />
      {children}
    </div>
  );
}
export function ErrorNote({ children }: { children: ReactNode }) {
  return children ? (
    <div role="alert" className="error">
      {children}
    </div>
  ) : null;
}
export function Cover({ item }: { item: Vinyl }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="cover">
      {item.cover && !failed ? (
        <img alt="" src={item.cover} referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <Disc3 />
      )}
    </span>
  );
}
export function Details({ item: v }: { item: Vinyl }) {
  return (
    <div className="details">
      <strong>{v.title}</strong>
      <span>{v.artist}</span>
      <small>{join(v.label, v.catalog, v.year, v.country)}</small>
      {v.format && <small>{v.format}</small>}
    </div>
  );
}
export function RecordList({ records, open }: { records: Entry[]; open: (r: Entry) => void }) {
  return (
    <div className="record-list">
      {records.map((r) => (
        <button className="row" key={r.key} onClick={() => open(r)}>
          <Cover item={r} />
          <Details item={r} />
          <div className="summary">
            <span className={pending(r) ? "" : "accent"}>
              {!pending(r) ? <Check /> : <AudioLines />}
              {tempos(r)}
            </span>
            <small>{r.tracks.length ? completed(r) + " / " + r.tracks.length + " tracks" : r.id ? "Load tracks" : "Add tracks"}</small>
          </div>
        </button>
      ))}
    </div>
  );
}
export function Empty({ onImport }: { onImport: () => void }) {
  return (
    <div className="empty">
      <div>
        <h3>No records yet</h3>
        <p>Import your Discogs collection or scan a record.</p>
      </div>
      <button className="outline" onClick={onImport}>
        <FileSpreadsheet />
        Import CSV
      </button>
    </div>
  );
}
export function Remember({ checked, disabled, change }: { checked: boolean; disabled: boolean; change: (value: boolean) => void }) {
  return (
    <div>
      <label className="check remember">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => change(e.target.checked)} />
        Remember on this device
      </label>
      <small>
        {checked
          ? "Anyone using this browser can use your Discogs connection. Disconnect to forget the token."
          : "Leave off on shared devices. Reloading or closing this tab signs you out."}
      </small>
    </div>
  );
}

export function Connect({ onConnect }: { onConnect?: () => void }) {
  const [remember, setRemember] = useState(false);
  const [token, setToken] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await discogs({
            action: "connect",
            token: token.trim(),
            remember,
          });
          setToken("");
          onConnect?.();
        } catch (e) {
          setError(message(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>Use your token to search pressings and sync your collection. Groovebin never sends photos to Discogs.</p>
      <a className="text-link" target="_blank" rel="noopener noreferrer" href="https://www.discogs.com/settings/developers">
        <Link2 />
        Get a token on Discogs
      </a>
      <label>
        Personal access token
        <input
          type="password"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={token}
          placeholder="Paste your token"
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      <Remember checked={remember} disabled={busy} change={setRemember} />
      <ErrorNote>{error}</ErrorNote>
      <button className="primary" disabled={busy || !token.trim()}>
        <Disc3 />
        {busy ? "Connecting…" : "Connect Discogs"}
      </button>
    </form>
  );
}
