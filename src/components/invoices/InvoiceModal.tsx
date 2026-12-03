"use client";

import { useEffect, useRef, useState } from "react";
import { X, Loader2, Plus, Trash2, ChevronDown, ChevronRight } from "lucide-react";
import type { Matter } from "@/components/NewMatterModal";
import { type Invoice, type InvoiceLine, money, todayIso, addDays, readJson } from "@/components/invoices/shared";
import FlatFeePicker from "@/components/billing/FlatFeePicker";
import { codeLabel, type ActivityCode } from "@/lib/accounting/settings";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";

// New invoice, laid out like LEAP's: the matter, Invoice To and Memo on the
// left; Invoice No. (Auto), dates, Staff Assigned To and Status in the middle;
// the balance on the right; then the lines in two groups, Professional Fees
// (time and fees) and Disbursements (costs).

type Draft = {
  matter: { id: string; title: string; number: string | null; assignedTo: string | null };
  lines: InvoiceLine[];
  billTo: string;
  memo: string;
  trustBalance: number;
  nextNumber: string | null;
};
type Stage = "draft" | "pending" | "issue";

const isFee = (l: InvoiceLine) => l.kind !== "cost";
const lineTotal = (l: InvoiceLine) => Math.round(l.quantity * l.rate * 100) / 100;
const TYPE: Record<InvoiceLine["kind"], string> = { time: "Time", flat: "Fee", other: "Fee", cost: "Expense" };

