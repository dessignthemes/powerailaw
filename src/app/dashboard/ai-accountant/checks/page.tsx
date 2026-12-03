"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Printer, Plus, RotateCcw, FlaskConical } from "lucide-react";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import LedgerEntryModal, { type EntryType } from "@/components/accounting/LedgerEntryModal";
import { money, shortDate, readJson } from "@/components/invoices/shared";
import { framedPanel, smallBtnB } from "@/lib/ui";
import type { CheckRow } from "@/lib/accounting/checks";

// Accounting menu → Print checks: trust and operating checks written in
// LawPower (any payment with a check number), ready for check stock.
export default function PrintChecksListPage() {
  const { matters } = useWorkspaceData();
  const [status, setStatus] = useState<"unprinted" | "printed" | "all">("unprinted");
  const [account, setAccount] = useState<"all" | "trust" | "operating">("all");
  const [checks, setChecks] = useState<CheckRow[] | null>(null);
  const [error, setError] = useState<{ message: string; setup: boolean } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reload, setReload] = useState(0);
  const [entry, setEntry] = useState<EntryType | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/ledger/checks?status=${status}`)
      .then(readJson)
      .then((d: { checks: CheckRow[] }) => {
        if (!live) return;
        setChecks(d.checks);
        setPicked(new Set());
        setError(null);
      })
      .catch((e: Error & { code?: string }) => live && setError({ message: e.message, setup: e.code === "setup_required" }));
    return () => {
      live = false;
    };
  }, [status, reload]);

  const list = useMemo(() => (checks ?? []).filter((c) => account === "all" || c.account === account), [checks, account]);
  const allOn = list.length > 0 && list.every((c) => picked.has(c.id));
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const chosen = list.filter((c) => picked.has(c.id));

  function print() {
    // One kind of account per print run, oldest check number first.
    const ids = [...chosen].sort((a, b) => a.checkNumber.localeCompare(b.checkNumber, undefined, { numeric: true })).map((c) => c.id);
    window.open(`/checks/print?ids=${ids.join(",")}`, "_blank");
  }
  async function unmark() {
    await fetch("/api/ledger/checks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: chosen.map((c) => c.id), printed: false }) })
      .then(readJson)
      .catch((e: Error) => setError({ message: e.message, setup: false }));
    setReload((k) => k + 1);
  }
  const mixed = new Set(chosen.map((c) => c.account)).size > 1;

  const pill = (on: boolean) => `px-3.5 py-1.5 rounded-full text-[13px] font-medium ${on ? "bg-white text-ink" : "text-muted hover:text-ink"}`;
  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">Print checks</h1>
      <p className="text-[14px] text-muted mb-6 max-w-[760px]">
        Checks written from a matter&apos;s Accounting tab (Pay out of trust, Write a check) appear here. Tick them, print on your check stock, then mark them printed.
      </p>
      <div className="flex items-center gap-3 flex-wrap mb-4">
        <div className="inline-flex bg-chip rounded-full p-1">
          {(["unprinted", "printed", "all"] as const).map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={pill(status === s)}>
              {s === "unprinted" ? "Not printed" : s === "printed" ? "Printed" : "All"}
            </button>
          ))}
        </div>
        <div className="inline-flex bg-chip rounded-full p-1">
          {(["all", "trust", "operating"] as const).map((s) => (
            <button key={s} onClick={() => setAccount(s)} className={pill(account === s)}>
              {s === "all" ? "Both accounts" : s === "trust" ? "Trust" : "Operating"}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2 flex-wrap">
          <button onClick={() => setEntry("trust_disbursement")} className={smallBtnB}>
            <Plus size={13} /> Trust check
          </button>
          <button onClick={() => setEntry("operating_expense")} className={smallBtnB}>
            <Plus size={13} /> Operating check
          </button>
          <button onClick={() => window.open("/checks/print?test=1", "_blank")} className={smallBtnB} title="Print a sample on plain paper to line it up with your check stock">
            <FlaskConical size={13} /> Alignment test
          </button>
        </div>
      </div>
      {error && <div className={`mb-4 rounded-xl px-4 py-3 text-[13.5px] ${error.setup ? "bg-card-alt" : "bg-[#FDECEC] text-[#9F1D1D]"}`}>{error.message}</div>}
      {!checks && !error ? (
        <div className="text-[13.5px] text-muted flex items-center gap-2 py-4">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : checks ? (
        <div className={`${framedPanel} overflow-x-auto`}>
          {chosen.length > 0 && (
            <div className="px-4 py-2.5 flex items-center gap-3 border-b border-line bg-[#FBFAF8]">
              <span className="text-[13px] font-medium">
                {chosen.length} selected · {money(chosen.reduce((n, c) => n + c.amount, 0))}
              </span>
              <button onClick={print} disabled={mixed} className="bg-dark text-white px-4 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 disabled:opacity-50">
                <Printer size={13} /> Print {chosen.length} check{chosen.length === 1 ? "" : "s"}
              </button>
              {mixed && <span className="text-[12.5px] text-[#8A4B14]">Print trust and operating checks separately (they use different check stock).</span>}
              {status !== "unprinted" && chosen.some((c) => c.printedAt) && (
                <button onClick={unmark} className={smallBtnB}>
                  <RotateCcw size={12} /> Mark as not printed
                </button>
              )}
            </div>
          )}
          {!list.length ? (
            <div className="py-10 text-center text-[13.5px] text-muted">{status === "unprinted" ? "No checks waiting to be printed." : "No checks here."}</div>
          ) : (
            <table className="w-full text-[13px] min-w-[780px]">
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted bg-[#F3F2F0]">
                  <th className="px-3 py-2 w-8">
                    <input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(list.map((c) => c.id)))} aria-label="Select all" />
                  </th>
                  <th className="font-medium px-2 py-2">Check #</th>
                  <th className="font-medium px-2 py-2">Date</th>
                  <th className="font-medium px-2 py-2">Account</th>
                  <th className="font-medium px-2 py-2">Pay to · memo</th>
                  <th className="font-medium px-2 py-2">Matter</th>
                  <th className="font-medium px-2 py-2 text-right">Amount</th>
                  <th className="font-medium px-3 py-2">Printed</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} className="border-t border-[#EBEAE7] align-top">
                    <td className="px-3 py-2">
                      <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select check ${c.checkNumber}`} />
                    </td>
                    <td className="px-2 py-2 font-medium tabular-nums">{c.checkNumber}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{shortDate(c.date)}</td>
                    <td className="px-2 py-2">
                      <span className={`text-[11.5px] font-medium rounded-full px-2 py-0.5 ${c.account === "trust" ? "bg-[#EDE7FB] text-[#4C2E91]" : "bg-card-alt"}`}>{c.account === "trust" ? "Trust" : "Operating"}</span>
                      {c.bankName && <span className="block text-[12px] text-muted mt-0.5">{c.bankName}</span>}
                    </td>
                    <td className="px-2 py-2">
                      <span className="font-medium">{c.payee}</span>
                      {c.memo && <span className="block text-muted">{c.memo}</span>}
                    </td>
                    <td className="px-2 py-2">
                      {c.matterId ? (
                        <Link href={`/dashboard/matters/${c.matterId}?tab=accounting`} className="hover:underline underline-offset-2">
                          {c.matterNumber ?? c.matterTitle}
                        </Link>
                      ) : (
                        "—"
                      )}
                      {c.clientName && <span className="block text-[12px] text-muted">{c.clientName}</span>}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-medium">{money(c.amount)}</td>
                    <td className="px-3 py-2 text-muted whitespace-nowrap">{c.printedAt ? shortDate(c.printedAt.slice(0, 10)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : null}
      {entry && (
        <LedgerEntryModal
          type={entry}
          matters={matters}
          onClose={() => setEntry(null)}
          onSaved={() => {
            setEntry(null);
            setStatus("unprinted");
            setReload((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
