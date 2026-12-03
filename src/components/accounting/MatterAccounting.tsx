"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Download, Landmark, Wallet, Clock, PieChart, ArrowDownToLine, ArrowUpFromLine, ArrowRightLeft, Receipt, X, HandCoins } from "lucide-react";
import type { Matter } from "@/components/NewMatterModal";
import MatterTime from "@/components/matters/MatterTime";
import InvoicesPanel from "@/components/invoices/InvoicesPanel";
import LedgerTable, { downloadLedger } from "@/components/accounting/LedgerTable";
import LedgerEntryModal, { type EntryType } from "@/components/accounting/LedgerEntryModal";
import { money, shortDate, todayIso, readJson, type Invoice } from "@/components/invoices/shared";
import { frameOuter, frameInner, frameTitle, smallBtnB } from "@/lib/ui";
import { counts, round2, type LedgerEntry } from "@/lib/accounting/ledger";
import { codeLabel, type ActivityCode } from "@/lib/accounting/settings";

type Data = {
  trust: { entries: LedgerEntry[]; balance: number; uncleared: number; available: number };
  operating: { entries: LedgerEntry[] };
  invoices: Invoice[];
  time: { unbilledMinutes: number; unbilledValue: number; billedValue: number };
  aging?: [number, number, number];
};
type Sub = "time" | "operating" | "trust" | "summary";

const SUBS: [Sub, string, typeof Clock][] = [
  ["time", "Time & Fees", Clock],
  ["operating", "Operating Account", Wallet],
  ["trust", "Trust Account", Landmark],
  ["summary", "Financial Summary", PieChart],
];

