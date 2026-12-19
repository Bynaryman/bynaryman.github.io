"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Camera, Check, Disc3, ImagePlus, LibraryBig, Plus, ScanLine, Search, SlidersHorizontal, X } from "lucide-react";
import { discogs, message, type Import, type Save } from "../lib/client";
import { emptyRecord, type Entry, type Vinyl } from "../lib/records";
import { Busy, Empty, ErrorNote, Modal, RecordList } from "./ui";
import { Library, Transfer } from "./library";
import { Lookup, LiveCamera } from "./lookup";
import { Editor } from "./editor";
import { listRecords, saveRecords, removeRecord } from "../lib/storage";
import { Preferences, Install } from "./phone";

type Tab = "Scan" | "Collection" | "BPM queue";
const tabs = [
  ["Scan", ScanLine],
  ["Collection", LibraryBig],
  ["BPM queue", AudioLines],
] as const;
type Panel = "profile" | "csv" | "camera" | null;
type Start = { file?: File; query?: string; advanced?: boolean };

function NewBatch({ count }: { count: number }) {
  return (
    <div className="batch" title="New records added to Groovebin, excluding imports">
      <span>
        <b>{count}</b> / 110 <span>records</span>
      </span>
      <progress max={110} value={count} aria-label="Records added out of 110" />
    </div>
  );
}
function Scanner({ lookup, manual, takePhoto }: { lookup: (start: Start) => void; manual: () => void; takePhoto: () => void }) {
  const upload = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [short, setShort] = useState(false);
  useEffect(() => {
    const small = window.matchMedia("(max-width: 880px)");
    const update = () => setShort(small.matches);
    update();
    small.addEventListener("change", update);
    return () => small.removeEventListener("change", update);
  }, []);
  return (
    <>
      <section className="hero">
        <div className="deck" aria-hidden="true">
          <div className="vinyl">
            <div className="grooves" />
            <div className="runout" />
            <img src="./label.svg" alt="" />
          </div>
          <div className="target">
            <i />
            <i />
            <i />
            <i />
            <div className="beam" />
          </div>
        </div>
        <div className="hero-content">
          <h1>Scan a record</h1>
          <p>Photograph the label, sleeve or barcode to find the exact pressing on Discogs.</p>
          <div className="actions">
            <button className="primary" onClick={takePhoto}>
              <Camera />
              Take photo
            </button>
            <button className="outline" onClick={() => upload.current?.click()}>
              <ImagePlus />
              Upload image
            </button>
          </div>
          <input
            ref={upload}
            hidden
            type="file"
            accept="image/*"
            aria-label="Upload record image"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) lookup({ file });
              e.target.value = "";
            }}
          />
        </div>
      </section>
      <div className="search-row">
        <form
          className="search-box"
          onSubmit={(e) => {
            e.preventDefault();
            lookup({ query });
          }}
        >
          <button className="icon plain" aria-label="Search Discogs">
            <Search />
          </button>
          <input
            type="search"
            aria-label="Search Discogs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={short ? "Search Discogs" : "Search Discogs by artist, title, catalog number or barcode"}
          />
          <button type="button" className="plain filters" aria-label="Advanced search" onClick={() => lookup({ advanced: true, query })}>
            <SlidersHorizontal />
            <span>Advanced</span>
          </button>
        </form>
        <button className="outline manual" title="Manual entry" onClick={manual}>
          <Plus />
          Manual entry
        </button>
      </div>
    </>
  );
}

