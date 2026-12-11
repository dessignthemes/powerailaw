"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

type Party = { name: string; role: string };

// The payee / payer box: type any name, or pick one of the matter's people and
// companies (client, buyers, sellers, attorneys and their firms, realtors and
// brokerages, lender, title company…) from the list.
export default function PartyInput({
  matterId,
  value,
  onChange,
  placeholder,
  className,
}: {
  matterId: string | null | undefined;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className: string;
}) {
  const [loaded, setLoaded] = useState<{ matterId: string; parties: Party[] } | null>(null);
  const parties = matterId && loaded?.matterId === matterId ? loaded.parties : [];
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false); // filter only after typing
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!matterId) return;
    let live = true;
    fetch(`/api/matters/${matterId}/parties`)
      .then((r) => (r.ok ? r.json() : { parties: [] }))
      .then((d: { parties?: Party[] }) => live && setLoaded({ matterId, parties: d.parties ?? [] }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matterId]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const q = value.trim().toLowerCase();
  const shown = typed && q ? parties.filter((p) => p.name.toLowerCase().includes(q) || p.role.toLowerCase().includes(q)) : parties;
  const pick = (p: Party) => {
    onChange(p.name);
    setOpen(false);
    setTyped(false);
  };

  return (
    <div ref={box} className="relative">
      <input
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(true);
          if (parties.length) setOpen(true);
        }}
        onFocus={() => parties.length && setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter" && open && shown.length && typed) {
            e.preventDefault();
            pick(shown[0]);
          }
        }}
        placeholder={parties.length ? `${placeholder ?? "Name"} (or pick from the matter)` : placeholder}
        className={`${className} ${parties.length ? "pr-9" : ""}`}
      />
      {parties.length > 0 && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setTyped(false);
            setOpen((o) => !o);
          }}
          aria-label="Pick from the matter's parties"
          className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-chip"
        >
          <ChevronDown size={14} />
        </button>
      )}
      {open && shown.length > 0 && (
        <div className="absolute z-50 left-0 right-0 mt-1 max-h-[240px] overflow-y-auto bg-white border border-line rounded-xl shadow-lg py-1">
          <div className="px-3 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">On this matter</div>
          {shown.map((p) => (
            <button key={p.name} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)} className="w-full text-left px-3 py-1.5 hover:bg-card-alt flex items-baseline gap-2">
              <span className="text-[13.5px] truncate">{p.name}</span>
              <span className="text-[11.5px] text-muted flex-shrink-0 ml-auto">{p.role}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
