"use client";

import { useEffect, useState } from "react";
import { Printer, Loader2, Check, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { readJson, shortDate } from "@/components/invoices/shared";
import { amountInWords, checkAmount, type CheckRow } from "@/lib/accounting/checks";

// Printable checks (outside the app menu, so only the checks print).
// Letter-size voucher check stock: the check on top, two stubs below for the
// records. Alignment is saved on this computer (each printer is a little different).

type Align = { x: number; y: number; header: boolean };
const KEY = "lawpower.checkAlign";
const SAMPLE: CheckRow = {
  id: "sample",
  account: "trust",
  date: new Date().toISOString().slice(0, 10),
  checkNumber: "0000",
  payee: "Alignment Test Payee",
  amount: 1234.56,
  memo: "Alignment test: do not deposit",
  matterId: null,
  matterNumber: "REP-0000-0000",
  matterTitle: null,
  clientName: "Sample Client",
  bankAccountId: null,
  bankName: null,
  accountTitle: "Attorney Trust Account",
  printedAt: null,
  voided: false,
};

function readAlign(): Align {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Align>;
    return { x: Number(v.x) || 0, y: Number(v.y) || 0, header: !!v.header };
  } catch {
    return { x: 0, y: 0, header: false };
  }
}

export default function PrintChecksPage() {
  const [checks, setChecks] = useState<CheckRow[] | null>(null);
  const [asterisks, setAsterisks] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [align, setAlign] = useState<Align>({ x: 0, y: 0, header: false });
  const [marked, setMarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setAlign(readAlign()), 0);
    const q = new URLSearchParams(window.location.search);
    const isTest = q.get("test") === "1";
    const ids = q.get("ids") ?? "";
    const load = isTest ? Promise.resolve({ checks: [SAMPLE] }) : fetch(`/api/ledger/checks?ids=${encodeURIComponent(ids)}`).then(readJson);
    Promise.all([load, fetch("/api/accounting-settings").then((r) => (r.ok ? r.json() : null))])
      .then(([d, s]: [{ checks: CheckRow[] }, { settings?: { trustCheckAsterisks?: boolean } } | null]) => {
        setTest(isTest);
        setChecks(d.checks.filter((c) => !c.voided));
        if (s?.settings) setAsterisks(s.settings.trustCheckAsterisks !== false);
        document.title = isTest ? "Check alignment test" : `Checks ${d.checks.map((c) => c.checkNumber).join(", ")}`;
      })
      .catch((e: Error) => setError(e.message));
    return () => clearTimeout(t);
  }, []);

  function nudge(p: Partial<Align>) {
    const next = { ...align, ...p };
    setAlign(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* private window: not saved */
    }
  }

  async function markPrinted() {
    if (!checks) return;
    setBusy(true);
    try {
      await fetch("/api/ledger/checks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: checks.map((c) => c.id), printed: true }) }).then(readJson);
      setMarked(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div className="p-10 text-[14px] text-[#9F1D1D]">{error}</div>;
  if (!checks)
    return (
      <div className="p-10 text-[14px] text-muted flex items-center gap-2">
        <Loader2 size={15} className="animate-spin" /> Getting the checks ready…
      </div>
    );

  const step = 1 / 16; // inch
  const btn = "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium bg-chip hover:bg-btn disabled:opacity-50";
  const memoOf = (c: CheckRow) => [c.matterNumber, c.clientName, c.memo].filter(Boolean).join(" · ");
  return (
    <div className="bg-[#EDEBE8] min-h-screen print:bg-white">
      <style>{`@page { size: letter; margin: 0; } @media print { .no-print { display: none !important; } .sheet { box-shadow: none !important; margin: 0 !important; } }`}</style>
      <div className="no-print sticky top-0 z-10 bg-white border-b border-line px-6 py-3 flex items-center gap-3 flex-wrap">
        <span className="text-[14px] font-semibold">
          {test ? "Alignment test" : `${checks.length} check${checks.length === 1 ? "" : "s"}`}
        </span>
        <button onClick={() => window.print()} className="flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-medium bg-dark text-white">
          <Printer size={14} /> Print
        </button>
        {!test && (
          <button onClick={markPrinted} disabled={busy || marked || !checks.length} className={btn}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {marked ? "Marked as printed" : "They printed correctly: mark as printed"}
          </button>
        )}
        <span className="ml-auto flex items-center gap-1 text-[12.5px] text-muted">
          Line up with your check stock:
          <button title="Up" onClick={() => nudge({ y: align.y - step })} className={btn}>
            <ArrowUp size={13} />
          </button>
          <button title="Down" onClick={() => nudge({ y: align.y + step })} className={btn}>
            <ArrowDown size={13} />
          </button>
          <button title="Left" onClick={() => nudge({ x: align.x - step })} className={btn}>
            <ArrowLeft size={13} />
          </button>
          <button title="Right" onClick={() => nudge({ x: align.x + step })} className={btn}>
            <ArrowRight size={13} />
          </button>
          <button title="Reset" onClick={() => nudge({ x: 0, y: 0 })} className={btn}>
            <RotateCcw size={13} />
          </button>
          <label className="flex items-center gap-1.5 ml-2">
            <input type="checkbox" checked={align.header} onChange={(e) => nudge({ header: e.target.checked })} /> Print account name &amp; check #
          </label>
        </span>
      </div>
      <p className="no-print px-6 pt-3 text-[12.5px] text-muted max-w-[900px]">
        For letter-size voucher check stock (check on top, two stubs). Use stock that already has the bank details and the magnetic (MICR) line printed. In the print window choose
        &quot;Actual size&quot; / 100% and no headers. Print a test on plain paper first and hold it against a blank check.
      </p>
      {checks.map((c) => {
        const amt = checkAmount(c.amount, c.account === "trust" && asterisks);
        const words = amountInWords(c.amount);
        const wordsLine = c.account === "trust" && asterisks ? `${words} ${"*".repeat(Math.max(3, 70 - words.length))}` : words;
        const at = (top: number, left: number) => ({ position: "absolute" as const, top: `${top + align.y}in`, left: `${left + align.x}in` });
        return (
          <div key={c.id} className="sheet relative bg-white mx-auto my-6 shadow-md overflow-hidden" style={{ width: "8.5in", height: "11in", fontFamily: "Arial, Helvetica, sans-serif", color: "#000" }}>
            {/* The check (top third) */}
            {align.header && (
              <>
                <div style={{ ...at(0.35, 0.5), fontSize: "11pt", fontWeight: 700 }}>{c.accountTitle ?? (c.account === "trust" ? "Attorney Trust Account" : "Attorney Business Account")}</div>
                <div style={{ ...at(0.35, 7.2), fontSize: "11pt", fontWeight: 700 }}>{c.checkNumber}</div>
              </>
            )}
            <div style={{ ...at(0.75, 6.75), fontSize: "11pt" }}>{shortDate(c.date)}</div>
            <div style={{ ...at(1.33, 1.15), fontSize: "11pt", width: "5.3in", whiteSpace: "nowrap", overflow: "hidden" }}>{c.payee}</div>
            <div style={{ ...at(1.33, 6.95), fontSize: "11pt", fontWeight: 700 }}>{amt}</div>
            <div style={{ ...at(1.72, 0.45), fontSize: "10pt", width: "6.6in", whiteSpace: "nowrap", overflow: "hidden" }}>{wordsLine}</div>
            <div style={{ ...at(2.1, 1.0), fontSize: "10pt", lineHeight: 1.3 }}>{c.payee}</div>
            <div style={{ ...at(2.92, 0.6), fontSize: "9pt", width: "3.6in", whiteSpace: "nowrap", overflow: "hidden" }}>{memoOf(c)}</div>
            {/* Two stubs for the records */}
            {[3.5, 7.25].map((top) => (
              <div key={top} style={{ position: "absolute", top: `${top + 0.35 + align.y}in`, left: `${0.5 + align.x}in`, width: "7.5in", fontSize: "10pt", lineHeight: 1.5 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                  <span>{c.account === "trust" ? c.accountTitle ?? "Attorney Trust Account" : c.accountTitle ?? "Attorney Business Account"}</span>
                  <span>Check {c.checkNumber}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: "0.12in" }}>
                  <span>Date: {shortDate(c.date)}</span>
                  <span>Amount: ${c.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div>Paid to: {c.payee}</div>
                {(c.matterNumber || c.clientName) && (
                  <div>
                    Matter: {[c.matterNumber, c.matterTitle].filter(Boolean).join(" · ")}
                    {c.clientName ? ` · Client: ${c.clientName}` : ""}
                  </div>
                )}
                {c.memo && <div>Memo: {c.memo}</div>}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
