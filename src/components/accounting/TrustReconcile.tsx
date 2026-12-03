"use client";

import { useEffect, useState } from "react";
import { Loader2, CheckCircle2, AlertTriangle, Download, RotateCcw } from "lucide-react";
import type { Matter } from "@/components/NewMatterModal";
import { money, shortDate, todayIso, readJson } from "@/components/invoices/shared";
import { framedPanel, smallBtnB } from "@/lib/ui";
import { lastMonthEnd, toCsv, type ReconPreview, type Reconciliation, type ReconLine } from "@/lib/accounting/ledger";

// Monthly three-way reconciliation (NJ R.1:21-6): the bank statement, adjusted
// for deposits in transit and outstanding checks, must equal the trust register,
// which must equal the total of the client ledgers.
export default function TrustReconcile({ matters, clientName }: { matters: Matter[]; clientName: (id: string | null) => string }) {
  const [periodEnd, setPeriodEnd] = useState(() => lastMonthEnd(todayIso()));
  const [statement, setStatement] = useState("");
  const [notes, setNotes] = useState("");
  const [data, setData] = useState<{ preview: ReconPreview | null; history: Reconciliation[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/ledger/reconcile?periodEnd=${periodEnd}&statement=${encodeURIComponent(statement)}`)
        .then(readJson)
        .then((d) => {
          if (!live) return;
          setData(d);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [periodEnd, statement, reload]);

  const label = (id: string | null) => {
    const m = matters.find((x) => x.id === id);
    return m ? `${m.matterNumber ?? m.title} · ${clientName(m.clientId)}` : "No matter";
  };

  async function post(body: Record<string, unknown>, what: string) {
    setBusy(what);
    setError(null);
    try {
      await fetch("/api/ledger/reconcile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(readJson);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
      setReload((k) => k + 1);
    }
  }

  const p = data?.preview ?? null;
  const box = "bg-white border border-line rounded-xl px-4 py-3";
  return (
    <div>
      <p className="text-[13px] text-muted mb-4 max-w-[760px]">
        Each month, check the trust account&apos;s bank statement against the trust register and the client ledgers. Enter the statement&apos;s ending balance, tick what cleared on the statement, and
        all three numbers must agree. Save it to keep the record (keep reconciliations for seven years).
      </p>
      <div className="flex gap-3 flex-wrap items-end mb-4">
        <div>
          <label className="block text-[12.5px] text-muted mb-1">Statement date</label>
          <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} className="bg-white border border-line rounded-lg px-3 py-2 text-[13.5px]" />
        </div>
        <div>
          <label className="block text-[12.5px] text-muted mb-1">Bank statement ending balance</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-[13.5px]">$</span>
            <input type="number" step="0.01" value={statement} onChange={(e) => setStatement(e.target.value)} placeholder="0.00" className="bg-white border border-line rounded-lg pl-6 pr-3 py-2 text-[13.5px] w-[180px]" />
          </div>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-3 text-[13.5px]">{error}</div>}
      {saved && <div className="mb-4 rounded-xl bg-[#E6F6EC] text-[#14532D] px-4 py-3 text-[13.5px]">{saved}</div>}

      {!data ? (
        <div className="text-[13.5px] text-muted flex items-center gap-2 py-4">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : p ? (
        <>
          {p.locked && (
            <div className="mb-4 rounded-xl bg-card-alt px-4 py-3 text-[13.5px]">
              This month is already reconciled (through {shortDate(p.lastReconciled)}). See it below, or pick a later statement date.
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
            <div className={box}>
              <div className="text-[12px] text-muted mb-1">1 · Bank (adjusted)</div>
              <div className="text-[13px] flex justify-between">
                <span>Statement balance</span>
                <span className="tabular-nums">{p.statementBalance == null ? "—" : money(p.statementBalance)}</span>
              </div>
              <div className="text-[13px] flex justify-between">
                <span>+ Deposits in transit</span>
                <span className="tabular-nums">{money(p.depositsInTransit)}</span>
              </div>
              <div className="text-[13px] flex justify-between">
                <span>− Outstanding checks</span>
                <span className="tabular-nums">{money(p.outstandingChecks)}</span>
              </div>
              <div className="text-[15px] font-semibold flex justify-between border-t border-line mt-1.5 pt-1.5">
                <span>Adjusted bank</span>
                <span className="tabular-nums">{p.adjustedBank == null ? "—" : money(p.adjustedBank)}</span>
              </div>
            </div>
            <div className={box}>
              <div className="text-[12px] text-muted mb-1">2 · Trust register (checkbook)</div>
              <div className="text-[22px] font-semibold tabular-nums">{money(p.registerBalance)}</div>
              <div className="text-[12px] text-muted">Balance on {shortDate(p.periodEnd)}</div>
            </div>
            <div className={box}>
              <div className="text-[12px] text-muted mb-1">3 · Client ledgers (total)</div>
              <div className="text-[22px] font-semibold tabular-nums">{money(p.clientLedgersTotal)}</div>
              <div className="text-[12px] text-muted">{p.clients.length} client ledger{p.clients.length === 1 ? "" : "s"} with money</div>
            </div>
          </div>

          {p.statementBalance != null && (
            <div className={`mb-4 rounded-xl px-4 py-3 text-[13.5px] flex items-start gap-2 ${p.balanced ? "bg-[#E6F6EC] text-[#14532D]" : "bg-[#FFF1DE] text-[#8A4B14]"}`}>
              {p.balanced ? <CheckCircle2 size={16} className="mt-0.5 flex-shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />}
              <div>
                {p.balanced ? (
                  "All three agree. The trust account is reconciled for this statement."
                ) : (
                  <>
                    The three balances don&apos;t agree yet.
                    {p.adjustedBank != null && Math.abs(p.adjustedBank - p.registerBalance) >= 0.005 && <> Bank vs register: off by {money(p.adjustedBank - p.registerBalance)} (check what cleared, and look for entries not recorded).</>}
                    {p.unlinked !== 0 && <> {money(p.unlinked)} on the register isn&apos;t on any client ledger (link those entries to a matter in Trust ledger).</>}
                    {p.negative > 0 && <> {p.negative} client ledger{p.negative === 1 ? " is" : "s are"} below zero.</>}
                  </>
                )}
              </div>
            </div>
          )}

          {!p.locked && (
            <div className={`${framedPanel} mb-5`}>
              <div className="px-4 pt-3 pb-1 text-[13.5px] font-semibold">Not yet on a bank statement ({p.open.length})</div>
              <p className="px-4 text-[12.5px] text-muted mb-2">Tick each deposit and check that shows on this statement.</p>
              <Lines lines={p.open} label={label} ticked={false} disabled={!!busy} onTick={(ids) => post({ action: "clear", ids, on: periodEnd }, "clear")} />
              {p.cleared.length > 0 && (
                <>
                  <div className="px-4 pt-3 pb-1 text-[13.5px] font-semibold">Cleared on this statement ({p.cleared.length})</div>
                  <Lines lines={p.cleared} label={label} ticked disabled={!!busy} onTick={(ids) => post({ action: "clear", ids, on: null }, "clear")} />
                </>
              )}
            </div>
          )}

          <div className={`${framedPanel} mb-5`}>
            <div className="px-4 pt-3 pb-2 text-[13.5px] font-semibold">Client ledger balances on {shortDate(p.periodEnd)}</div>
            {p.clients.length === 0 ? (
              <div className="px-4 pb-4 text-[13px] text-muted">No client money held on that date.</div>
            ) : (
              <table className="w-full text-[13px]">
                <tbody>
                  {p.clients.map((c) => (
                    <tr key={c.matterId} className="border-t border-[#EBEAE7]">
                      <td className="px-4 py-2">{label(c.matterId)}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${c.balance < -0.004 ? "text-[#9F1D1D] font-semibold" : ""}`}>{money(c.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {!p.locked && (
            <div className="mb-8">
              <label className="block text-[12.5px] text-muted mb-1">Notes (required if the balances don&apos;t agree)</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full max-w-[640px] bg-white border border-line rounded-lg px-3 py-2 text-[13.5px]" />
              <div className="mt-2">
                <button
                  onClick={async () => {
                    if (await post({ action: "save", periodEnd, statementBalance: Number(statement), notes }, "save")) {
                      setSaved(`Reconciliation for ${shortDate(periodEnd)} saved.`);
                      setNotes("");
                    }
                  }}
                  disabled={!!busy || p.statementBalance == null || (!p.balanced && !notes.trim())}
                  className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50"
                >
                  {busy === "save" && <Loader2 size={14} className="animate-spin" />} Sign off &amp; save reconciliation
                </button>
                <p className="text-[12px] text-muted mt-1">Only the managing attorney (owner or admin) can sign off. Entries it covers are then locked.</p>
              </div>
            </div>
          )}
        </>
      ) : null}

      <div className="text-[14px] font-semibold mb-2">Saved reconciliations</div>
      {!data?.history.length ? (
        <div className="text-[13px] text-muted">None yet.</div>
      ) : (
        <div className={`${framedPanel} overflow-x-auto`}>
          <table className="w-full text-[13px] min-w-[720px]">
            <thead>
              <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted bg-[#F3F2F0]">
                <th className="font-medium px-3 py-2">Statement date</th>
                <th className="font-medium px-2 py-2 text-right">Statement</th>
                <th className="font-medium px-2 py-2 text-right">Adjusted bank</th>
                <th className="font-medium px-2 py-2 text-right">Register</th>
                <th className="font-medium px-2 py-2 text-right">Client ledgers</th>
                <th className="font-medium px-2 py-2">Result</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {data.history.map((r, i) => (
                <tr key={r.id} className="border-t border-[#EBEAE7]">
                  <td className="px-3 py-2">{shortDate(r.periodEnd)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(r.statementBalance)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(r.adjustedBank)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(r.registerBalance)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(r.clientLedgersTotal)}</td>
                  <td className="px-2 py-2">{r.balanced ? <span className="text-green-700">Balanced</span> : <span className="text-[#8A4B14]" title={r.notes}>Not balanced · see notes</span>}</td>
                  <td className="px-2 py-2">
                    <div className="flex gap-1.5 justify-end">
                      <button onClick={() => downloadRecon(r, label)} className={smallBtnB}>
                        <Download size={12} /> Download
                      </button>
                      {i === 0 && (
                        <button onClick={() => post({ action: "reopen", id: r.id }, "reopen")} disabled={!!busy} className={smallBtnB} title="Unlock this month to fix it">
                          <RotateCcw size={12} /> Reopen
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Lines({ lines, label, ticked, disabled, onTick }: { lines: ReconLine[]; label: (id: string | null) => string; ticked: boolean; disabled: boolean; onTick: (ids: string[]) => void }) {
  if (!lines.length) return <div className="px-4 pb-3 text-[13px] text-muted">Nothing here.</div>;
  return (
    <table className="w-full text-[13px] mb-2">
      <tbody>
        {lines.map((l) => (
          <tr key={l.id} className="border-t border-[#EBEAE7]">
            <td className="pl-4 pr-2 py-1.5 w-8">
              <input type="checkbox" checked={ticked} disabled={disabled} onChange={() => onTick([l.id])} aria-label={ticked ? "Not on this statement" : "On this statement"} />
            </td>
            <td className="px-2 py-1.5 whitespace-nowrap">{shortDate(l.date)}</td>
            <td className="px-2 py-1.5">{l.kind === "income" ? "Deposit" : l.checkNumber ? `Check #${l.checkNumber}` : l.kind === "transfer" ? "To operating" : "Payment out"}</td>
            <td className="px-2 py-1.5">
              {l.counterparty}
              <span className="block text-[12px] text-muted">{label(l.matterId)}</span>
            </td>
            <td className={`px-4 py-1.5 text-right tabular-nums ${l.kind === "income" ? "text-green-700" : ""}`}>
              {l.kind === "income" ? "+" : "−"}
              {money(l.amount)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function downloadRecon(r: Reconciliation, label: (id: string | null) => string) {
  const csv = toCsv([
    ["Three-way trust reconciliation", r.periodEnd],
    [],
    ["Bank statement balance", r.statementBalance.toFixed(2)],
    ["+ Deposits in transit", r.depositsInTransit.toFixed(2)],
    ["- Outstanding checks", r.outstandingChecks.toFixed(2)],
    ["Adjusted bank balance", r.adjustedBank.toFixed(2)],
    ["Trust register balance", r.registerBalance.toFixed(2)],
    ["Client ledgers total", r.clientLedgersTotal.toFixed(2)],
    ["Result", r.balanced ? "Balanced" : "Not balanced"],
    ["Notes", r.notes],
    ["Saved", r.createdAt],
    [],
    ["Client ledger", "Balance"],
    ...r.clientBalances.map((c) => [label(c.matterId), c.balance.toFixed(2)]),
    [],
    ["Outstanding items", "Date", "Check #", "From / to", "Amount"],
    ...r.outstanding.map((o) => [o.kind === "income" ? "Deposit in transit" : "Outstanding check / payment", o.date, o.checkNumber, o.counterparty, o.amount.toFixed(2)]),
  ]);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `Trust reconciliation ${r.periodEnd}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
