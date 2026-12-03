"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Download } from "lucide-react";
import type { Matter } from "@/components/NewMatterModal";
import LedgerTable, { downloadLedger } from "@/components/accounting/LedgerTable";
import LedgerEntryModal, { type EntryType } from "@/components/accounting/LedgerEntryModal";
import { money, shortDate, todayIso, readJson } from "@/components/invoices/shared";
import { framedPanel, smallBtnB } from "@/lib/ui";
import { counts, type LedgerEntry } from "@/lib/accounting/ledger";

// The trust account register (the "checkbook"): every trust entry for every
// matter, in order, with the running balance.
export default function TrustRegister({ matters, reloadKey = 0 }: { matters: Matter[]; reloadKey?: number }) {
  const [data, setData] = useState<{ entries: LedgerEntry[]; lastReconciled: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [month, setMonth] = useState(""); // YYYY-MM, "" = all
  const [entry, setEntry] = useState<EntryType | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/ledger/register")
      .then(readJson)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [reload, reloadKey]);

  const label = (id: string | null) => {
    const m = matters.find((x) => x.id === id);
    return m ? m.matterNumber ?? m.title : "—";
  };
  const list = useMemo(() => (data?.entries ?? []).filter((e) => !month || e.date.startsWith(month)), [data, month]);
  const months = useMemo(() => [...new Set((data?.entries ?? []).map((e) => e.date.slice(0, 7)))], [data]);
  const balance = data?.entries.find(counts)?.balance ?? 0;

  if (error) return <div className="rounded-xl bg-card-alt px-4 py-3 text-[13.5px]">{error}</div>;
  if (!data)
    return (
      <div className="text-[13.5px] text-muted flex items-center gap-2 py-4">
        <Loader2 size={14} className="animate-spin" /> Loading the trust register…
      </div>
    );
  return (
    <div>
      <div className="flex items-center gap-3 flex-wrap mb-3">
        <span className="text-[14px]">
          Trust account balance: <b>{money(balance)}</b>
        </span>
        <span className="text-[12.5px] text-muted">{data.lastReconciled ? `Reconciled through ${shortDate(data.lastReconciled)}` : "Not reconciled yet"}</span>
        <div className="ml-auto flex gap-2 flex-wrap">
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="bg-white border border-line rounded-full px-3 py-1.5 text-[12.5px]">
            <option value="">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {new Date(`${m}-15T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
              </option>
            ))}
          </select>
          <button onClick={() => setEntry("trust_deposit")} className={smallBtnB}>
            <Plus size={13} /> Deposit
          </button>
          <button onClick={() => setEntry("trust_disbursement")} className={smallBtnB}>
            <Plus size={13} /> Payment out
          </button>
          <button onClick={() => downloadLedger(`Trust register ${month || todayIso()}`, list, label)} className={smallBtnB} disabled={!list.length}>
            <Download size={13} /> Download
          </button>
        </div>
      </div>
      <div className={framedPanel}>
        <LedgerTable entries={list} running matterLabel={label} empty="No trust entries yet. Record deposits and payments from a matter's Accounting → Trust Account tab, or here." onChanged={() => setReload((k) => k + 1)} />
      </div>
      {entry && (
        <LedgerEntryModal
          type={entry}
          matters={matters}
          onClose={() => setEntry(null)}
          onSaved={() => {
            setEntry(null);
            setReload((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
