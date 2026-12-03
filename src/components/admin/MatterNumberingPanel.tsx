"use client";

import { useEffect, useState } from "react";
import { Loader2, CheckCircle2 } from "lucide-react";
import { PART_OPTIONS, buildNumber, cleanDelim, cleanText, type MatterNumbering, type NumberFormat, type NumberPart } from "@/lib/matters/numbering";

// Administration → Matter numbering, laid out like LEAP's Numbering page:
// a Matter Number column and an Archive Number column, each with automatic
// numbering, the last number used, and up to 6 components with delimiters.

type Data = { numbering: MatterNumbering; highest: { matter: number; archive: number }; ready: boolean; canEdit: boolean };
type Kind = "matter" | "archive";

const input = "w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] outline-none focus:border-btn-ring disabled:bg-card-alt disabled:text-muted";

export default function MatterNumberingPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [n, setN] = useState<MatterNumbering | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/numbering")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error ?? "Couldn't load matter numbering.");
        return d as Data;
      })
      .then((d) => {
        if (!live) return;
        setData(d);
        setN(d.numbering);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  const canEdit = !!data?.canEdit;
  const dirty = !!data && !!n && JSON.stringify(data.numbering) !== JSON.stringify(n);
  const setF = (k: Kind, patch: Partial<NumberFormat>) => {
    setSaved(false);
    setN((x) => (x ? { ...x, [k]: { ...x[k], ...patch } } : x));
  };
  const setPart = (k: Kind, i: number, patch: Partial<NumberFormat["parts"][number]>) => n && setF(k, { parts: n[k].parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  async function save() {
    if (!n) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const r = await fetch("/api/admin/numbering", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ numbering: n }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? "Couldn't save.");
      setN(d.numbering);
      setData((x) => (x ? { ...x, numbering: d.numbering, ready: true } : x));
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const year = new Date().getFullYear();
  const example = (k: Kind) => {
    if (!n || !data) return "";
    const f = n[k];
    const next = Math.max(f.last, data.highest[k]) + 1;
    return buildNumber(f, { code: "REP", year, month: new Date().getMonth() + 1, seq: next });
  };
  const hasSeq = (k: Kind) => !!n?.[k].parts.some((p) => p.part.startsWith("seq"));

  const column = (k: Kind) => {
    if (!n || !data) return null;
    const f = n[k];
    return (
      <div className="flex-1 min-w-[300px] border border-line rounded-2xl p-5 bg-white">
        <div className="text-[17px] font-semibold">{k === "matter" ? "Matter number" : "Archive number"}</div>
        <div className="text-[13px] mb-1">
          Next: <b className="tracking-wide">{example(k)}</b>
        </div>
        <div className="text-[12.5px] text-muted mb-4">
          {k === "matter" ? "Given when a new matter is created." : "Given when a matter is closed (status Closed, or File Completed ticked)."}
        </div>
        <label className="flex items-center gap-2 text-[13.5px] mb-4">
          <input type="checkbox" disabled={!canEdit} checked={f.auto} onChange={(e) => setF(k, { auto: e.target.checked })} className="w-4 h-4" />
          Auto numbering
          {!f.auto && <span className="text-[12px] text-muted">({k === "matter" ? "type each matter's number yourself" : "no archive numbers are given"})</span>}
        </label>
        <label className="block text-[12.5px] text-muted mb-1">Last number used</label>
        <input
          type="number"
          min={0}
          disabled={!canEdit}
          value={f.last}
          onChange={(e) => setF(k, { last: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
          className={`${input} max-w-[180px]`}
        />
        <div className="text-[12px] text-muted mt-1 mb-4">
          The next one is {Math.max(f.last, data.highest[k]) + 1}.{data.highest[k] > f.last ? ` (${data.highest[k]} is already used in LawPower, so it never goes lower.)` : ""}
        </div>
        {f.parts.map((p, i) => (
          <div key={i} className="grid grid-cols-[1fr_96px] gap-2 mb-2 items-end">
            <div>
              <label className="block text-[12px] text-muted mb-1">Component {i + 1}</label>
              <div className="flex gap-2">
                <select disabled={!canEdit} value={p.part} onChange={(e) => setPart(k, i, { part: e.target.value as NumberPart })} className={input}>
                  {PART_OPTIONS(k).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
                {p.part === "text" && (
                  <input disabled={!canEdit} value={p.text} onChange={(e) => setPart(k, i, { text: cleanText(e.target.value) })} placeholder="e.g. VD" className={`${input} max-w-[90px]`} aria-label="Fixed text" />
                )}
              </div>
            </div>
            <div>
              <label className="block text-[12px] text-muted mb-1">Delimiter</label>
              <input disabled={!canEdit} value={p.delim} onChange={(e) => setPart(k, i, { delim: cleanDelim(e.target.value) })} placeholder="none" className={input} aria-label={`Delimiter after component ${i + 1}`} />
            </div>
          </div>
        ))}
        {!hasSeq(k) && <div className="text-[12.5px] text-[#9F1D1D] mt-2">Add the running number as one of the components.</div>}
      </div>
    );
  };

  return (
    <>
      <h2 className="text-[26px] font-semibold mt-1 mb-1.5">Matter numbering</h2>
      <p className="text-[14px] text-muted mb-6 max-w-[720px]">
        How matter numbers and archive numbers are built, like LEAP&apos;s Numbering page. Each component is followed by its delimiter (for example <b>-</b> or <b>-A-</b>). Changes apply to new
        numbers only; existing matters keep theirs.
      </p>
      {!n || !data ? (
        error ? (
          <div className="rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-2.5 text-[13px] max-w-[720px]">{error}</div>
        ) : (
          <div className="text-[14px] text-muted flex items-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        )
      ) : (
        <div className="flex flex-col gap-4">
          {!data.ready && <div className="rounded-xl bg-card-alt px-4 py-2.5 text-[13px] max-w-[720px]">Run supabase/migrations/0087_matter_numbering.sql in Supabase first, then come back to save.</div>}
          {!canEdit && <div className="text-[13px] text-muted">Only the workspace owner or an admin can change these.</div>}
          <div className="flex gap-4 flex-wrap">
            {column("matter")}
            {column("archive")}
          </div>
          {error && <div className="rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-2.5 text-[13px] max-w-[720px]">{error}</div>}
          {canEdit && (
            <div className="flex items-center gap-3">
              <button
                onClick={() => void save()}
                disabled={busy || !dirty || !hasSeq("matter") || !hasSeq("archive")}
                className="bg-btn hover:bg-btn-hover disabled:opacity-50 px-5 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2"
              >
                {busy && <Loader2 size={14} className="animate-spin" />} Save
              </button>
              {dirty && (
                <button onClick={() => setN(data.numbering)} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
                  Undo changes
                </button>
              )}
              {saved && (
                <span className="text-[13px] text-[#14532D] flex items-center gap-1.5">
                  <CheckCircle2 size={14} /> Saved
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