// The matter's Accounting tab: time and fees, the operating account (invoices,
// payments, checks), the client's trust ledger, and a financial summary.
export default function MatterAccounting({ matter, matters, clientName, initialSub }: { matter: Matter; matters: Matter[]; clientName: (id: string | null) => string; initialSub?: string | null }) {
  const [sub, setSub] = useState<Sub>(() => (SUBS.some(([k]) => k === initialSub) ? (initialSub as Sub) : "time"));
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<{ message: string; setup: boolean } | null>(null);
  const [reload, setReload] = useState(0);
  const [entry, setEntry] = useState<EntryType | null>(null);
  const [timeOpen, setTimeOpen] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/matters/${matter.id}/accounting`)
      .then(readJson)
      .then((d: Data) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: Error & { code?: string }) => live && setError({ message: e.message, setup: e.code === "setup_required" }));
    return () => {
      live = false;
    };
  }, [matter.id, reload]);

  const refresh = () => setReload((k) => k + 1);
  const name = matter.matterNumber ?? matter.title;

  return (
    <div>
      <div className="flex gap-1 mb-5 bg-card-alt rounded-full p-1 w-fit max-w-full overflow-x-auto" role="tablist" aria-label="Accounting">
        {SUBS.map(([k, label, Icon]) => (
          <button
            key={k}
            role="tab"
            aria-selected={sub === k}
            onClick={() => setSub(k)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors ${sub === k ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
          >
            <Icon size={14} strokeWidth={1.75} /> {label}
          </button>
        ))}
      </div>

      {error && (
        <div className={`mb-4 rounded-xl px-4 py-3 text-[13.5px] ${error.setup ? "bg-card-alt" : "bg-[#FDECEC] text-[#9F1D1D]"}`}>{error.message}</div>
      )}

      {sub === "time" ? (
        <>
          <div className="flex items-center gap-2 flex-wrap mb-4">
            <Stat label="Unbilled time" value={data ? money(data.time.unbilledValue) : "…"} hint={data ? `${(data.time.unbilledMinutes / 60).toFixed(1)} h` : ""} />
            <Stat label="Billed time" value={data ? money(data.time.billedValue) : "…"} />
            <div className="ml-auto flex gap-2">
              <button onClick={() => setTimeOpen(true)} className={smallBtnB}>
                <Plus size={13} /> New time entry
              </button>
              <button onClick={() => setSub("operating")} className={smallBtnB}>
                <Receipt size={13} /> Bill it: new invoice
              </button>
            </div>
          </div>
          <MatterTime matterId={matter.id} refreshKey={reload} />
          <p className="text-[12.5px] text-muted -mt-2">
            {matter.billingType === "Flat fee"
              ? `Flat fee for this matter: ${matter.value ? money(matter.value) : "not set"} (set it on the Overview tab). New invoice fills it in.`
              : "Time is priced at the matter's rate, else the person's rate, else the firm default (Settings → Time tracking)."}
          </p>
        </>
      ) : sub === "operating" ? (
        <Operating data={data} matter={matter} matters={matters} clientName={clientName} onEntry={setEntry} onChanged={refresh} />
      ) : sub === "trust" ? (
        <Trust data={data} name={name} matterId={matter.id} onEntry={setEntry} onChanged={refresh} />
      ) : (
        <Summary data={data} />
      )}

      {entry && (
        <LedgerEntryModal
          type={entry}
          matterId={matter.id}
          trustBalance={data ? data.trust.balance : null}
          invoices={data?.invoices ?? []}
          onClose={() => setEntry(null)}
          onSaved={() => {
            setEntry(null);
            refresh();
          }}
        />
      )}
      {timeOpen && (
        <TimeEntryModal
          matterId={matter.id}
          onClose={() => setTimeOpen(false)}
          onSaved={() => {
            setTimeOpen(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  return (
    <div className="bg-white border border-line rounded-xl px-4 py-2.5 min-w-[140px]">
      <div className="text-[12px] text-muted">{label}</div>
      <div className={`text-[16px] font-semibold tabular-nums ${tone === "good" ? "text-green-700" : tone === "bad" ? "text-[#B42318]" : ""}`}>
        {value}
        {hint && <span className="text-[12px] font-normal text-muted ml-1.5">{hint}</span>}
      </div>
    </div>
  );
}

function Panel({ title, actions, children }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={`${frameOuter} mb-5`}>
      <div className="px-3 pt-2.5 pb-2.5 flex items-center gap-2 flex-wrap">
        <span className={frameTitle}>{title}</span>
        {actions && <div className="ml-auto flex gap-2 flex-wrap">{actions}</div>}
      </div>
      <div className={`${frameInner} p-1`}>{children}</div>
    </div>
  );
}

function billedOf(invoices: Invoice[]) {
  const issued = invoices.filter((i) => i.status === "unpaid" || i.status === "partial" || i.status === "paid");
  const billed = round2(issued.reduce((n, i) => n + i.total, 0));
  const paid = round2(issued.reduce((n, i) => n + i.amountPaid, 0));
  return { issued, billed, paid, owed: round2(billed - paid) };
}

function Operating({
  data,
  matter,
  matters,
  clientName,
  onEntry,
  onChanged,
}: {
  data: Data | null;
  matter: Matter;
  matters: Matter[];
  clientName: (id: string | null) => string;
  onEntry: (t: EntryType) => void;
  onChanged: () => void;
}) {
  const b = billedOf(data?.invoices ?? []);
  const ops = data?.operating.entries ?? [];
  const costs = round2(ops.filter((e) => counts(e) && e.kind === "expense" && e.category === "client_costs").reduce((n, e) => n + e.amount, 0));
  return (
    <>
      <div className="flex gap-2 flex-wrap mb-4">
        <Stat label="Billed" value={data ? money(b.billed) : "…"} />
        <Stat label="Paid" value={data ? money(b.paid) : "…"} tone="good" />
        <Stat label="Still owed" value={data ? money(b.owed) : "…"} tone={b.owed > 0 ? "bad" : undefined} />
        <Stat label="Costs advanced" value={data ? money(costs) : "…"} />
      </div>
      <Panel title={<><Receipt size={13} strokeWidth={1.75} /> Invoices</>}>
        <div className="p-2">
          <InvoicesPanel matters={matters} clientName={clientName} matterId={matter.id} compact onChanged={onChanged} />
        </div>
      </Panel>
      <Panel
        title={<><Wallet size={13} strokeWidth={1.75} /> Payments received & checks written</>}
        actions={
          <>
            <button onClick={() => onEntry("operating_payment")} className={smallBtnB}>
              <ArrowDownToLine size={13} /> Payment received
            </button>
            <button onClick={() => onEntry("operating_expense")} className={smallBtnB}>
              <ArrowUpFromLine size={13} /> Write a check / cost
            </button>
          </>
        }
      >
        {!data ? (
          <Loading />
        ) : (
          <LedgerTable entries={ops} empty="No payments or checks on this matter yet. Payments recorded on an invoice show here too." onChanged={onChanged} />
        )}
      </Panel>
      <p className="text-[12.5px] text-muted">To record a payment against an invoice, use Record payment on the invoice so it&apos;s marked paid. Everything here also shows in AI Accountant → Operating.</p>
    </>
  );
}

function Trust({ data, name, matterId, onEntry, onChanged }: { data: Data | null; name: string; matterId: string; onEntry: (t: EntryType) => void; onChanged: () => void }) {
  const t = data?.trust;
  return (
    <>
      <div className="flex gap-2 flex-wrap mb-4">
        <Stat label="Held in trust" value={t ? money(t.balance) : "…"} tone={t && t.balance < -0.004 ? "bad" : undefined} />
        <Stat label="Deposits not yet cleared" value={t ? money(t.uncleared) : "…"} />
        <Stat label="Available to pay out" value={t ? money(t.available) : "…"} tone="good" />
      </div>
      <Panel
        title={<><Landmark size={13} strokeWidth={1.75} /> Client trust ledger</>}
        actions={
          <>
            <Link href={`/dashboard/ai-accountant/requests?matter=${matterId}`} className={smallBtnB} title="Email the client a request to pay into trust (LawPay link)">
              <HandCoins size={13} /> Request payment
            </Link>
            <button onClick={() => onEntry("trust_deposit")} className={smallBtnB}>
              <ArrowDownToLine size={13} /> Receive into trust
            </button>
            <button onClick={() => onEntry("trust_disbursement")} className={smallBtnB} disabled={!t || t.balance <= 0}>
              <ArrowUpFromLine size={13} /> Pay out of trust
            </button>
            <button onClick={() => onEntry("trust_to_operating")} className={smallBtnB} disabled={!t || t.balance <= 0}>
              <ArrowRightLeft size={13} /> Earned fees to operating
            </button>
            <button onClick={() => t && downloadLedger(`Client trust ledger ${name} ${todayIso()}`, t.entries)} className={smallBtnB} disabled={!t?.entries.length}>
              <Download size={13} /> Download
            </button>
          </>
        }
      >
        {!t ? <Loading /> : <LedgerTable entries={t.entries} running empty="No trust activity on this matter yet. Use Receive into trust when a deposit comes in." onChanged={onChanged} />}
      </Panel>
      <p className="text-[12.5px] text-muted leading-relaxed">
        This is the client ledger, one of New Jersey&apos;s three trust records. Every entry also goes on the firm&apos;s trust register, and each month&apos;s bank statement is checked against both in AI Accountant →
        Trust → Monthly reconciliation. Trust entries are never deleted: a mistake is voided and entered again.
      </p>
    </>
  );
}

// Owed, by how old the invoice is (aging periods from AI Accountant → Settings).
function aging(invoices: Invoice[], [p1, p2, p3]: [number, number, number]) {
  const today = todayIso();
  const days = (iso: string) => Math.floor((Date.parse(`${today}T12:00:00`) - Date.parse(`${iso}T12:00:00`)) / 86400000);
  const b = { current: 0, d30: 0, d60: 0, d90: 0 };
  for (const i of invoices) {
    if (i.status !== "unpaid" && i.status !== "partial") continue;
    const owed = i.total - i.amountPaid;
    const d = days(i.issueDate);
    if (d > p3) b.d90 += owed;
    else if (d > p2) b.d60 += owed;
    else if (d > p1) b.d30 += owed;
    else b.current += owed;
  }
  return b;
}

function Summary({ data }: { data: Data | null }) {
  if (!data) return <Loading />;
  const b = billedOf(data.invoices);
  const periods = data.aging ?? [30, 60, 90];
  const a = aging(data.invoices, periods);
  const currentLabel = `Current (0–${periods[0]} days)`;
  const ops = data.operating.entries.filter(counts);
  const costs = round2(ops.filter((e) => e.kind === "expense" && e.category === "client_costs").reduce((n, e) => n + e.amount, 0));
  const lastInv = [...b.issued].sort((x, y) => y.issueDate.localeCompare(x.issueDate))[0];
  const lastTrust = data.trust.entries.find(counts);
  const row = "flex items-center justify-between px-4 py-2 border-t border-[#EBEAE7] text-[13.5px]";
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <Panel title={<><Wallet size={13} strokeWidth={1.75} /> Operating account · receivables</>}>
        <div className="text-[13.5px]">
          {[
            [currentLabel, a.current],
            [`Over ${periods[0]} days`, a.d30],
            [`Over ${periods[1]} days`, a.d60],
            [`Over ${periods[2]} days`, a.d90],
          ].map(([l, v]) => (
            <div key={l as string} className={row}>
              <span>{l}</span>
              <span className={`tabular-nums ${(v as number) > 0 && l !== currentLabel ? "text-[#B42318]" : ""}`}>{money(v as number)}</span>
            </div>
          ))}
          <div className={`${row} font-semibold bg-[#FBFAF8]`}>
            <span>Owed by the client</span>
            <span className="tabular-nums">{money(b.owed)}</span>
          </div>
          <div className="px-4 py-2 text-[12.5px] text-muted">{lastInv ? `Last invoice ${lastInv.number} on ${shortDate(lastInv.issueDate)}` : "No invoices yet"}</div>
        </div>
      </Panel>
      <Panel title={<><PieChart size={13} strokeWidth={1.75} /> Billable vs billed</>}>
        <div>
          <div className={`${row} text-[12px] text-muted border-t-0`}>
            <span />
            <span className="flex gap-10">
              <span className="w-24 text-right">Not billed yet</span>
              <span className="w-24 text-right">Billed</span>
            </span>
          </div>
          <div className={row}>
            <span>Time & fees</span>
            <span className="flex gap-10 tabular-nums">
              <span className="w-24 text-right">{money(data.time.unbilledValue)}</span>
              <span className="w-24 text-right">{money(b.billed)}</span>
            </span>
          </div>
          <div className={row}>
            <span>Costs advanced</span>
            <span className="flex gap-10 tabular-nums">
              <span className="w-24 text-right">{money(costs)}</span>
              <span className="w-24 text-right">—</span>
            </span>
          </div>
          <div className={`${row} font-semibold bg-[#FBFAF8]`}>
            <span>Paid by the client</span>
            <span className="tabular-nums">{money(b.paid)}</span>
          </div>
        </div>
      </Panel>
      <Panel title={<><Landmark size={13} strokeWidth={1.75} /> Trust funds</>}>
        <div>
          <div className={`${row} border-t-0`}>
            <span>Balance</span>
            <span className="tabular-nums font-semibold">{money(data.trust.balance)}</span>
          </div>
          <div className={row}>
            <span>Not yet cleared</span>
            <span className="tabular-nums">{money(data.trust.uncleared)}</span>
          </div>
          <div className={row}>
            <span>Available</span>
            <span className="tabular-nums text-green-700">{money(data.trust.available)}</span>
          </div>
          <div className="px-4 py-2 text-[12.5px] text-muted">{lastTrust ? `Last trust entry ${shortDate(lastTrust.date)}` : "No trust transactions yet"}</div>
        </div>
      </Panel>
    </div>
  );
}

