"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Download, CheckCircle2, AlertTriangle } from "lucide-react";
import { money, shortDate, readJson, todayIso } from "@/components/invoices/shared";
import { toCsv } from "@/lib/accounting/ledger";
import { framedPanel } from "@/lib/ui";

// Accounting menu → QuickBooks export: the period's journal entries as a file
// QuickBooks Online imports (Import data → Journal entries).

type Line = { journalNo: string; date: string; account: string; debit: number; credit: number; description: string; name: string; location: string };
type Data = { lines: Line[]; debits: number; credits: number; warnings: string[]; offices: string[] };

function lastMonth() {
  const d = new Date();
  const a = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  const b = new Date(d.getFullYear(), d.getMonth(), 0);
  const f = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return [f(a), f(b)];
}

export default function QuickBooksExportPage() {
  const [[from, to], setRange] = useState(lastMonth);
  const [office, setOffice] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/quickbooks?from=${from}&to=${to}&office=${encodeURIComponent(office)}`)
        .then(readJson)
        .then((d: Data) => {
          if (!live) return;
          setData(d);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message))
        .finally(() => live && setLoading(false));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [from, to, office]);

  function download() {
    if (!data) return;
    // QuickBooks Online journal entry import: one row per line, MM/DD/YYYY dates.
    const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
    const withLoc = data.lines.some((l) => l.location);
    const csv = toCsv([
      ["Journal No", "Journal Date", "Account Name", "Debits", "Credits", "Description", "Name", ...(withLoc ? ["Location"] : [])],
      ...data.lines.map((l) => [l.journalNo, us(l.date), l.account, l.debit ? l.debit.toFixed(2) : "", l.credit ? l.credit.toFixed(2) : "", l.description, l.name, ...(withLoc ? [l.location] : [])]),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickBooks journal ${from} to ${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const balanced = !!data && Math.abs(data.debits - data.credits) < 0.005;
  const input = "bg-white border border-line rounded-lg px-3 py-2 text-[13.5px]";
  const entries = data ? new Set(data.lines.map((l) => l.journalNo)).size : 0;
  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">QuickBooks export</h1>
      <p className="text-[14px] text-muted mb-6 max-w-[800px]">
        The period&apos;s invoices, payments received and costs paid, as balanced journal entries for QuickBooks Online. Account names come from{" "}
        <Link href="/dashboard/ai-accountant/settings" className="underline underline-offset-2">
          Settings → General ledger
        </Link>
        . Trust (IOLTA) money is client money and isn&apos;t exported.
      </p>
      <div className="flex gap-3 flex-wrap items-end mb-4">
        <label className="text-[12.5px] text-muted">
          From
          <input type="date" value={from} onChange={(e) => setRange([e.target.value, to])} className={`${input} block mt-1`} />
        </label>
        <label className="text-[12.5px] text-muted">
          To
          <input type="date" value={to} max={todayIso()} onChange={(e) => setRange([from, e.target.value])} className={`${input} block mt-1`} />
        </label>
        <label className="text-[12.5px] text-muted">
          Office (QuickBooks location)
          <select value={office} onChange={(e) => setOffice(e.target.value)} className={`${input} block mt-1`}>
            <option value="">None</option>
            {(data?.offices ?? []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        <button onClick={download} disabled={!data || !data.lines.length || !balanced} className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50">
          <Download size={14} /> Download for QuickBooks
        </button>
      </div>
      {error && <div className="mb-4 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-3 text-[13.5px]">{error}</div>}
      {data?.warnings.map((w) => (
        <div key={w} className="mb-3 rounded-xl bg-[#FFF1DE] text-[#8A4B14] px-4 py-3 text-[13px] flex gap-2">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> {w}
        </div>
      ))}
      {data && data.lines.length > 0 && (
        <div className={`mb-4 rounded-xl px-4 py-3 text-[13.5px] flex gap-2 ${balanced ? "bg-[#E6F6EC] text-[#14532D]" : "bg-[#FDECEC] text-[#9F1D1D]"}`}>
          {balanced ? <CheckCircle2 size={16} className="mt-0.5" /> : <AlertTriangle size={16} className="mt-0.5" />}
          {entries} journal entr{entries === 1 ? "y" : "ies"} · debits {money(data.debits)} · credits {money(data.credits)} {balanced ? "· balanced" : "· not balanced (please tell support)"}
        </div>
      )}
      <div className={`${framedPanel} overflow-x-auto mb-6`}>
        {loading && !data ? (
          <div className="py-10 text-[13.5px] text-muted flex items-center justify-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        ) : !data?.lines.length ? (
          <div className="py-10 text-center text-[13.5px] text-muted">Nothing recorded in LawPower for this period.</div>
        ) : (
          <table className="w-full text-[13px] min-w-[820px]">
            <thead>
              <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted bg-[#F3F2F0]">
                <th className="font-medium px-3 py-2">Journal</th>
                <th className="font-medium px-2 py-2">Date</th>
                <th className="font-medium px-2 py-2">Account</th>
                <th className="font-medium px-2 py-2 text-right">Debit</th>
                <th className="font-medium px-2 py-2 text-right">Credit</th>
                <th className="font-medium px-2 py-2">Description · name</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l, i) => (
                <tr key={i} className={`align-top ${i === 0 || data.lines[i - 1].journalNo !== l.journalNo ? "border-t border-[#E3E1DD]" : ""}`}>
                  <td className="px-3 py-1.5 text-muted whitespace-nowrap">{i === 0 || data.lines[i - 1].journalNo !== l.journalNo ? l.journalNo : ""}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{shortDate(l.date)}</td>
                  <td className={`px-2 py-1.5 ${l.credit ? "pl-6" : ""}`}>{l.account}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{l.debit ? money(l.debit) : ""}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{l.credit ? money(l.credit) : ""}</td>
                  <td className="px-2 py-1.5 text-muted">
                    {l.description}
                    {l.name && <span className="block text-[12px]">{l.name}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="max-w-[800px] text-[13px] text-muted leading-relaxed">
        <div className="text-ink font-semibold mb-1">Importing into QuickBooks Online</div>
        <ol className="list-decimal pl-5 space-y-1">
          <li>Click Download for QuickBooks above.</li>
          <li>In QuickBooks Online, open Settings (the gear) → Import data → Journal entries, and upload the file.</li>
          <li>Match the columns (Journal No, Journal Date, Account Name, Debits, Credits, Description, Name, Location) and import.</li>
          <li>Account names must match accounts that exist in QuickBooks, including each bank account&apos;s name from Settings → Bank accounts.</li>
        </ol>
        <p className="mt-2">Export each period once (for example, monthly) so nothing is imported twice. QuickBooks screens change from time to time, so the menu names may differ slightly.</p>
      </div>
    </div>
  );
}
