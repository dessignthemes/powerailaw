"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Loader2 } from "lucide-react";
import type { Matter } from "@/components/NewMatterModal";
import { money, todayIso, readJson, type Invoice } from "@/components/invoices/shared";
import { TRUST_IN_METHODS, TRUST_OUT_METHODS, OPERATING_OUT_METHODS } from "@/lib/accounting/ledger";

export type EntryType = "trust_deposit" | "trust_disbursement" | "trust_to_operating" | "operating_payment" | "operating_expense";

const TITLES: Record<EntryType, string> = {
  trust_deposit: "Receive money into trust",
  trust_disbursement: "Pay out of trust",
  trust_to_operating: "Move earned fees to operating",
  operating_payment: "Record a payment received",
  operating_expense: "Write a check / record a cost",
};

// One money movement on a matter. Trust entries land on the trust register and
// the client's ledger; operating entries on the operating account.
export default function LedgerEntryModal({
  type,
  matterId,
  matters,
  trustBalance,
  invoices = [],
  onClose,
  onSaved,
}: {
  type: EntryType;
  matterId?: string | null;
  matters?: Matter[]; // shown as a picker when there's no matterId (firm-wide register)
  trustBalance?: number | null;
  invoices?: Invoice[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [matter, setMatter] = useState(matterId ?? "");
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("check");
  const [counterparty, setCounterparty] = useState("");
  const [checkNumber, setCheckNumber] = useState("");
  const [description, setDescription] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [reimbursable, setReimbursable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const open = useMemo(() => invoices.filter((i) => i.status === "unpaid" || i.status === "partial"), [invoices]);
  function pickInvoice(id: string) {
    setInvoiceId(id);
    const inv = open.find((i) => i.id === id);
    if (inv) setAmount(String(Math.round(Math.min(inv.total - inv.amountPaid, trustBalance ?? Infinity) * 100) / 100));
  }

  const methods = type === "trust_deposit" || type === "operating_payment" ? TRUST_IN_METHODS : type === "trust_disbursement" ? TRUST_OUT_METHODS : OPERATING_OUT_METHODS;
  const outOfTrust = type === "trust_disbursement" || type === "trust_to_operating";
  const showParty = type !== "trust_to_operating";
  const showMethod = type !== "trust_to_operating";
  const ownCheck = (type === "trust_disbursement" || type === "operating_expense") && method === "check";
  const theirCheck = (type === "trust_deposit" || type === "operating_payment") && method === "check";
  const over = outOfTrust && trustBalance != null && Number(amount) > trustBalance + 0.001;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await fetch("/api/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, matterId: matter, date, amount: Number(amount), method, counterparty, checkNumber, description, invoiceId: invoiceId || undefined, reimbursable }),
      }).then(readJson);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] outline-none focus:border-btn-ring";
  const label = "block text-[12.5px] text-muted mb-1";
  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center px-4" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-2xl w-full max-w-[500px] max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={TITLES[type]}>
        <div className="flex items-center justify-between px-6 pt-5 pb-2">
          <h2 className="text-[17px] font-semibold">{TITLES[type]}</h2>
          <button onClick={onClose} disabled={busy} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center">
            <X size={16} />
          </button>
        </div>
        <div className="px-6 pb-2 flex flex-col gap-3">
          {!matterId && (
            <div>
              <label className={label}>Matter (client ledger)</label>
              <select value={matter} onChange={(e) => setMatter(e.target.value)} className={input}>
                <option value="">Pick the matter…</option>
                {(matters ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.matterNumber ? `${m.matterNumber} · ` : ""}
                    {m.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          {outOfTrust && trustBalance != null && (
            <div className="rounded-xl bg-card-alt px-3 py-2 text-[13px]">
              Held in trust for this matter: <b>{money(trustBalance)}</b>
            </div>
          )}
          {type === "trust_to_operating" && (
            <div>
              <label className={label}>Pays invoice (optional)</label>
              <select value={invoiceId} onChange={(e) => pickInvoice(e.target.value)} className={input}>
                <option value="">No invoice, just earned fees</option>
                {open.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.number} · {money(i.total - i.amountPaid)} owed
                  </option>
                ))}
              </select>
              <p className="text-[12px] text-muted mt-1">Move fees only once they&apos;re earned and the client has been billed. Picking the invoice marks it paid.</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
            </div>
            <div>
              <label className={label}>Amount</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-[13.5px]">$</span>
                <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} pl-6`} placeholder="0.00" autoFocus />
              </div>
            </div>
          </div>
          {showParty && (
            <div>
              <label className={label}>{type === "trust_deposit" || type === "operating_payment" ? "Received from" : "Paid to (payee)"}</label>
              <input value={counterparty} onChange={(e) => setCounterparty(e.target.value)} className={input} placeholder={type === "trust_deposit" ? "e.g. the buyer, or the lender" : "Name on the check"} />
            </div>
          )}
          {showMethod && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label}>{type === "trust_deposit" || type === "operating_payment" ? "Received by" : "Paid by"}</label>
                <select value={method} onChange={(e) => setMethod(e.target.value)} className={input}>
                  {methods.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              {(ownCheck || theirCheck) && (
                <div>
                  <label className={label}>{ownCheck ? (type === "trust_disbursement" ? "Trust check #" : "Check #") : "Their check # (optional)"}</label>
                  <input value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} className={input} placeholder="1001" />
                </div>
              )}
            </div>
          )}
          <div>
            <label className={label}>{type.startsWith("trust") ? "Purpose / memo" : "Description"}</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className={input} placeholder={type === "trust_deposit" ? "e.g. Deposit on contract" : type === "trust_disbursement" ? "e.g. Payoff to lender" : ""} />
          </div>
          {type === "operating_expense" && (
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={reimbursable} onChange={(e) => setReimbursable(e.target.checked)} />
              Cost advanced for the client (bill it back to them)
            </label>
          )}
          {type === "trust_deposit" && <p className="text-[12px] text-muted">Wait for the deposit to clear before paying it out. You can mark it cleared during the monthly reconciliation.</p>}
          {over && <div className="rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-3 py-2 text-[13px]">That&apos;s more than is held in trust for this matter. A client&apos;s trust balance can never go below zero.</div>}
          {error && <div className="rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-3 py-2 text-[13px]">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-6 py-4">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
            Cancel
          </button>
          <button
            onClick={save}
            disabled={busy || !matter || !(Number(amount) > 0) || over}
            className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
