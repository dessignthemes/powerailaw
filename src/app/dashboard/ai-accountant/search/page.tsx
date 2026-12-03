"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Search } from "lucide-react";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import { money, shortDate, readJson, todayIso } from "@/components/invoices/shared";
import { ACCOUNT_LABEL, catLabel, type Txn } from "@/lib/accounting/core";
import { framedPanel } from "@/lib/ui";

// Accounting menu → Search transactions: every money movement (operating and
// trust) by name, description, check number, amount or matter.
export default function SearchTransactionsPage() {
  const { matters, clients } = useWorkspaceData();
  const year = todayIso().slice(0, 4);
  const [from, setFrom] = useState(`${Number(year) - 1}-01-01`);
  const [to, setTo] = useState(todayIso());
  const [q, setQ] = useState("");
  const [account, setAccount] = useState("all");
  const [txns, setTxns] = useState<Txn[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/accounting?from=${from}&to=${to}`)
      .then(readJson)
      .then((d: { txns: Txn[] }) => {
        if (!live) return;
        setTxns(d.txns);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [from, to]);

  const matterOf = (id: string | null) => matters.find((m) => m.id === id);
  const clientOf = (id: string | null) => clients.find((c) => c.id === id)?.name ?? "";
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (txns ?? []).filter((t) => {
      if (account !== "all" && t.account !== account) return false;
      if (!words.length) return true;
      const m = matters.find((x) => x.id === t.matterId);
      const hay = [t.description, t.counterparty, t.paymentMethod, t.notes, t.amount.toFixed(2), m?.matterNumber ?? "", m?.title ?? "", clients.find((c) => c.id === t.clientId)?.name ?? ""].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [txns, q, account, matters, clients]);

  const input = "bg-white border border-line rounded-lg px-3 py-2 text-[13.5px]";
  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">Search transactions</h1>
      <p className="text-[14px] text-muted mb-6">Operating and trust: names, descriptions, check numbers, amounts, matters.</p>
      <div className="flex gap-3 flex-wrap items-end mb-4">
        <div className="relative flex-1 min-w-[260px] max-w-[420px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Pivetz, 1250.00, check 1043" className={`${input} pl-8 w-full`} autoFocus />
        </div>
        <select value={account} onChange={(e) => setAccount(e.target.value)} className={input}>
          <option value="all">All accounts</option>
          <option value="operating">Operating</option>
          <option value="trust">Trust (IOLTA)</option>
          <option value="credit_card">Credit card</option>
        </select>
        <label className="text-[12.5px] text-muted">
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${input} ml-2`} />
        </label>
        <label className="text-[12.5px] text-muted">
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${input} ml-2`} />
        </label>
      </div>
      {error && <div className="mb-4 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-3 text-[13.5px]">{error}</div>}
      {!txns ? (
        <div className="text-[13.5px] text-muted flex items-center gap-2 py-4">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : (
        <div className={`${framedPanel} overflow-x-auto`}>
          <div className="px-4 py-2 text-[12.5px] text-muted">
            {shown.length} of {txns.length} transaction{txns.length === 1 ? "" : "s"}
          </div>
          <table className="w-full text-[13px] min-w-[820px]">
            <thead>
              <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted bg-[#F3F2F0]">
                <th className="font-medium px-3 py-2">Date</th>
                <th className="font-medium px-2 py-2">Account</th>
                <th className="font-medium px-2 py-2">From / to · description</th>
                <th className="font-medium px-2 py-2">Matter</th>
                <th className="font-medium px-2 py-2">Category</th>
                <th className="font-medium px-3 py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 500).map((t) => {
                const m = matterOf(t.matterId);
                return (
                  <tr key={t.id} className={`border-t border-[#EBEAE7] align-top ${t.status === "excluded" ? "text-muted line-through" : ""}`}>
                    <td className="px-3 py-2 whitespace-nowrap">{shortDate(t.date)}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{ACCOUNT_LABEL[t.account]}</td>
                    <td className="px-2 py-2">
                      <span className="font-medium">{t.counterparty}</span>
                      <span className="block text-muted">{t.description}</span>
                      {t.paymentMethod && <span className="block text-[12px] text-muted">{t.paymentMethod}</span>}
                    </td>
                    <td className="px-2 py-2">
                      {m ? (
                        <Link href={`/dashboard/matters/${m.id}?tab=accounting`} className="hover:underline underline-offset-2">
                          {m.matterNumber ?? m.title}
                        </Link>
                      ) : (
                        ""
                      )}
                      <span className="block text-[12px] text-muted">{clientOf(t.clientId ?? m?.clientId ?? null)}</span>
                    </td>
                    <td className="px-2 py-2 text-muted">{catLabel(t.category)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${t.kind === "income" ? "text-green-700" : ""}`}>
                      {t.kind === "income" ? "+" : "−"}
                      {money(t.amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length > 500 && <div className="px-4 py-3 text-[12.5px] text-muted">Showing the first 500. Narrow the search or the dates.</div>}
        </div>
      )}
    </div>
  );
}