function Loading() {
  return (
    <div className="py-8 text-center text-[13px] text-muted flex items-center justify-center gap-2">
      <Loader2 size={14} className="animate-spin" /> Loading…
    </div>
  );
}

// Quick time entry on this matter (priced by the billing schedule).
function TimeEntryModal({ matterId, onClose, onSaved }: { matterId: string; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(todayIso());
  const [hours, setHours] = useState("");
  const [description, setDescription] = useState("");
  const [billable, setBillable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<ActivityCode[]>([]);
  const [code, setCode] = useState("");
  const [unit, setUnit] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/accounting-settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { codes?: ActivityCode[]; settings?: { minutesPerUnit?: number } } | null) => {
        if (!live || !d) return;
        setCodes((d.codes ?? []).filter((c) => c.kind === "time" && c.active));
        setUnit(d.settings?.minutesPerUnit ?? 0);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  async function save() {
    setBusy(true);
    setError(null);
    const c = codes.find((x) => x.id === code);
    const text = c ? `${codeLabel(c)}${description.trim() ? `: ${description.trim()}` : ""}` : description;
    try {
      await fetch("/api/time-entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matterId, date, minutes: Math.round(Number(hours) * 60), description: text, billable }),
      }).then(readJson);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const input = "w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] outline-none focus:border-btn-ring";
  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center px-4" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-2xl w-full max-w-[440px] p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="New time entry">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[17px] font-semibold">New time entry</h2>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center">
            <X size={16} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12.5px] text-muted mb-1">Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
          </div>
          <div>
            <label className="block text-[12.5px] text-muted mb-1">Hours</label>
            <input type="number" min={0} step="0.1" value={hours} onChange={(e) => setHours(e.target.value)} className={input} placeholder="0.5" autoFocus />
          </div>
        </div>
        {unit > 1 && <p className="text-[12px] text-muted mt-1">Rounded up to {unit}-minute units ({(unit / 60).toFixed(1)} h), as set in AI Accountant → Settings.</p>}
        {codes.length > 0 && (
          <>
            <label className="block text-[12.5px] text-muted mb-1 mt-3">Activity code (optional)</label>
            <select value={code} onChange={(e) => setCode(e.target.value)} className={input}>
              <option value="">No code</option>
              {codes.map((c) => (
                <option key={c.id} value={c.id}>
                  {codeLabel(c)}
                </option>
              ))}
            </select>
          </>
        )}
        <label className="block text-[12.5px] text-muted mb-1 mt-3">What was done</label>
        <input value={description} onChange={(e) => setDescription(e.target.value)} className={input} placeholder="e.g. Reviewed contract, called client" />
        <label className="flex items-center gap-2 text-[13px] mt-3">
          <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} /> Billable
        </label>
        {error && <div className="mt-3 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-3 py-2 text-[13px]">{error}</div>}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
            Cancel
          </button>
          <button onClick={save} disabled={busy || !(Number(hours) > 0)} className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50">
            {busy && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
