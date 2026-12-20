import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Disc3, Plus, Search, ZoomIn, ZoomOut } from "lucide-react";
import { discogs, message } from "../lib/client";
import { join, type Vinyl, type Entry } from "../lib/records";
import { releaseUrl, type Edition, type SearchPage } from "../lib/discogs";
import { Busy, Cover, ErrorNote, Modal } from "./ui";

function Photo({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img alt={alt} src={src} onError={() => setFailed(true)} referrerPolicy="no-referrer" />
  ) : (
    <span className="missing-photo">
      <Disc3 />
      No image
    </span>
  );
}

export function Inspect({
  photo,
  reference,
  initial,
  close,
  images = [],
}: {
  photo?: string;
  reference?: string;
  initial: string;
  close: () => void;
  images?: string[];
}) {
  const [src, set] = useState(initial);
  const [zoom, setZoom] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = frame.current!;
    box.closest("dialog")?.scrollTo(0, 0);
    box.scrollTo((box.scrollWidth - box.clientWidth) / 2, (box.scrollHeight - box.clientHeight) / 2);
  }, [zoom]);
  return (
    <Modal title="Inspect photo" close={close}>
      <div className="stack">
        <div className="heading inspect-controls">
          <div className="actions">
            {!photo && <span>Discogs artwork{images.length > 1 ? " · " + (images.indexOf(src) + 1) + " / " + images.length : ""}</span>}
            {photo && (
              <button className={src === photo ? "primary" : "outline"} onClick={() => set(photo)}>
                Yours
              </button>
            )}
            {photo && reference && (
              <button className={src === reference ? "primary" : "outline"} onClick={() => set(reference)}>
                Discogs
              </button>
            )}
          </div>
          <button className="plain icon" aria-label={zoom ? "Zoom out" : "Zoom in"} onClick={() => setZoom(!zoom)}>
            {zoom ? <ZoomOut /> : <ZoomIn />}
          </button>
        </div>
        <div className={"inspection" + (zoom ? " zoom" : "")} ref={frame}>
          <Photo key={src} src={src} alt={src === photo ? "Your photo" : "Discogs photo"} />
        </div>
        {images.length > 1 && (
          <div className="strip" aria-label="Artwork">
            {images.map((url, i) => (
              <button
                type="button"
                className="plain"
                key={url}
                aria-label={"Show artwork " + (i + 1)}
                aria-pressed={src === url}
                onClick={() => set(url)}
              >
                <Photo src={url} alt="" />
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

type Props = {
  data: SearchPage;
  photo: string;
  addPhoto: (file: File) => void;
  records: Entry[];
  choose: (v: Vinyl, images: string[]) => void;
  edit: () => void;
  more: () => void;
  busy: boolean;
};
export function Compare({ data, photo, addPhoto, records, choose, edit, more, busy }: Props) {
  const [position, setPosition] = useState(0);
  const [image, setImage] = useState(0);
  const [inspect, setInspect] = useState("");
  const [loaded, setLoaded] = useState<Edition | undefined>(data.edition);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const cache = useRef(new Map<number, Edition>());
  const attach = useRef<HTMLInputElement>(null);
  const thumbs = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const count = useRef(data.results.length);
  useEffect(() => {
    if (data.results.length > count.current) go(count.current);
    count.current = data.results.length;
  }, [data.results.length]);
  const hit = data.results[position];
  const id = hit.id!;
  const detail = loaded?.vinyl.id === id ? loaded : undefined;
  const item = detail?.vinyl ?? hit;
  const images = detail?.images.length ? detail.images : hit.cover ? [hit.cover] : [];
  const reference = images[image] || images[0] || "";
  const previous = records.some((r) => r.id === id);

  useEffect(() => {
    thumbs.current?.scrollTo(0, 0);
    const tile = active.current;
    if (tile && tile.parentElement) {
      const strip = tile.parentElement;
      strip.scrollLeft = tile.offsetLeft - (strip.clientWidth - tile.clientWidth) / 2;
    }
    const cached = data.edition?.vinyl.id === id ? data.edition : cache.current.get(id);
    if (cached) {
      setLoaded(cached);
      return;
    }
    let ignore = false;
    // Only fetch the chosen pressing, even when scrolling past many covers.
    const timer = setTimeout(() => {
      discogs<Edition>({ action: "release", id })
        .then((result) => {
          if (result.vinyl.id !== id) throw new Error("Unexpected Discogs release.");
          cache.current.set(id, result);
          if (!ignore) setLoaded(result);
        })
        .catch((e) => {
          if (!ignore) setError(message(e));
        });
    }, 140);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [id, retry, data.edition]);

  function go(index: number) {
    setImage(0);
    setError("");
    setPosition(index);
  }
  return (
    <section className="comparison">
      <div className="heading">
        <button className="plain compact accent" onClick={edit}>
          <Search />
          Change search
        </button>
        <div className="pager">
          <button className="plain icon" aria-label="Previous pressing" disabled={!position} onClick={() => go(position - 1)}>
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            {position + 1} / {data.total.toLocaleString()}
          </span>
          <button
            className="plain icon"
            aria-label="Next pressing"
            disabled={position + 1 === data.results.length && (busy || data.page === data.pages)}
            onClick={() => (position + 1 < data.results.length ? go(position + 1) : more())}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="pair">
        <div>
          <small>Your photo</small>
          <button
            className="plain square"
            aria-label={photo ? "Inspect your photo" : "Add your photo"}
            onClick={() => (photo ? setInspect(photo) : attach.current?.click())}
          >
            {photo ? (
              <Photo src={photo} alt="Your photo" />
            ) : (
              <>
                <Plus />
                Add photo
              </>
            )}
          </button>
          <input
            ref={attach}
            type="file"
            accept="image/*"
            hidden
            aria-label="Add comparison photo"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) addPhoto(file);
              e.target.value = "";
            }}
          />
        </div>
        <div>
          <small>Discogs {images.length > 1 && image + 1 + " / " + images.length}</small>
          <button className="plain square" disabled={!reference} aria-label="Inspect Discogs photo" onClick={() => setInspect(reference)}>
            <Photo key={reference} src={reference} alt={"Discogs photo " + (image + 1)} />
          </button>
        </div>
      </div>
      {images.length > 1 && (
        <div className="strip" aria-label="Discogs photos" ref={thumbs}>
          {images.map((src, i) => (
            <button key={src} className="plain" aria-label={"Show Discogs photo " + (i + 1)} aria-pressed={i === image} onClick={() => setImage(i)}>
              <Photo src={src} alt="" />
            </button>
          ))}
        </div>
      )}
      {!detail && !error && <Busy>Loading Discogs photos…</Busy>}
      {error && (
        <ErrorNote>
          {error}{" "}
          <button
            className="plain"
            onClick={() => {
              setError("");
              setRetry(retry + 1);
            }}
          >
            Retry
          </button>
        </ErrorNote>
      )}
      <div className="details">
        <strong>
          {item.artist} — {item.title}
        </strong>
        <small>{join(item.label, item.catalog, item.year, item.country)}</small>
        <small>{item.format}</small>
      </div>
      <button className="primary" disabled={!detail && !previous} onClick={() => choose(item, images)}>
        {previous ? "Open in collection" : "Use this pressing"}
      </button>
      {data.results.length > 1 && (
        <div className="strip editions" aria-label="Pressings">
          {data.results.map((r, i) => (
            <button
              className="plain"
              ref={position === i ? active : null}
              key={r.id + "-" + i}
              aria-label={"Pressing " + (i + 1) + " " + join(r.artist, r.title, r.country, r.year, r.catalog)}
              aria-pressed={position === i}
              onClick={() => go(i)}
            >
              <Cover item={r} />
              <small>{[r.country, r.year].filter(Boolean).join(" ") || r.catalog || "r" + r.id}</small>
            </button>
          ))}
        </div>
      )}
      {data.page < data.pages && (
        <button className="plain compact accent" disabled={busy} onClick={more}>
          More pressings
        </button>
      )}
      <small>
        <a target="_blank" rel="noopener noreferrer" href={releaseUrl(id)}>
          Data provided by Discogs
        </a>{" "}
        · r{id}
      </small>
      {inspect && <Inspect initial={inspect} photo={photo} reference={reference} close={() => setInspect("")} />}
    </section>
  );
}
