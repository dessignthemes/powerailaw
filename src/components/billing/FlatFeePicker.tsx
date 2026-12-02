"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Receipt } from "lucide-react";

// Pick a service from the firm's flat-fee schedule (Settings → Time tracking):
// fills a flat-fee matter's value, or adds a line to an invoice.
export type PickedFee = { id: string; name: string; category: string; price: number; notes: string };

export default function FlatFeePicker({ onPick, label = "Add a flat fee" }: { onPick: (f: PickedFee) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [fees, setFees] = useState<PickedFee[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || fees) return;
    fetch("/api/billing-schedule")
      .then((r) => (r.ok ? r.json() : { fees: [] }))
      .then((d) => setFees((d.fees ?? []) as PickedFee[]))
      .catch(() => setFees([]));
  }, [open, fees]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-chip hover:bg-btn text-[12.5px] font-medium">
        <Receipt size={12} /> {label} <ChevronDown size={12} />
      </button>
      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-50 w-[320px] max-h-[300px] overflow-y-auto bg-white border border-line rounded-2xl p-1.5">
          {fees === null ? (
            <div className="px-3 py-2 text-[13px] text-muted">Loading…</div>
          ) : fees.length === 0 ? (
            <div className="px-3 py-2 text-[13px] text-muted">No flat-fee services yet. Add them in Settings → Time tracking → Billing schedule.</div>
          ) : (
            fees.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  onPick(f);
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-xl hover:bg-chip flex items-center gap-3"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-[13.5px] font-medium truncate">{f.name}</span>
                  {(f.category || f.notes) && <span className="block text-[12px] text-muted truncate">{[f.category, f.notes].filter(Boolean).join(" · ")}</span>}
                </span>
                <span className="text-[13px] tabular-nums flex-shrink-0">{money(f.price)}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
