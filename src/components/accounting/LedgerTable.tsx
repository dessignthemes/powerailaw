"use client";

import { useState } from "react";
import { Ban, Check, Loader2, X } from "lucide-react";
import { money, shortDate, readJson } from "@/components/invoices/shared";
import { trustKindLabel, toCsv, type LedgerEntry } from "@/lib/accounting/ledger";

// A ledger: trust register, a client's trust ledger, or a matter's operating entries.
// Voided entries stay, crossed out, with the reason.
export default function LedgerTable({
  entries,
  running = false,
  matterLabel,
  empty,
  onChanged,
}: {
  entries: LedgerEntry[];
  running?: boolean; // show the running balance (trust)
  matterLabel?: (id: string | null) => string; // show a Matter column (firm-wide register)
  empty: string;
  onChanged: () => void;
}) {
  const [voiding, setVoiding] = useState<LedgerEntry | null>(null);
  if (!entries.length) return <div className="py-10 text-center text-[13.5px] text-muted">{empty}</div>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] min-w-[760px]">
          <thead>
            <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted bg-[#F3F2F0]">
              <th className="font-medium px-3 py-2">Date</th>
              {matterLabel && <th className="font-medium px-2 py-2">Matter</th>}
              <th className="font-medium px-2 py-2">Type</th>
              <th className="font-medium px-2 py-2">Check #</th>
              <th className="font-medium px-2 py-2">From / to · description</th>
              <th className="font-medium px-2 py-2 text-right">Withdrawal</th>
              <th className="font-medium px-2 py-2 text-right">Deposit</th>
              {running && <th className="font-medium px-2 py-2 text-right">Balance</th>}
              <th className="font-medium px-2 py-2 text-center" title="On a bank statement">Cleared</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const dead = !!e.voidedAt || e.excluded;
              const out = e.kind !== "income";
              return (
                <tr key={e.id} className={`border-t border-[#EBEAE7] align-top ${dead ? "text-muted" : ""}`}>
                  <td className="px-3 py-2 whitespace-nowrap">{shortDate(e.date)}</td>
                  {matterLabel && <td className="px-2 py-2 whitespace-nowrap">{e.matterId ? matterLabel(e.matterId) : <span className="text-[#8A4B14]">No matter</span>}</td>}
                  <td className="px-2 py-2 whitespace-nowrap">{trustKindLabel(e)}</td>
                  <td className="px-2 py-2 tabular-nums">{e.checkNumber ?? ""}</td>
                  <td className={`px-2 py-2 ${dead ? "line-through" : ""}`}>
                    <span className="font-medium">{e.counterparty}</span>
                    {e.description && <span className="block text-muted">{e.description}</span>}
                    {e.method && <span className="block text-[12px] text-muted">{e.method}</span>}
                    {e.voidedAt && <span className="block text-[12px] text-[#9F1D1D] no-underline">Voided: {e.voidReason}</span>}
                    {e.excluded && <span className="block text-[12px]">Set aside in AI Accountant</span>}
                  </td>
                  <td className={`px-2 py-2 text-right tabular-nums ${dead ? "line-through" : ""}`}>{out ? money(e.amount) : ""}</td>
                  <td className={`px-2 py-2 text-right tabular-nums ${dead ? "line-through" : ""}`}>{out ? "" : money(e.amount)}</td>
                  {running && <td className={`px-2 py-2 text-right tabular-nums font-medium ${(e.balance ?? 0) < -0.004 ? "text-[#9F1D1D]" : ""}`}>{money(e.balance ?? 0)}</td>}
                  <td className="px-2 py-2 text-center">{e.clearedOn ? <Check size={14} className="inline text-green-600" aria-label={`Cleared ${e.clearedOn}`} /> : ""}</td>
                  <td className="px-2 py-2 text-right">
                    {!dead && !e.reconciled && !e.invoiceId && (
                      <button onClick={() => setVoiding(e)} title="Void this entry" className="text-muted hover:text-[#9F1D1D] p-1 rounded-md hover:bg-card-alt">
                        <Ban size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {voiding && (
        <VoidModal
          entry={voiding}
          onClose={() => setVoiding(null)}
          onDone={() => {
            setVoiding(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

function VoidModal({ entry, onClose, onDone }: { entry: LedgerEntry; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      await fetch(`/api/ledger/${entry.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "void", reason }) }).then(readJson);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center px-4" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-2xl w-full max-w-[440px] p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Void entry">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[17px] font-semibold">Void this entry?</h2>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center">
            <X size={16} />
          </button>
        </div>
        <p className="text-[13px] text-muted mb-3">
          {trustKindLabel(entry)} of <b className="text-ink">{money(entry.amount)}</b> on {shortDate(entry.date)}. It stays on the ledger, crossed out, and no longer counts. To fix it, void it and enter it
          again.
        </p>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? e.g. wrong amount, check reissued" className="w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] outline-none focus:border-btn-ring" autoFocus />
        {error && <div className="mt-3 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-3 py-2 text-[13px]">{error}</div>}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
            Cancel
          </button>
          <button onClick={go} disabled={busy || !reason.trim()} className="bg-[#B42318] text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50">
            {busy && <Loader2 size={14} className="animate-spin" />} Void entry
          </button>
        </div>
      </div>
    </div>
  );
}

// Downloads a ledger as a spreadsheet (CSV), oldest first.
export function downloadLedger(name: string, entries: LedgerEntry[], matterLabel?: (id: string | null) => string) {
  const rows = [...entries].reverse();
  const csv = toCsv([
    ["Date", ...(matterLabel ? ["Matter"] : []), "Type", "Check #", "From / to", "Description", "Method", "Withdrawal", "Deposit", "Balance", "Cleared", "Voided"],
    ...rows.map((e) => [
      e.date,
      ...(matterLabel ? [matterLabel(e.matterId)] : []),
      trustKindLabel(e),
      e.checkNumber,
      e.counterparty,
      e.description,
      e.method,
      e.kind !== "income" ? e.amount.toFixed(2) : "",
      e.kind === "income" ? e.amount.toFixed(2) : "",
      e.balance != null ? e.balance.toFixed(2) : "",
      e.clearedOn ?? "",
      e.voidedAt ? `Voided: ${e.voidReason}` : "",
    ]),
  ]);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