export default function InvoiceModal({
  matters,
  fixedMatterId,
  onClose,
  onCreated,
  canApprove = true,
}: {
  matters: Matter[];
  fixedMatterId?: string | null;
  onClose: () => void;
  onCreated: (inv: Invoice) => void;
  canApprove?: boolean; // the managing attorney (owner / admin) can approve straight away
}) {
  const { teamMembers } = useWorkspaceData();
  const [matterId, setMatterId] = useState<string>(fixedMatterId ?? "");
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [billTo, setBillTo] = useState("");
  const [memo, setMemo] = useState("");
  const [auto, setAuto] = useState(true);
  const [ownNumber, setOwnNumber] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [stage, setStage] = useState<Stage>("draft");
  const [issueDate, setIssueDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState(addDays(todayIso(), 30));
  const [open, setOpen] = useState({ fees: true, costs: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matter = matters.find((m) => m.id === matterId) ?? null;

  // Due date: the firm's invoice term (AI Accountant → Settings), unless changed here.
  // Also the firm's fee codes and expense codes, to add as lines.
  const dueTouched = useRef(false);
  const [codes, setCodes] = useState<ActivityCode[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/accounting-settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { settings?: { invoiceTermDays?: number }; codes?: ActivityCode[] } | null) => {
        if (!live) return;
        const days = d?.settings?.invoiceTermDays;
        if (typeof days === "number" && !dueTouched.current) setDueDate(addDays(issueDate, days));
        setCodes((d?.codes ?? []).filter((c) => c.active && (c.kind === "fee" || c.kind === "expense")));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [issueDate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  // What to bill for the chosen matter, and the invoice's starting details.
  useEffect(() => {
    if (!matterId) return;
    let live = true;
    fetch(`/api/invoices/draft?matterId=${matterId}`)
      .then(readJson)
      .then((d: Draft) => {
        if (!live) return;
        setDraft(d);
        setLines(d.lines);
        setBillTo(d.billTo ?? "");
        setMemo(d.memo ?? "");
        setOwnNumber(d.nextNumber ?? "");
        setAssignedTo(d.matter.assignedTo ?? "");
        setLoadedFor(matterId);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [matterId]);

  const ready = loadedFor === matterId && !!draft;
  const fees = lines.map((l, i) => [l, i] as const).filter(([l]) => isFee(l));
  const costs = lines.map((l, i) => [l, i] as const).filter(([l]) => !isFee(l));
  const sum = (list: (readonly [InvoiceLine, number])[]) => list.reduce((n, [l]) => n + lineTotal(l), 0);
  const total = Math.round(sum(fees) * 100 + sum(costs) * 100) / 100;
  const options = matters
    .filter((m) => !["Closed", "Not proceeding"].includes(m.status) || m.id === matterId)
    .filter((m) => !q.trim() || `${m.matterNumber ?? ""} ${m.title}`.toLowerCase().includes(q.trim().toLowerCase()))
    .slice(0, 40);

  const setLine = (i: number, patch: Partial<InvoiceLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const addLine = (l: Partial<InvoiceLine> & { kind: InvoiceLine["kind"] }) => {
    setLines((ls) => [...ls, { description: "", quantity: 1, rate: 0, amount: 0, date: issueDate, ...l }]);
    setOpen((o) => (l.kind === "cost" ? { ...o, costs: true } : { ...o, fees: true }));
  };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const d = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matterId,
          issueDate,
          dueDate,
          notes: memo,
          billTo,
          assignedTo: assignedTo || null,
          number: auto ? null : ownNumber,
          lines: lines.map((l) => ({ ...l, amount: lineTotal(l) })),
          stage: stage === "issue" && !canApprove ? "pending" : stage,
        }),
      }).then(readJson);
      onCreated(d.invoice);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = "bg-white border border-line rounded-lg px-2.5 py-1.5 text-[13px] outline-none focus:border-btn-ring disabled:bg-card-alt disabled:text-muted";
  const label = "block text-[12px] text-muted mb-1";
  const cell = `${input} w-full`;

  const group = (key: "fees" | "costs", title: string, rows: (readonly [InvoiceLine, number])[]) => (
    <>
      <tr className="border-t border-line bg-card-alt">
        <td colSpan={8} className="px-2 py-1.5">
          <div className="flex items-center gap-2">
            <button onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))} className="flex items-center gap-1 font-semibold text-[13px]" aria-expanded={open[key]}>
              {open[key] ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {title}
              <span className="text-muted font-normal">({rows.length})</span>
            </button>
            <button
              onClick={() => addLine(key === "fees" ? { kind: "other" } : { kind: "cost", description: "Filing / recording fee" })}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full hover:bg-chip text-[12px] text-muted hover:text-ink"
            >
              <Plus size={11} /> Add
            </button>
            <span className="ml-auto pr-10 tabular-nums font-semibold text-[13px]">{rows.length ? money(sum(rows)) : "—"}</span>
          </div>
        </td>
      </tr>
      {open[key] &&
        rows.map(([l, i]) => (
          <tr key={i} className="border-t border-line align-top">
            <td className="px-2 py-1.5 w-[132px]">
              <input type="date" value={l.date ?? ""} onChange={(e) => setLine(i, { date: e.target.value || null })} className={cell} aria-label="Date" />
            </td>
            <td className="px-2 py-1.5">
              <input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} className={cell} aria-label="Description" placeholder={key === "fees" ? "Legal services" : "e.g. Recording fee"} />
            </td>
            <td className="px-2 py-1.5 w-[70px] text-[12.5px] text-muted pt-3">{TYPE[l.kind]}</td>
            <td className="px-2 py-1.5 w-[54px] text-[12.5px] pt-3">{l.staff ?? ""}</td>
            <td className="px-2 py-1.5 w-[100px]">
              <input type="number" min={0} step="0.01" value={l.rate} onChange={(e) => setLine(i, { rate: Number(e.target.value) })} className={`${cell} text-right`} aria-label="Rate / each" />
            </td>
            <td className="px-2 py-1.5 w-[84px]">
              <input type="number" min={0} step="0.01" value={l.quantity} onChange={(e) => setLine(i, { quantity: Number(e.target.value) })} className={`${cell} text-right`} aria-label="Hours / quantity" />
            </td>
            <td className="px-2 py-1.5 w-[100px] text-right tabular-nums pt-3">{money(lineTotal(l))}</td>
            <td className="px-1 py-1.5 w-[34px]">
              <button onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line" className="w-7 h-7 rounded-full hover:bg-chip flex items-center justify-center text-muted">
                <Trash2 size={13} />
              </button>
            </td>
          </tr>
        ))}
    </>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center px-4 py-6" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-2xl w-full max-w-[1100px] max-h-full overflow-y-auto" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="New invoice">
        <div className="flex items-center justify-between px-6 pt-5 pb-3 sticky top-0 bg-white z-10 border-b border-line">
          <h2 className="text-[17px] font-semibold">New invoice</h2>
          <button onClick={onClose} disabled={busy} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center">
            <X size={16} />
          </button>
        </div>
        <div className="px-6 py-5 text-[13.5px]">
          {!matterId ? (
            <div>
              <div className="font-medium mb-2">Which matter is this invoice for?</div>
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Matter number or name" className={`${input} w-full mb-2`} />
              <div className="border border-line rounded-xl max-h-[320px] overflow-y-auto">
                {options.length === 0 ? (
                  <div className="px-3 py-3 text-muted">No matching matters.</div>
                ) : (
                  options.map((m) => (
                    <button key={m.id} onClick={() => setMatterId(m.id)} className="w-full text-left flex gap-2 px-3 py-2 hover:bg-chip border-b border-line last:border-0">
                      {m.matterNumber && <span className="font-semibold flex-shrink-0">{m.matterNumber}</span>}
                      <span className="truncate text-muted">{m.title}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : !ready && !error ? (
            <div className="text-muted flex items-center gap-2 py-6">
              <Loader2 size={14} className="animate-spin" /> Gathering what to bill…
            </div>
          ) : !ready ? null : (
            <>
              {/* Header, three columns like LEAP. */}
              <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr_0.9fr] gap-6 mb-5">
                <div className="flex flex-col gap-3">
                  <div>
                    <span className={label}>Matter</span>
                    <div className="flex items-center gap-2 flex-wrap">
                      {draft!.matter.number && <span className="bg-chip rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold tracking-wide">{draft!.matter.number}</span>}
                      <span className="truncate">{draft!.matter.title}</span>
                      {!fixedMatterId && (
                        <button onClick={() => setMatterId("")} className="text-[12.5px] underline underline-offset-2 text-muted hover:text-ink">
                          Change
                        </button>
                      )}
                    </div>
                    <div className="text-[12px] text-muted mt-1">
                      {matter?.billingType === "Flat fee" ? "Flat-fee matter: the flat fee is filled in (once per matter)." : "Hourly matter: billable time not billed yet is filled in."}
                    </div>
                  </div>
                  <label>
                    <span className={label}>Invoice to</span>
                    <textarea value={billTo} onChange={(e) => setBillTo(e.target.value)} rows={3} className={`${input} w-full resize-y`} placeholder={"Client name\nStreet\nTown, State ZIP"} />
                  </label>
                  <label>
                    <span className={label}>Memo (printed on the invoice)</span>
                    <textarea value={memo} onChange={(e) => setMemo(e.target.value)} rows={2} className={`${input} w-full resize-y`} />
                  </label>
                </div>

                <div className="flex flex-col gap-3">
                  <div>
                    <span className={label}>Invoice no.</span>
                    <div className="flex items-center gap-3">
                      <input value={auto ? draft!.nextNumber ?? "Next number" : ownNumber} onChange={(e) => setOwnNumber(e.target.value.toUpperCase())} disabled={auto} className={`${input} w-[150px] font-semibold`} aria-label="Invoice number" />
                      <label className="flex items-center gap-1.5 text-[13px]">
                        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto
                      </label>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label>
                      <span className={label}>Date</span>
                      <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className={`${input} w-full`} />
                    </label>
                    <label>
                      <span className={label}>Date due</span>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => {
                          dueTouched.current = true;
                          setDueDate(e.target.value);
                        }}
                        className={`${input} w-full`}
                      />
                    </label>
                  </div>
                  <label>
                    <span className={label}>Staff assigned to</span>
                    <select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className={`${input} w-full`}>
                      <option value="">— Nobody —</option>
                      {teamMembers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.fullName || t.email}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className={label}>Status</span>
                    <select value={stage} onChange={(e) => setStage(e.target.value as Stage)} className={`${input} w-full`}>
                      <option value="draft">Draft – Unapproved</option>
                      <option value="pending">Send for approval</option>
                      {canApprove && <option value="issue">Approved – issue now</option>}
                    </select>
                  </label>
                </div>

                <div className="rounded-xl border border-line p-4 h-fit">
                  <div className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-muted text-right">Balance due</div>
                  <div className="text-[30px] font-semibold text-right tabular-nums text-[#C2410C] leading-tight mb-3">{money(total)}</div>
                  <div className="grid grid-cols-2 gap-y-2 gap-x-3 text-[12.5px] border-t border-line pt-3">
                    <span className="text-muted">Adjustments</span>
                    <span className="text-right tabular-nums">{money(0)}</span>
                    <span className="text-muted">Total paid</span>
                    <span className="text-right tabular-nums">{money(0)}</span>
                    <span className="text-muted">Trust balance</span>
                    <span className={`text-right tabular-nums ${draft!.trustBalance > 0 ? "font-semibold text-[#14532D]" : ""}`}>{money(draft!.trustBalance)}</span>
                  </div>
                  {draft!.trustBalance > 0 && <div className="text-[11.5px] text-muted mt-2">Once issued, it can be paid from trust with Record payment → From trust.</div>}
                </div>
              </div>

              {/* Add lines */}
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted mr-1">Time &amp; fees</span>
                <button onClick={() => addLine({ kind: "other" })} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-chip hover:bg-btn text-[12.5px] font-medium">
                  <Plus size={12} /> Fee line
                </button>
                <button onClick={() => addLine({ kind: "cost", description: "Filing / recording fee" })} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-chip hover:bg-btn text-[12.5px] font-medium">
                  <Plus size={12} /> Disbursement
                </button>
                <FlatFeePicker onPick={(f) => addLine({ kind: "flat", description: f.name, rate: f.price, amount: f.price })} />
                {codes.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const c = codes.find((x) => x.id === e.target.value);
                      if (!c) return;
                      const price = c.amount ?? 0;
                      addLine({ kind: c.kind === "expense" ? "cost" : "flat", description: codeLabel(c), rate: price, amount: price });
                    }}
                    className="px-3 py-1.5 rounded-full bg-chip hover:bg-btn text-[12.5px] font-medium outline-none max-w-[220px]"
                    aria-label="Add a fee or expense code"
                  >
                    <option value="">+ Fee / expense code</option>
                    <optgroup label="Fees">
                      {codes
                        .filter((c) => c.kind === "fee")
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {codeLabel(c)}
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Expenses">
                      {codes
                        .filter((c) => c.kind === "expense")
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {codeLabel(c)}
                          </option>
                        ))}
                    </optgroup>
                  </select>
                )}
              </div>

              <div className="border border-line rounded-xl overflow-x-auto">
                <table className="w-full min-w-[860px]">
                  <thead>
                    <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted">
                      <th className="font-medium px-2 py-2">Date</th>
                      <th className="font-medium px-2 py-2">Description</th>
                      <th className="font-medium px-2 py-2">Type</th>
                      <th className="font-medium px-2 py-2">Staff</th>
                      <th className="font-medium px-2 py-2 text-right">Rate / each</th>
                      <th className="font-medium px-2 py-2 text-right">Hrs / qty</th>
                      <th className="font-medium px-2 py-2 text-right">Amount</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {group("fees", "Professional fees", fees)}
                    {group("costs", "Disbursements", costs)}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line">
                      <td colSpan={6} className="px-2 py-2 text-right font-semibold">Total</td>
                      <td className="px-2 py-2 text-right tabular-nums font-semibold">{money(total)}</td>
                      <td />
                    </tr>
                    <tr className="bg-[#FFF7ED]">
                      <td colSpan={6} className="px-2 py-2 text-right font-semibold text-[#C2410C]">Balance due</td>
                      <td className="px-2 py-2 text-right tabular-nums font-semibold text-[#C2410C]">{money(total)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex items-center justify-end gap-2 mt-5">
                <span className="text-[12.5px] text-muted mr-auto">
                  {stage === "draft" ? "Saved as a draft to finish later." : stage === "pending" || !canApprove ? "The managing attorney approves it before it's issued." : "Approved and issued now."}
                </span>
                <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-full hover:bg-chip font-medium">
                  Cancel
                </button>
                <button onClick={() => void save()} disabled={busy || total <= 0 || (!auto && !ownNumber.trim())} className="bg-dark text-white disabled:opacity-40 px-5 py-2 rounded-full font-medium flex items-center gap-2">
                  {busy && <Loader2 size={14} className="animate-spin" />} Save &amp; close
                </button>
              </div>
            </>
          )}
          {error && <div className="mt-4 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-3">{error}</div>}
        </div>
      </div>
    </div>
  );
}
