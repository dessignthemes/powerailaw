"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

// Settings → Time tracking: the firm's billing schedule. Each person's hourly rate
// (and title), the firm's default rate, and the flat-fee services the firm offers.
// Owners and admins edit it; everyone else sees it.

type Person = { userId: string; name: string; email: string; role: string; title: string; rate: number | null };
type Fee = { id?: string; name: string; category: string; price: number | null; notes: string };
type Schedule = { canEdit: boolean; defaultRate: number | null; people: Person[]; fees: Fee[]; setupRequired: boolean };

const input = "bg-white border border-line rounded-lg px-2.5 py-2 text-[13.5px] outline-none focus:border-ink disabled:bg-[#F7F6F4]";
const CATEGORIES = ["Real Estate Purchase", "Real Estate Sale", "Refinance", "Estate Planning", "Probate", "Estate Administration", "Immigration", "Business", "Litigation", "Other"];
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[^\d.]/g, "")));
const show = (n: number | null) => (n === null ? "" : String(n));

export default function BillingSchedule() {
  const [s, setS] = useState<Schedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    fetch("/api/billing-schedule")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error ?? "The billing schedule couldn't be loaded.");
        return d as Schedule;
      })
      .then(setS)
      .catch((e: Error) => setError(e.message));
  }, []);

  const edit = (fn: (x: Schedule) => Schedule) => {
    setS((x) => (x ? fn(x) : x));
    setDirty(true);
    setSaved(false);
  };

  async function save() {
    if (!s) return;
    setSaving(true);
    setError(null);
    try {
      const r = await fetch("/api/billing-schedule", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaultRate: s.defaultRate, people: s.people.map((p) => ({ userId: p.userId, title: p.title, rate: p.rate })), fees: s.fees }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? "The billing schedule couldn't be saved.");
      setS(d as Schedule);
      setDirty(false);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!s) return error ? <div className="rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-2.5 text-[13px]">{error}</div> : <div className="text-[13.5px] text-muted flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading the billing schedule…</div>;
  const ro = !s.canEdit;

  return (
    <div className="max-w-[860px]">
      {s.setupRequired && (
        <div className="mb-5 rounded-xl bg-[#FFF4E5] text-[#8A4B14] px-4 py-2.5 text-[13px]">
          The billing schedule needs a one-time database update: run <b>supabase/migrations/0080_billing_schedule.sql</b> in the Supabase SQL editor, then refresh.
        </div>
      )}
      <div className="text-[15px] font-semibold mb-1">Billing schedule</div>
      <p className="text-[13.5px] text-muted mb-5">
        Time is priced at the matter&apos;s own hourly rate if it has one, else the rate of the person who did the work, else the firm&apos;s default rate. Rates are saved on each entry when it&apos;s logged, so changing them here doesn&apos;t reprice time already logged.
        {ro ? " Only the firm's owner or an admin can change it." : ""}
      </p>

      <div className="text-[14px] font-semibold mb-2">Firm default hourly rate</div>
      <label className="flex items-center gap-2 mb-7">
        <span className="text-[13.5px] text-muted">$</span>
        <input value={show(s.defaultRate)} disabled={ro} onChange={(e) => edit((x) => ({ ...x, defaultRate: num(e.target.value) }))} inputMode="decimal" placeholder="No default" className={`${input} w-[140px] text-right`} />
        <span className="text-[13.5px] text-muted">/ hour, for anyone without their own rate</span>
      </label>

      <div className="text-[14px] font-semibold mb-2">Hourly rates by person</div>
      <div className="border border-line rounded-xl overflow-hidden mb-7">
        <div className="grid grid-cols-[1fr_200px_140px] gap-3 px-4 py-2 text-[12px] font-medium text-muted bg-[#F7F6F4] border-b border-line">
          <span>Person</span>
          <span>Title (shown on invoices)</span>
          <span className="text-right">Hourly rate</span>
        </div>
        {s.people.map((p, i) => (
          <div key={p.userId} className="grid grid-cols-[1fr_200px_140px] gap-3 px-4 py-2 items-center border-b border-line last:border-0">
            <span className="min-w-0">
              <span className="block text-[13.5px] font-medium truncate">{p.name}</span>
              <span className="block text-[12px] text-muted truncate">{[p.email, p.role !== "member" ? p.role : ""].filter(Boolean).join(" · ")}</span>
            </span>
            <input value={p.title} disabled={ro} onChange={(e) => edit((x) => ({ ...x, people: x.people.map((q, j) => (j === i ? { ...q, title: e.target.value } : q)) }))} placeholder="e.g. Attorney, Paralegal" className={input} />
            <span className="flex items-center gap-1.5">
              <span className="text-[13px] text-muted">$</span>
              <input value={show(p.rate)} disabled={ro} onChange={(e) => edit((x) => ({ ...x, people: x.people.map((q, j) => (j === i ? { ...q, rate: num(e.target.value) } : q)) }))} inputMode="decimal" placeholder={s.defaultRate !== null ? `${s.defaultRate}` : "—"} className={`${input} w-full text-right`} />
            </span>
          </div>
        ))}
      </div>

      <div className="text-[14px] font-semibold mb-1">Flat-fee services</div>
      <p className="text-[13px] text-muted mb-2">Pick one when you open a flat-fee matter, or add it to an invoice.</p>
      <datalist id="fee-categories">
        {CATEGORIES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className="border border-line rounded-xl overflow-hidden">
        <div className="grid grid-cols-[1fr_180px_120px_1fr_32px] gap-3 px-4 py-2 text-[12px] font-medium text-muted bg-[#F7F6F4] border-b border-line">
          <span>Service</span>
          <span>Type</span>
          <span className="text-right">Price</span>
          <span>Notes</span>
          <span />
        </div>
        {s.fees.length === 0 && <div className="px-4 py-4 text-[13px] text-muted">No flat-fee services yet.{ro ? "" : " Add one below, e.g. Residential purchase closing."}</div>}
        {s.fees.map((f, i) => (
          <div key={f.id ?? `new-${i}`} className="grid grid-cols-[1fr_180px_120px_1fr_32px] gap-3 px-4 py-2 items-center border-b border-line last:border-0">
            <input value={f.name} disabled={ro} onChange={(e) => edit((x) => ({ ...x, fees: x.fees.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)) }))} placeholder="e.g. Residential purchase closing" className={input} />
            <input value={f.category} disabled={ro} list="fee-categories" onChange={(e) => edit((x) => ({ ...x, fees: x.fees.map((q, j) => (j === i ? { ...q, category: e.target.value } : q)) }))} placeholder="Type" className={input} />
            <span className="flex items-center gap-1.5">
              <span className="text-[13px] text-muted">$</span>
              <input value={show(f.price)} disabled={ro} onChange={(e) => edit((x) => ({ ...x, fees: x.fees.map((q, j) => (j === i ? { ...q, price: num(e.target.value) } : q)) }))} inputMode="decimal" className={`${input} w-full text-right`} />
            </span>
            <input value={f.notes} disabled={ro} onChange={(e) => edit((x) => ({ ...x, fees: x.fees.map((q, j) => (j === i ? { ...q, notes: e.target.value } : q)) }))} placeholder="What's included" className={input} />
            {!ro ? (
              <button onClick={() => edit((x) => ({ ...x, fees: x.fees.filter((_, j) => j !== i) }))} aria-label="Remove service" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center text-muted hover:text-red-700">
                <Trash2 size={13} />
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      {!ro && (
        <button onClick={() => edit((x) => ({ ...x, fees: [...x.fees, { name: "", category: "", price: null, notes: "" }] }))} className="mt-3 flex items-center gap-1.5 bg-chip hover:bg-btn px-3.5 py-2 rounded-full text-[13px] font-medium">
          <Plus size={14} /> Add a service
        </button>
      )}

      {error && <div className="mt-4 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-2.5 text-[13px]">{error}</div>}
      {!ro && (
        <div className="flex items-center gap-3 mt-5">
          <button onClick={() => void save()} disabled={saving || !dirty} className="bg-btn text-ink px-4 py-2.5 rounded-full text-[13.5px] font-medium hover:bg-btn-hover transition-colors disabled:opacity-50 flex items-center gap-1.5">
            {saving && <Loader2 size={14} className="animate-spin" />} Save billing schedule
          </button>
          {saved ? <span className="text-[13px] text-green-600 font-medium">Saved</span> : dirty ? <span className="text-[13px] text-muted">Unsaved changes</span> : null}
        </div>
      )}
    </div>
  );
}
