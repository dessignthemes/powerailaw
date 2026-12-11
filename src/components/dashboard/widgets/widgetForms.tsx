"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "lucide-react";
import { numberOf, type Matter } from "@/components/NewMatterModal";

// Pieces shared by the Return phone calls and Check requests widgets.

export const field = "w-full bg-white border border-line rounded-xl px-3 py-2 text-[14px] outline-none focus:border-ink";
export const label = "block text-[12.5px] font-medium text-muted mb-1";

// A window over the whole page (drawn on <body>, so a widget's box can't cut it off).
export function WidgetModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 py-6" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title} className="bg-cream rounded-3xl w-full max-w-[600px] max-h-[92vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[18px] font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

// Pick a matter by number or name (open matters, newest first).
export function MatterSelect({ matters, value, onChange }: { matters: Matter[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const picked = matters.find((m) => m.id === value) ?? null;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = matters
    .filter((m) => !["Closed", "Not proceeding"].includes(m.status) || m.id === value)
    .filter((m) => words.every((w) => `${numberOf(m) ?? ""} ${m.title}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.matterSeq ?? 0) - (a.matterSeq ?? 0) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 60);
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className={`${field} flex items-center gap-2 text-left`}>
        {picked ? (
          <span className="flex-1 min-w-0 truncate">
            <span className="font-semibold">{numberOf(picked) ?? ""}</span> <span className="text-muted">{picked.title}</span>
          </span>
        ) : (
          <span className="flex-1 text-muted">No matter</span>
        )}
        <ChevronDown size={14} className="text-muted" />
      </button>
      {open && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-line rounded-xl shadow-lg p-1.5">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Matter number or name" className="w-full bg-[#F3F2F0] rounded-full px-3 py-1.5 text-[13.5px] outline-none mb-1" />
          <div className="max-h-[220px] overflow-y-auto">
            <button type="button" onClick={() => (onChange(""), setOpen(false))} className="w-full text-left px-3 py-1.5 rounded-lg text-[13.5px] text-muted hover:bg-[#F3F2F0]">
              No matter
            </button>
            {list.map((m) => (
              <button key={m.id} type="button" onClick={() => (onChange(m.id), setOpen(false), setQ(""))} className={`w-full text-left px-3 py-1.5 rounded-lg text-[13.5px] ${m.id === value ? "bg-[#F3F2F0]" : "hover:bg-[#F3F2F0]"}`}>
                <span className="font-semibold">{numberOf(m) ?? ""}</span> <span className="text-muted">{m.title}</span>
              </button>
            ))}
            {!list.length && <div className="px-3 py-2 text-[13px] text-muted">No matching matters</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// The matter's people and companies (with a phone where known), to pick from.
export type Party = { name: string; role: string; phone?: string };
export function useParties(matterId: string) {
  const [got, setGot] = useState<{ id: string; list: Party[] } | null>(null);
  useEffect(() => {
    if (!matterId) return;
    let live = true;
    fetch(`/api/matters/${matterId}/parties`)
      .then((r) => (r.ok ? r.json() : { parties: [] }))
      .then((d: { parties?: Party[] }) => live && setGot({ id: matterId, list: d.parties ?? [] }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matterId]);
  return matterId && got?.id === matterId ? got.list : [];
}

export const ymdLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const hmLocal = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
export const fmtWhen = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const fmtDue = (date: string | null, time: string | null) => {
  if (!date) return "";
  const d = new Date(`${date}T${time || "12:00"}:00`);
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return time ? `${day}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : day;
};