export default function Groovebin() {
  const [tab, setTab] = useState<Tab>("Scan"),
    [panel, setPanel] = useState<Panel>(null);
  const [lookup, setLookup] = useState<Start | null>(null);
  const [editor, setEditor] = useState<{ item: Vinyl; previous?: Entry; manual?: boolean } | null>(null);
  const [records, setRecords] = useState<Entry[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [notice, setNotice] = useState(""),
    [username, setUsername] = useState("");
  const capture = useRef<HTMLInputElement>(null);
  const count = records.filter((r) => r.source === "new").length;
  useEffect(() => {
    let active = true;
    async function init() {
      const collection = await listRecords();
      if (active) setRecords(collection.sort((a, b) => b.created - a.created));
    }
    init()
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  function navigate(t: Tab) {
    setTab(t);
    window.scrollTo(0, 0);
  }
  function open(r: Entry) {
    setEditor({ item: r, previous: r });
  }
  function manual(v: Vinyl = emptyRecord()) {
    setEditor({ item: v, manual: true });
  }
  function takePhoto() {
    if (window.matchMedia("(pointer:coarse)").matches || !navigator.mediaDevices?.getUserMedia) capture.current?.click();
    else setPanel("camera");
  }
  function update(entries: Entry[], previous?: Entry) {
    const keys = new Set(entries.map((r) => r.key));
    setRecords((old) => [...entries, ...old.filter((r) => !keys.has(r.key) && r.key !== previous?.key)].sort((a, b) => b.created - a.created));
  }
  const transfer: Import = async (items) => {
    let added = 0;
    for (let i = 0; i < items.length; i += 30) {
      const result = await saveRecords(items.slice(i, i + 30), true);
      update(result.entries);
      added += result.added;
    }
    return added;
  };
  const save: Save = async (vinyl, previous, push) => {
    const { entries } = await saveRecords([vinyl], false, previous);
    update(entries, previous);
    let status = previous ? "Changes saved" : "Added to your collection";
    if (push && vinyl.id) {
      try {
        const { already } = await discogs<{ already: boolean }>({ action: "push", id: vinyl.id });
        status = already ? "Saved here · Already in Discogs" : "Saved to Groovebin and Discogs";
      } catch (e) {
        status = "Saved in Groovebin only. " + message(e);
      }
    }
    setLookup(null);
    setEditor(null);
    setNotice(status);
    if (!previous) navigate("Scan");
  };
  async function remove(previous: Entry) {
    await removeRecord(previous);
    update([], previous);
    setEditor(null);
    setLookup(null);
    setNotice("Removed from Groovebin");
  }
  return (
    <>
      <header className="site-header">
        <div className="wrap header-inner">
          <button className="brand plain" aria-label="Groovebin home" onClick={() => navigate("Scan")}>
            <img alt="" src="./favicon.svg" />
            Groovebin
          </button>
          <nav aria-label="Main">
            {tabs.map(([name, Icon]) => (
              <button className="plain" key={name} aria-current={tab === name ? "page" : undefined} onClick={() => navigate(name)}>
                <Icon />
                {name}
              </button>
            ))}
          </nav>
          <div className="tools">
            <Preferences />
            <button className="outline account" onClick={() => setPanel("profile")}>
              <Disc3 className={username ? "accent" : ""} />
              <span>{username || "Connect Discogs"}</span>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {error && (
          <ErrorNote>
            {error}{" "}
            <button className="plain" onClick={() => location.reload()}>
              Reload
            </button>
          </ErrorNote>
        )}
        {tab === "Scan" ? (
          <>
            <Scanner lookup={setLookup} takePhoto={takePhoto} manual={() => manual()} />
            <div className="heading recent">
              <h2>Recently added</h2>
              <NewBatch count={count} />
            </div>
            {loading ? (
              <Busy>Loading collection…</Busy>
            ) : records.length ? (
              <>
                <RecordList records={records.slice(0, 5)} open={open} />
                <button className="plain more" onClick={() => navigate("Collection")}>
                  View collection
                </button>
              </>
            ) : (
              !error && <Empty onImport={() => setPanel("csv")} />
            )}
          </>
        ) : (
          <Library
            key={tab}
            records={records}
            loading={loading}
            open={open}
            queue={tab === "BPM queue"}
            add={() => navigate("Scan")}
            onImport={() => setPanel("csv")}
          />
        )}
        <footer className="device">
          <a href="/apps/">Binaryman / Apps</a>
          <span>Saved on this device · Export CSV for backups</span>
          <Install />
        </footer>
      </main>
      <input
        ref={capture}
        hidden
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Photograph record"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) setLookup({ file });
          e.target.value = "";
        }}
      />
      {panel === "camera" && (
        <Modal title="Take photo" close={() => setPanel(null)}>
          <LiveCamera
            fallback={() => {
              setPanel(null);
              capture.current?.click();
            }}
            done={(file) => {
              setPanel(null);
              setLookup({ file });
            }}
          />
        </Modal>
      )}
      {(panel === "profile" || panel === "csv") && (
        <Transfer
          csv={panel === "csv"}
          close={() => setPanel(null)}
          transfer={transfer}
          username={username}
          connected={setUsername}
          done={() => {
            setPanel(null);
            navigate("Collection");
          }}
        />
      )}
      {lookup && (
        <Lookup
          start={lookup}
          close={() => setLookup(null)}
          username={username}
          connected={setUsername}
          records={records}
          open={open}
          manual={manual}
          select={(item) => setEditor({ item })}
        />
      )}
      {editor && (
        <Editor
          {...editor}
          username={username}
          connected={setUsername}
          save={save}
          remove={remove}
          close={() => setEditor(null)}
          scanNext={takePhoto}
          back={!!lookup}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          <Check />
          <span>{notice}</span>
          <button aria-label="Dismiss" className="icon plain" onClick={() => setNotice("")}>
            <X />
          </button>
        </div>
      )}
    </>
  );
}
