"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Check, Loader2, Banknote, X } from "lucide-react";
import PartyInput from "@/components/accounting/PartyInput";
import type { DashData } from "./types";
import { WidgetModal, MatterSelect, field, label } from "./widgetForms";

// Dashboard → Check requests: "please issue a check" with the matter, payee,
// amount, purpose and who should issue it. The person it's assigned to gets a
// task; "Issued" (with the check number) finishes it.

type Req = {
  id: string;
  matter: { id: string; number: string | null; title: string } | null;
  account: "operating" | "trust";
  payee: string;
  amount: number;
  purpose: string;
  assignee: string | null;
  neededBy: string | null;
  status: "open" | "issued" | "cancelled";
  checkNumber: string;
  issuedAt: string | null;
  requestedBy: string;
  createdAt: string;
};

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const day = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default function CheckRequestsWidget({ d }: { d: DashData }) {
  const [items, setItems] = useState<Req[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [adding, setAdding] = useState(false);
  const [issuing, setIssuing] = useState<Req | null>(null);
  const load = useCallback(() => {
    fetch("/api/check-requests")
      .then(async (r) => {
        const x = await r.json().catch(() => ({}));
        if (!r.ok) {
          if (x.code === "setup_required") setSetup(true);
          throw new Error(x.error ?? "Couldn't load the check requests.");
        }
        setItems((x.requests ?? []) as Req[]);
        setError(null);
      })
      .catch((e: Error) => {
        setError(e.message);
        setItems([]);
      });
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 2 * 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function act(r: Req, patch: { status: Req["status"]; checkNumber?: string }) {
    const res = await fetch(`/api/check-requests/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
    const x = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) return setError(x.error ?? "That couldn't be saved.");
    setItems((l) => (l ?? []).map((i) => (i.id === r.id ? (x.request as Req) : i)));
  }

  const nameOf = (email: string | null) => {
    if (!email) return "Anyone";
    const m = d.teamMembers.find((x) => x.email.toLowerCase() === email.toLowerCase());
    return (m?.fullName || email).split(/[\s@]/)[0];
  };
  const open = (items ?? []).filter((r) => r.status === "open").sort((a, b) => (a.neededBy ?? "9999").localeCompare(b.neededBy ?? "9999"));
  const done = (items ?? []).filter((r) => r.status === "issued").slice(0, 10);
  const total = open.reduce((n, r) => n + r.amount, 0);

  const row = (r: Req) => {
    const late = r.status === "open" && !!r.neededBy && r.neededBy < d.todayStr;
    return (
      <div key={r.id} className="group/cr flex items-start gap-2.5 px-2 py-2 rounded-xl hover:bg-[#F3F2F0]">
        <button
          onClick={() => (r.status === "open" ? setIssuing(r) : void act(r, { status: "open" }))}
          title={r.status === "open" ? "Mark the check issued" : "Issued: click to reopen"}
          className={`mt-0.5 w-[18px] h-[18px] rounded-md border flex items-center justify-center flex-shrink-0 ${r.status === "issued" ? "bg-[#2F9E5A] border-[#2F9E5A] text-white" : "border-[#C9C6BF] bg-white hover:border-[#2F9E5A]"}`}
        >
          {r.status === "issued" && <Check size={11} strokeWidth={3} />}
        </button>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={`text-[14px] font-semibold tabular-nums flex-shrink-0 ${r.status !== "open" ? "text-muted" : ""}`}>{usd(r.amount)}</span>
            <span className={`text-[13.5px] truncate ${r.status !== "open" ? "text-muted line-through" : ""}`}>to {r.payee}</span>
            <span className={`text-[10.5px] font-semibold rounded-md px-1.5 py-px flex-shrink-0 ${r.account === "trust" ? "bg-[#E8F6EE] text-[#1F7A4D]" : "bg-[#EEF3FB] text-[#2B4C7E]"}`}>{r.account === "trust" ? "Trust" : "Operating"}</span>
          </span>
          {r.purpose && <span className="block text-[12.5px] truncate">{r.purpose}</span>}
          <span className="block text-[11.5px] text-muted truncate">
            {r.matter && (
              <Link href={`/dashboard/matters/${r.matter.id}?tab=accounting`} className="hover:underline">
                {r.matter.number ?? r.matter.title}
              </Link>
            )}
            {r.matter ? " · " : ""}
            {nameOf(r.assignee)} · asked by {r.requestedBy.split(" ")[0]}
            {r.neededBy && r.status === "open" && <span className={late ? "text-[#B42318] font-medium" : ""}> · needed {day(r.neededBy)}</span>}
            {r.status === "issued" && <span className="text-[#1F7A4D]"> · issued{r.checkNumber ? ` #${r.checkNumber}` : ""}</span>}
          </span>
        </span>
        {r.status === "open" && (
          <button onClick={() => confirm(`Cancel the ${usd(r.amount)} check request to ${r.payee}?`) && void act(r, { status: "cancelled" })} title="Cancel the request" aria-label="Cancel the request" className="opacity-0 group-hover/cr:opacity-100 text-muted hover:text-[#B42318] flex-shrink-0">
            <X size={14} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex items-center gap-2 mb-1">
        <div className="text-[22px] leading-tight font-display font-semibold flex-1">{items ? (open.length ? `${open.length} to issue` : "No checks waiting") : "…"}</div>
        <button onClick={() => setAdding(true)} disabled={setup} className="flex items-center gap-1 px-3 py-1 rounded-full text-[12.5px] font-medium bg-white border border-[#E5E3DF] hover:bg-[#F3F2F0] disabled:opacity-50">
          <Plus size={13} /> Request a check
        </button>
      </div>
      {open.length > 0 && <div className="text-[12px] text-muted mb-1">{usd(total)} in all</div>}
      {error && <div className="text-[12.5px] text-[#B42318] mb-1">{error}</div>}
      {!items ? (
        <div className="text-[13px] text-muted m-auto">Loading…</div>
      ) : (
        <div className="flex flex-col min-h-0 flex-1 overflow-y-auto -mx-1">
          {open.map(row)}
          {!open.length && !setup && <div className="text-[13px] text-muted px-2 py-3">Use Request a check to ask for a check to be issued.</div>}
          {done.length > 0 && <div className="px-2 pt-2 pb-1 font-mono text-[10.5px] uppercase tracking-wider text-muted">Issued recently · {done.length}</div>}
          {done.map(row)}
        </div>
      )}
      {adding && (
        <NewRequest
          d={d}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            load();
          }}
        />
      )}
      {issuing && (
        <IssueCheck
          r={issuing}
          onClose={() => setIssuing(null)}
          onIssue={async (checkNumber) => {
            await act(issuing, { status: "issued", checkNumber });
            setIssuing(null);
          }}
        />
      )}
    </div>
  );
}

function NewRequest({ d, onClose, onSaved }: { d: DashData; onClose: () => void; onSaved: () => void }) {
  const [matterId, setMatterId] = useState("");
  const [account, setAccount] = useState<"operating" | "trust">("operating");
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [purpose, setPurpose] = useState("");
  const [assignee, setAssignee] = useState("");
  const [neededBy, setNeededBy] = useState(d.todayStr);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/check-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matterId: matterId || null, account, payee, amount, purpose, assignee: assignee || null, neededBy: neededBy || null }),
      });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "The request couldn't be saved.");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <WidgetModal title="Request a check" onClose={onClose}>
      <label className={label}>Matter</label>
      <div className="mb-3">
        <MatterSelect matters={d.matters} value={matterId} onChange={setMatterId} />
      </div>
      <label className={label}>Pay from</label>
      <div className="flex gap-1.5 mb-3">
        {(["operating", "trust"] as const).map((a) => (
          <button key={a} type="button" onClick={() => setAccount(a)} className={`flex-1 px-3 py-2 rounded-xl text-[13.5px] font-medium border ${account === a ? "bg-ink text-white border-ink" : "bg-white border-line"}`}>
            {a === "trust" ? "Trust account" : "Operating account"}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_160px] gap-3 mb-3">
        <div>
          <label className={label}>Payee</label>
          <PartyInput matterId={matterId || null} value={payee} onChange={setPayee} className={field} placeholder="Name on the check" />
        </div>
        <div>
          <label className={label}>Amount</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-[14px]">$</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" className={`${field} pl-6`} />
          </div>
        </div>
      </div>
      <label className={label}>Purpose of the payment</label>
      <textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={2} className={`${field} mb-3 resize-y`} placeholder="e.g. Recording fees, payoff to seller's lender, realtor commission" />
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label className={label}>Who issues it</label>
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={field}>
            <option value="">Anyone</option>
            {d.teamMembers.map((m) => (
              <option key={m.id} value={m.email}>
                {m.fullName || m.email}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Needed by</label>
          <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} className={field} />
        </div>
      </div>
      {error && <div className="mb-3 rounded-xl bg-[#FDECEC] text-[#B42318] px-3.5 py-2 text-[13px]">{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="px-4 py-2 rounded-full text-[13.5px] font-medium text-muted hover:text-ink">
          Cancel
        </button>
        <button onClick={() => void save()} disabled={busy || !payee.trim() || !amount.trim()} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Banknote size={13} />} Send request
        </button>
      </div>
    </WidgetModal>
  );
}

function IssueCheck({ r, onClose, onIssue }: { r: Req; onClose: () => void; onIssue: (checkNumber: string) => Promise<void> }) {
  const [num, setNum] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <WidgetModal title="Check issued" onClose={onClose}>
      <p className="text-[14px] mb-3">
        {usd(r.amount)} to <b>{r.payee}</b> from the {r.account} account{r.matter ? ` (${r.matter.number ?? r.matter.title})` : ""}.
      </p>
      <label className={label}>Check number (optional)</label>
      <input value={num} onChange={(e) => setNum(e.target.value)} className={`${field} mb-2`} autoFocus />
      <p className="text-[12px] text-muted mb-4">
        This marks the request done. Record the check itself in the matter&apos;s Accounting tab (Write a check / cost) if you haven&apos;t yet.
      </p>
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="px-4 py-2 rounded-full text-[13.5px] font-medium text-muted hover:text-ink">
          Cancel
        </button>
        <button
          onClick={async () => {
            setBusy(true);
            await onIssue(num.trim());
          }}
          disabled={busy}
          className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Mark issued
        </button>
      </div>
    </WidgetModal>
  );
}
