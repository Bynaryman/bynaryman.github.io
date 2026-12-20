import { useEffect, useState } from "react";
import { ChevronRight, Plus, Check, RefreshCw } from "lucide-react";
import { discogs, message } from "../lib/client";
import { quantity, shortGrade, type GradeField, type Inventory, type Grades } from "../lib/copies";
import { join, type Vinyl } from "../lib/records";
import { releaseUrl } from "../lib/discogs";
import { Busy, Cover, Details, ErrorNote, Modal } from "./ui";

function useCopies(id: number, username: string) {
  const [inventory, set] = useState<Inventory>();
  const [error, setError] = useState("");
  const [tick, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    set(undefined);
    setError("");
    discogs<Inventory>({ action: "copies", id, signal })
      .then((data) => {
        if (!signal.aborted) set(data);
      })
      .catch((e) => {
        if (!signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, [id, username, tick]);
  return { inventory, set, error, refresh: () => retry((t) => t + 1) };
}

export function CopySummary({ item, username }: { item: Vinyl; username: string }) {
  const [open, toggle] = useState(false);
  const { inventory, set, error, refresh } = useCopies(item.id!, username);
  return (
    <>
      <button className="copy-summary" type="button" onClick={() => (error ? refresh() : toggle(true))} disabled={!inventory && !error}>
        <span>{error ? "Retry Discogs check" : inventory ? "Discogs · " + quantity(inventory.copies.length) : "Checking Discogs…"}</span>
        {inventory && (
          <span>
            Grade / add <ChevronRight />
          </span>
        )}
        {error && <RefreshCw />}
      </button>
      {open && <CopyDialog item={item} username={username} close={() => toggle(false)} update={set} />}
    </>
  );
}

function GradeRow({ kind, field, grade, choose }: { kind: string; field?: GradeField; grade: string; choose: (grade: string) => void }) {
  if (!field) return <small>{kind} grading is unavailable in your Discogs settings.</small>;
  const quick = ["M", "NM", "VG+", "VG"];
  const extra = field.options.filter((o) => !quick.includes(shortGrade(o)));
  return (
    <div role="group" aria-label={kind + " condition"} className="grade">
      <div>
        <strong>{kind}</strong>
        <small>{grade || "Ungraded"}</small>
      </div>
      <div className="grade-options">
        {quick.map((code) => {
          const option = field.options.find((o) => shortGrade(o) === code);
          return (
            option && (
              <button
                key={code}
                type="button"
                className={grade === option ? "primary" : "outline"}
                title={option}
                aria-pressed={grade === option}
                onClick={() => choose(option)}
              >
                {code}
              </button>
            )
          );
        })}
        {!!extra.length && (
          <select
            aria-label={"More " + kind.toLowerCase() + " grades"}
            value={extra.includes(grade) ? grade : ""}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="" disabled>
              More
            </option>
            {extra.map((option) => (
              <option key={option} value={option}>
                {shortGrade(option)}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

type Props = { item: Vinyl; username: string; close: () => void; update: (after: Inventory) => void; saved?: () => void };
export function CopyDialog({ item, username, close, update, saved }: Props) {
  const { inventory, refresh, error } = useCopies(item.id!, username);
  const [selected, select] = useState<number | null>();
  const [grades, grade] = useState<Partial<Grades>>({});
  const [busy, working] = useState(false);
  const [failure, failed] = useState("");
  const [done, finish] = useState("");
  const copies = inventory?.copies ?? [];
  const instance = selected === undefined ? (copies.length === 1 ? copies[0].instance : copies.length === 0 ? null : undefined) : selected;
  const previous = copies.find((c) => c.instance === instance);
  const next = { media: grades.media ?? previous?.media ?? "", sleeve: grades.sleeve ?? previous?.sleeve ?? "" };
  const changed = !previous || next.media !== previous.media || next.sleeve !== previous.sleeve;
  function pick(id?: number | null) {
    select(id);
    grade({});
    failed("");
    finish("");
  }
  useEffect(() => {
    if (inventory) update(inventory);
  }, [inventory]);
  async function submit() {
    if (!inventory || instance === undefined || busy || !changed) return;
    working(true);
    failed("");
    try {
      const data = await discogs<Inventory>({ action: "changeCopy", username, id: item.id!, change: { before: inventory, instance, grades: next } });
      update(data);
      saved?.();
      finish((previous ? "Grades saved" : "Copy added") + " · " + quantity(data.copies.length) + " on Discogs");
    } catch (e) {
      failed(message(e) + " Check the current copies before retrying.");
    } finally {
      working(false);
    }
  }
  return (
    <Modal title="Discogs copies" busy={busy} close={close}>
      <div className="stack copy-dialog">
        <div className="record-info">
          <Cover item={item} />
          <Details item={item} />
        </div>
        <a className="text-link" href={releaseUrl(item.id!)} target="_blank" rel="noopener noreferrer">
          Discogs #{item.id}
        </a>
        {done ? (
          <>
            <strong role="status" className="accent">
              {done}
            </strong>
            <button className="primary" onClick={close}>
              <Check />
              Done
            </button>
          </>
        ) : error || failure ? (
          <>
            <ErrorNote>{error || failure}</ErrorNote>
            <button
              className="outline"
              onClick={() => {
                pick();
                refresh();
              }}
            >
              <RefreshCw />
              Reload copies
            </button>
          </>
        ) : !inventory ? (
          <Busy>Checking Discogs…</Busy>
        ) : (
          <>
            <div className="heading">
              <strong>{quantity(copies.length)} on Discogs</strong>
              {!!copies.length && (
                <button disabled={busy} className="plain compact accent" aria-pressed={instance === null} onClick={() => pick(null)}>
                  <Plus />
                  New copy
                </button>
              )}
            </div>
            {!!copies.length && (
              <div className="copy-list">
                {copies.map((c, i) => (
                  <button
                    type="button"
                    key={c.instance}
                    className="plain"
                    aria-pressed={c.instance === instance}
                    onClick={() => pick(c.instance)}
                    disabled={busy}
                  >
                    <span>
                      #{i + 1} · {c.date}
                    </span>
                    <span>{join(shortGrade(c.media) || "—", shortGrade(c.sleeve) || "—")}</span>
                  </button>
                ))}
              </div>
            )}
            {instance === undefined ? (
              <small>Choose the copy to grade, or add another one.</small>
            ) : (
              <>
                <strong>{previous ? "Grade copy #" + (copies.indexOf(previous) + 1) : "New copy #" + (copies.length + 1)}</strong>
                <fieldset className="stack grade-form" disabled={busy}>
                  <GradeRow
                    kind="Vinyl"
                    field={inventory.media}
                    grade={next.media}
                    choose={(media) => grade({ ...grades, media: grades.media === media ? undefined : media })}
                  />
                  <GradeRow
                    kind="Sleeve"
                    field={inventory.sleeve}
                    grade={next.sleeve}
                    choose={(sleeve) => grade({ ...grades, sleeve: grades.sleeve === sleeve ? undefined : sleeve })}
                  />
                </fieldset>
                <button type="button" className="primary" disabled={!changed || busy} onClick={submit}>
                  {busy ? "Saving to Discogs…" : previous ? "Save grades to Discogs" : "Add copy #" + (copies.length + 1) + " to Discogs"}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
