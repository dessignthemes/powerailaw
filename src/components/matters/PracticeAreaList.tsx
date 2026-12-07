"use client";

import { useEffect, useState } from "react";
import { Check, Search, Star } from "lucide-react";

// A searchable list of practice areas for a dropdown. `first` are shown at the top (e.g. the firm's main types).
// The star on each row pins it: pinned types come first, under "Pinned". Pins are
// each person's own (saved to their profile, migration 0089; until then, on this computer).

const KEY = "lp.pinnedMatterTypes";
let cache: string[] | null = null;
let loading: Promise<string[]> | null = null;

function local(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function loadPins(): Promise<string[]> {
  if (cache) return Promise.resolve(cache);
  loading ??= fetch("/api/me/pinned-types")
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { pinned?: string[]; ready?: boolean } | null) => (cache = d?.ready ? d.pinned ?? [] : local()))
    .catch(() => (cache = local()));
  return loading;
}
function savePins(list: string[]) {
  cache = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* private window */
  }
  fetch("/api/me/pinned-types", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned: list }) }).catch(() => {});
}

export default function PracticeAreaList({
  options,
  value,
  onPick,
  first = [],
  noneLabel,
}: {
  options: string[];
  value: string | null;
  onPick: (v: string | null) => void;
  first?: string[];
  noneLabel?: string; // shows a "None" row when set
}) {
  const [q, setQ] = useState("");
  const [pins, setPins] = useState<string[]>(cache ?? []);
  useEffect(() => {
    let live = true;
    loadPins().then((p) => live && setPins(p));
    return () => {
      live = false;
    };
  }, []);
  const togglePin = (o: string) => {
    const next = pins.includes(o) ? pins.filter((x) => x !== o) : [...pins, o];
    setPins(next);
    savePins(next);
  };

  const term = q.trim().toLowerCase();
  const match = (o: string) => !term || o.toLowerCase().includes(term);
  const pinned = pins.filter((o) => options.includes(o) && match(o));
  const top = first.filter((o) => !pins.includes(o) && match(o));
  const others = options.filter((o) => !first.includes(o) && !pins.includes(o) && match(o));
  const row = (o: string) => {
    const on = pins.includes(o);
    return (
      <div key={o} className={`group flex items-center rounded-xl transition-colors ${value === o ? "bg-[#F1F0EE]" : "hover:bg-[#F3F2F0]"}`}>
        <button type="button" onClick={() => onPick(o)} className="flex-1 min-w-0 flex items-center justify-between gap-3 pl-3 pr-1 py-2 text-[13.5px] font-medium text-left whitespace-nowrap">
          <span className="truncate">{o}</span>
          {value === o && <Check size={14} strokeWidth={2} className="flex-shrink-0" />}
        </button>
        <button
          type="button"
          onClick={() => togglePin(o)}
          title={on ? "Unpin" : "Pin to the top"}
          aria-label={on ? `Unpin ${o}` : `Pin ${o} to the top`}
          aria-pressed={on}
          className={`w-8 h-8 mr-0.5 flex-shrink-0 rounded-full flex items-center justify-center transition-opacity hover:bg-white ${on ? "text-[#D97706]" : "text-muted opacity-0 group-hover:opacity-100 focus:opacity-100"}`}
        >
          <Star size={14} strokeWidth={1.75} fill={on ? "currentColor" : "none"} />
        </button>
      </div>
    );
  };
  const heading = (t: string) => <div className="px-3 pt-1.5 pb-1 text-[11px] font-mono uppercase tracking-[0.1em] text-muted">{t}</div>;
  return (
    <div className="min-w-[260px]">
      <div className="flex items-center gap-2 bg-[#F3F2F0] border border-[#E9E7E4] rounded-full px-3 py-1.5 mb-1.5 focus-within:bg-white focus-within:border-[#D1CDC6]">
        <Search size={14} className="text-muted flex-shrink-0" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search practice areas"
          aria-label="Search practice areas"
          className="flex-1 min-w-0 bg-transparent outline-none text-[13px] placeholder:text-muted"
        />
      </div>
      {!pins.length && !term && <div className="px-3 pb-1.5 text-[11.5px] text-muted">Tip: hover a type and click the ☆ to pin it to the top.</div>}
      <div className="max-h-[min(340px,50vh)] overflow-y-auto">
        {noneLabel && !term && (
          <button type="button" onClick={() => onPick(null)} className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-[13.5px] text-muted text-left transition-colors ${!value ? "bg-[#F1F0EE]" : "hover:bg-[#F3F2F0]"}`}>
            {noneLabel}
            {!value && <Check size={14} strokeWidth={2} />}
          </button>
        )}
        {pinned.length > 0 && (
          <>
            {heading("Pinned")}
            {pinned.map(row)}
            {(top.length > 0 || others.length > 0) && <div className="border-t border-[#EBEAE7] my-1" />}
          </>
        )}
        {top.map(row)}
        {top.length > 0 && others.length > 0 && <div className="border-t border-[#EBEAE7] my-1" />}
        {others.map(row)}
        {!pinned.length && !top.length && !others.length && <div className="px-3 py-3 text-[13px] text-muted">No practice area matches “{q}”.</div>}
      </div>
    </div>
  );
}
