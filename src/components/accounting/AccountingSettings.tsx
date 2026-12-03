"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Pencil, Trash2, X, Check, Search } from "lucide-react";
import { money, readJson } from "@/components/invoices/shared";
import { framedPanel, smallBtnB } from "@/lib/ui";
import {
  GL_FIELDS,
  PAYMENT_KINDS,
  codeLabel,
  type AcctSettings,
  type ActivityCode,
  type BankAccount,
  type CodeKind,
  type PaymentType,
} from "@/lib/accounting/settings";

// AI Accountant → Settings, laid out like the firm's old LEAP accounting settings.
// Everyone can look; only the managing attorney (owner / admin) can change.

type Data = { settings: AcctSettings; bankAccounts: BankAccount[]; paymentTypes: PaymentType[]; codes: ActivityCode[]; canEdit: boolean };
type Sec = "general" | "time" | "numbering" | "reports" | "payment" | "timecodes" | "expensecodes" | "operating" | "trust" | "glcodes" | "glgroups";

const NAV: { group: string; items: [Sec, string][] }[] = [
  {
    group: "Accounting",
    items: [
      ["general", "General"],
      ["time", "Time & invoices"],
      ["numbering", "Transaction numbering"],
      ["reports", "Reports"],
      ["payment", "Payment types"],
    ],
  },
  {
    group: "Activity codes",
    items: [
      ["timecodes", "Time & fees"],
      ["expensecodes", "Expense recovery"],
    ],
  },
  {
    group: "Bank accounts",
    items: [
      ["operating", "Operating account"],
      ["trust", "Trust"],
    ],
  },
  {
    group: "General ledger",
    items: [
      ["glcodes", "Account codes"],
      ["glgroups", "Reporting groups (offices)"],
    ],
  },
];

const input = "bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] outline-none focus:border-btn-ring disabled:bg-card-alt disabled:text-muted";

export default function AccountingSettings() {
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<AcctSettings | null>(null);
  const [sec, setSec] = useState<Sec>("general");
  const [error, setError] = useState<{ message: string; setup: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/accounting-settings")
      .then(readJson)
      .then((d: Data) => {
        if (!live) return;
        setData(d);
        setDraft(d.settings);
      })
      .catch((e: Error & { code?: string }) => live && setError({ message: e.message, setup: e.code === "setup_required" }));
    return () => {
      live = false;
    };
  }, []);

  const dirty = !!data && !!draft && JSON.stringify(data.settings) !== JSON.stringify(draft);
  const canEdit = !!data?.canEdit;

  async function call(method: "PATCH" | "POST" | "DELETE", body?: unknown, query = "") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const d = await fetch(`/api/accounting-settings${query}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(readJson);
      return d;
    } catch (e) {
      setError({ message: (e as Error).message, setup: (e as { code?: string }).code === "setup_required" });
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function saveSettings() {
    const d = await call("PATCH", { settings: draft });
    if (d && data) {
      setData({ ...data, settings: d.settings });
      setDraft(d.settings);
      setNotice("Settings saved.");
    }
  }
  async function saveRow(table: "bank" | "payment" | "code", row: Record<string, unknown>) {
    const d = (await call("POST", { table, row })) as Data | null;
    if (d) {
      setData(d);
      setNotice("Saved.");
      return true;
    }
    return false;
  }
  async function deleteRow(table: "bank" | "payment" | "code", id: string) {
    const d = (await call("DELETE", undefined, `?table=${table}&id=${id}`)) as (Data & { deactivated?: boolean }) | null;
    if (d) {
      setData(d);
      setNotice(d.deactivated ? "That account has entries, so it was made inactive instead of deleted." : "Deleted.");
    }
  }

  const set = <K extends keyof AcctSettings>(k: K, v: AcctSettings[K]) => setDraft((s) => (s ? { ...s, [k]: v } : s));

  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">Accounting settings</h1>
      <p className="text-[14px] text-muted mb-6">{canEdit || !data ? "How the firm's books work." : "Only the managing attorney (owner or admin) can change these."}</p>
      {error && <div className={`mb-4 rounded-xl px-4 py-3 text-[13.5px] ${error.setup ? "bg-card-alt" : "bg-[#FDECEC] text-[#9F1D1D]"}`}>{error.message}</div>}
      {notice && <div className="mb-4 rounded-xl bg-[#E6F6EC] text-[#14532D] px-4 py-3 text-[13.5px]">{notice}</div>}
      {!data || !draft ? (
        !error && (
          <div className="text-[13.5px] text-muted flex items-center gap-2 py-4">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        )
      ) : (
        <div className="flex gap-6 items-start">
          <nav className="w-[220px] flex-shrink-0 sticky top-6">
            {NAV.map((g) => (
              <div key={g.group} className="mb-4">
                <div className="px-3 pb-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted">{g.group}</div>
                {g.items.map(([k, l]) => (
                  <button key={k} onClick={() => setSec(k)} className={`w-full text-left px-3 py-1.5 rounded-lg text-[13.5px] ${sec === k ? "bg-white font-medium border border-line" : "hover:bg-card-alt"}`}>
                    {l}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="flex-1 min-w-0">
            <div className={`${framedPanel} p-5`}>
              {sec === "general" ? (
                <Fields>
                  <Field label="Tax basis" hint="How income is reported: cash (when paid) or accrual (when billed).">
                    <select disabled={!canEdit} value={draft.taxBasis} onChange={(e) => set("taxBasis", e.target.value as AcctSettings["taxBasis"])} className={input}>
                      <option value="cash">Cash</option>
                      <option value="accrual">Accrual</option>
                    </select>
                  </Field>
                  <Field label="Lock period date" hint="Nothing can be recorded on or before this date (closed months).">
                    <input disabled={!canEdit} type="date" value={draft.lockDate ?? ""} onChange={(e) => set("lockDate", e.target.value || null)} className={input} />
                  </Field>
                  <Field label="Financial year starts" hint="Month and day.">
                    <input
                      disabled={!canEdit}
                      type="date"
                      value={`2000-${draft.fiscalYearStart}`}
                      onChange={(e) => e.target.value && set("fiscalYearStart", e.target.value.slice(5))}
                      className={input}
                    />
                  </Field>
                  <Toggle disabled={!canEdit} label="Use asterisks on printed trust checks" hint="Fills the amount line (***1,250.00***) so it can't be altered." checked={draft.trustCheckAsterisks} onChange={(v) => set("trustCheckAsterisks", v)} />
                  <Toggle disabled={!canEdit} label="Enforce payment type details" hint="A check number is required when paying by check." checked={draft.enforcePaymentDetails} onChange={(v) => set("enforcePaymentDetails", v)} />
                </Fields>
              ) : sec === "time" ? (
                <Fields>
                  <Field label="Minutes per billing unit" hint="Time entries are rounded up to this. 6 minutes = 0.1 hour.">
                    <select disabled={!canEdit} value={draft.minutesPerUnit} onChange={(e) => set("minutesPerUnit", Number(e.target.value))} className={input}>
                      {[0, 1, 5, 6, 10, 15, 30].map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? "Exact minutes" : `${n} minutes`}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Invoice term (days)" hint="New invoices are due this many days after the invoice date.">
                    <input disabled={!canEdit} type="number" min={0} max={365} value={draft.invoiceTermDays} onChange={(e) => set("invoiceTermDays", Number(e.target.value))} className={`${input} w-[120px]`} />
                  </Field>
                  <Field label="Late fee interest rate (%)" hint="Saved for invoices; not added automatically.">
                    <input disabled={!canEdit} type="number" min={0} max={100} step="0.01" value={draft.lateFeeRate} onChange={(e) => set("lateFeeRate", Number(e.target.value))} className={`${input} w-[120px]`} />
                  </Field>
                </Fields>
              ) : sec === "numbering" ? (
                <Fields>
                  <Field label="Invoice numbers" hint="How new invoices are numbered.">
                    <div className="flex flex-col gap-2 text-[13.5px]">
                      <label className="flex items-center gap-2">
                        <input type="radio" disabled={!canEdit} checked={draft.invoiceNumbering === "yearly"} onChange={() => set("invoiceNumbering", "yearly")} /> INV-{new Date().getFullYear()}-0001, starting over each year
                      </label>
                      <label className="flex items-center gap-2">
                        <input type="radio" disabled={!canEdit} checked={draft.invoiceNumbering === "continue"} onChange={() => set("invoiceNumbering", "continue")} /> Continue from the old system (e.g. LEAP): 5261, 5262…
                      </label>
                    </div>
                  </Field>
                  {draft.invoiceNumbering === "continue" && (
                    <Field label="Next invoice number" hint="Never goes below the highest number already used in LawPower.">
                      <input disabled={!canEdit} type="number" min={1} value={draft.nextInvoiceNumber} onChange={(e) => set("nextInvoiceNumber", Number(e.target.value))} className={`${input} w-[140px]`} />
                    </Field>
                  )}
                </Fields>
              ) : sec === "reports" ? (
                <Fields>
                  {([0, 1, 2] as const).map((i) => (
                    <Field key={i} label={`Aging period (${i + 1})`} hint={i === 0 ? "Used for 'Over … days' on receivables (Financial Summary)." : undefined}>
                      <span className="flex items-center gap-2">
                        <input
                          disabled={!canEdit}
                          type="number"
                          min={1}
                          value={draft.aging[i]}
                          onChange={(e) => {
                            const a = [...draft.aging] as [number, number, number];
                            a[i] = Number(e.target.value);
                            set("aging", a);
                          }}
                          className={`${input} w-[100px]`}
                        />
                        <span className="text-[13px] text-muted">days</span>
                      </span>
                    </Field>
                  ))}
                </Fields>
              ) : sec === "payment" ? (
                <PaymentTypes rows={data.paymentTypes} canEdit={canEdit} busy={busy} onSave={(r) => saveRow("payment", r)} onDelete={(id) => deleteRow("payment", id)} />
              ) : sec === "timecodes" ? (
                <Codes kinds={["time", "fee"]} rows={data.codes} canEdit={canEdit} busy={busy} onSave={(r) => saveRow("code", r)} onDelete={(id) => deleteRow("code", id)} />
              ) : sec === "expensecodes" ? (
                <Codes kinds={["expense"]} rows={data.codes} canEdit={canEdit} busy={busy} onSave={(r) => saveRow("code", r)} onDelete={(id) => deleteRow("code", id)} />
              ) : sec === "operating" || sec === "trust" ? (
                <Banks kind={sec} rows={data.bankAccounts} canEdit={canEdit} busy={busy} onSave={(r) => saveRow("bank", r)} onDelete={(id) => deleteRow("bank", id)} />
              ) : sec === "glcodes" ? (
                <div>
                  <p className="text-[13px] text-muted mb-4">The QuickBooks account each kind of entry is posted to when the general ledger is exported.</p>
                  {GL_FIELDS.map((g) => (
                    <div key={g.group} className="mb-5">
                      <div className="text-[13px] font-semibold mb-2">{g.group}</div>
                      <Fields>
                        {g.items.map(([k, l]) => (
                          <Field key={k} label={l}>
                            <input disabled={!canEdit} value={draft.glCodes[k]} onChange={(e) => set("glCodes", { ...draft.glCodes, [k]: e.target.value })} className={`${input} w-[280px]`} />
                          </Field>
                        ))}
                      </Fields>
                    </div>
                  ))}
                </div>
              ) : (
                <Offices rows={draft.offices} canEdit={canEdit} onChange={(v) => set("offices", v)} />
              )}
            </div>
            {["general", "time", "numbering", "reports", "glcodes", "glgroups"].includes(sec) && canEdit && (
              <div className="flex justify-end gap-2 mt-4">
                {dirty && (
                  <button onClick={() => setDraft(data.settings)} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
                    Undo changes
                  </button>
                )}
                <button onClick={saveSettings} disabled={busy || !dirty} className="bg-dark text-white px-5 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-40">
                  {busy && <Loader2 size={14} className="animate-spin" />} Save
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Fields({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col divide-y divide-[#EBEAE7]">{children}</div>;
}
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-6 py-3 flex-wrap">
      <div className="w-[280px] flex-shrink-0">
        <div className="text-[13.5px]">{label}</div>
        {hint && <div className="text-[12px] text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      <input type="checkbox" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4" />
    </Field>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-[480px] p-6 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
const lbl = "block text-[12.5px] text-muted mb-1 mt-3";
function ModalButtons({ busy, onCancel, onSave, disabled }: { busy: boolean; onCancel: () => void; onSave: () => void; disabled?: boolean }) {
  return (
    <div className="flex justify-end gap-2 mt-5">
      <button onClick={onCancel} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
        Cancel
      </button>
      <button onClick={onSave} disabled={busy || disabled} className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50">
        {busy && <Loader2 size={14} className="animate-spin" />} Save
      </button>
    </div>
  );
}
function RowActions({ canEdit, onEdit, onDelete, busy }: { canEdit: boolean; onEdit: () => void; onDelete: () => void; busy: boolean }) {
  if (!canEdit) return null;
  return (
    <span className="flex gap-1 justify-end">
      <button onClick={onEdit} title="Edit" className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-card-alt">
        <Pencil size={13} />
      </button>
      <button onClick={onDelete} disabled={busy} title="Delete" className="p-1.5 rounded-md text-muted hover:text-[#9F1D1D] hover:bg-card-alt">
        <Trash2 size={13} />
      </button>
    </span>
  );
}

function PaymentTypes({ rows, canEdit, busy, onSave, onDelete }: { rows: PaymentType[]; canEdit: boolean; busy: boolean; onSave: (r: Record<string, unknown>) => Promise<boolean>; onDelete: (id: string) => void }) {
  const [edit, setEdit] = useState<Partial<PaymentType> | null>(null);
  const kindLabel = (k: string) => PAYMENT_KINDS.find(([x]) => x === k)?.[1] ?? k;
  return (
    <div>
      <div className="flex items-center mb-3">
        <p className="text-[13px] text-muted flex-1">The ways money is received and paid. They appear under &quot;Received by&quot; and &quot;Paid by&quot; when recording entries.</p>
        {canEdit && (
          <button onClick={() => setEdit({ name: "", kind: "check", active: true })} className={smallBtnB}>
            <Plus size={13} /> New payment type
          </button>
        )}
      </div>
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
            <th className="font-medium py-2">Name</th>
            <th className="font-medium py-2">Type</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={`border-b border-[#EBEAE7] ${r.active ? "" : "text-muted"}`}>
              <td className="py-2">
                {r.name}
                {!r.active && " (not used)"}
              </td>
              <td className="py-2">
                <span className="text-[11.5px] font-medium uppercase bg-card-alt rounded-full px-2.5 py-1">{kindLabel(r.kind)}</span>
              </td>
              <td className="py-2">
                <RowActions canEdit={canEdit} busy={busy} onEdit={() => setEdit(r)} onDelete={() => onDelete(r.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit && (
        <Modal title={edit.id ? "Edit payment type" : "New payment type"} onClose={() => setEdit(null)}>
          <label className={lbl}>Name</label>
          <input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={`${input} w-full`} placeholder="e.g. Certified Check" autoFocus />
          <label className={lbl}>Type</label>
          <select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as PaymentType["kind"] })} className={`${input} w-full`}>
            {PAYMENT_KINDS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-[13px] mt-3">
            <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> In use
          </label>
          <ModalButtons busy={busy} onCancel={() => setEdit(null)} onSave={async () => (await onSave(edit)) && setEdit(null)} disabled={!edit.name?.trim()} />
        </Modal>
      )}
    </div>
  );
}

function Codes({ kinds, rows, canEdit, busy, onSave, onDelete }: { kinds: CodeKind[]; rows: ActivityCode[]; canEdit: boolean; busy: boolean; onSave: (r: Record<string, unknown>) => Promise<boolean>; onDelete: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Partial<ActivityCode> | null>(null);
  const expense = kinds.includes("expense");
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => kinds.includes(r.kind) && words.every((w) => `${r.code} ${r.description}`.toLowerCase().includes(w)));
  }, [rows, kinds, q]);
  return (
    <div>
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <div className="relative flex-1 min-w-[220px] max-w-[360px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search codes" className={`${input} pl-8 w-full`} />
        </div>
        <span className="text-[12.5px] text-muted flex-1">
          {expense ? "Picked when recording a cost for a client; the amount fills in." : "Time codes are picked on time entries. Fee codes are the firm's flat fees."}
        </span>
        {canEdit && (
          <button onClick={() => setEdit({ kind: kinds[0], code: "", description: "", amount: null, groupOnInvoice: false, active: true })} className={smallBtnB}>
            <Plus size={13} /> New {expense ? "expense recovery" : "activity"} code
          </button>
        )}
      </div>
      <div className="max-h-[60vh] overflow-y-auto">
        <table className="w-full text-[13.5px]">
          <thead className="sticky top-0 bg-white">
            <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
              {!expense && <th className="font-medium py-2 w-[80px]">Type</th>}
              <th className="font-medium py-2">Code · description</th>
              {expense && <th className="font-medium py-2 text-center">Group on invoice</th>}
              {expense && <th className="font-medium py-2 text-right">Amount each</th>}
              <th className="py-2 w-[70px]" />
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className={`border-b border-[#EBEAE7] ${r.active ? "" : "text-muted"}`}>
                {!expense && (
                  <td className="py-2">
                    <span className={`text-[11px] font-semibold uppercase rounded-md px-2 py-0.5 ${r.kind === "fee" ? "bg-[#E0F2FE] text-[#0369A1]" : "bg-card-alt"}`}>{r.kind}</span>
                  </td>
                )}
                <td className="py-2">
                  <span className="font-medium text-[#1D4ED8]">{r.code}</span>
                  {r.description && <span className="block text-muted text-[12.5px]">{r.description}</span>}
                </td>
                {expense && <td className="py-2 text-center">{r.groupOnInvoice ? <Check size={14} className="inline text-green-600" /> : ""}</td>}
                {expense && <td className="py-2 text-right tabular-nums">{r.amount ? money(r.amount) : "—"}</td>}
                <td className="py-2">
                  <RowActions canEdit={canEdit} busy={busy} onEdit={() => setEdit(r)} onDelete={() => onDelete(r.id)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <div className="py-8 text-center text-[13px] text-muted">No codes{q ? " match" : " yet"}.</div>}
      </div>
      {edit && (
        <Modal title={edit.id ? `Edit ${codeLabel({ code: edit.code ?? "", description: "" })}` : "New code"} onClose={() => setEdit(null)}>
          {!expense && (
            <>
              <label className={lbl}>Type</label>
              <select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as CodeKind })} className={`${input} w-full`}>
                <option value="time">Time</option>
                <option value="fee">Fee (flat fee)</option>
              </select>
            </>
          )}
          <label className={lbl}>Code</label>
          <input value={edit.code ?? ""} onChange={(e) => setEdit({ ...edit, code: e.target.value })} className={`${input} w-full`} placeholder={expense ? "e.g. E112" : "e.g. A103"} autoFocus />
          <label className={lbl}>Description</label>
          <input value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} className={`${input} w-full`} />
          {(expense || edit.kind === "fee") && (
            <>
              <label className={lbl}>{expense ? "Amount each (optional)" : "Price (optional)"}</label>
              <input type="number" min={0} step="0.01" value={edit.amount ?? ""} onChange={(e) => setEdit({ ...edit, amount: e.target.value === "" ? null : Number(e.target.value) })} className={`${input} w-[160px]`} />
            </>
          )}
          {expense && (
            <label className="flex items-center gap-2 text-[13px] mt-3">
              <input type="checkbox" checked={!!edit.groupOnInvoice} onChange={(e) => setEdit({ ...edit, groupOnInvoice: e.target.checked })} /> Group on invoice (one line for all of these)
            </label>
          )}
          <label className="flex items-center gap-2 text-[13px] mt-2">
            <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> In use
          </label>
          <ModalButtons busy={busy} onCancel={() => setEdit(null)} onSave={async () => (await onSave(edit)) && setEdit(null)} disabled={!edit.code?.trim()} />
        </Modal>
      )}
    </div>
  );
}

type BankDraft = Partial<BankAccount> & { routingNumber?: string; accountNumber?: string };
function Banks({ kind, rows, canEdit, busy, onSave, onDelete }: { kind: "operating" | "trust"; rows: BankAccount[]; canEdit: boolean; busy: boolean; onSave: (r: Record<string, unknown>) => Promise<boolean>; onDelete: (id: string) => void }) {
  const [edit, setEdit] = useState<BankDraft | null>(null);
  const list = rows.filter((r) => r.kind === kind);
  return (
    <div>
      <div className="flex items-center mb-3 gap-3">
        <p className="text-[13px] text-muted flex-1">
          {kind === "trust"
            ? "The firm's attorney trust (IOLTA) accounts. Each trust entry records which one it went through."
            : "The firm's operating (attorney business) accounts. Payments and checks record which one they went through."}{" "}
          Account numbers are stored for printing checks and only shown as the last four digits.
        </p>
        {canEdit && (
          <button onClick={() => setEdit({ kind, name: "", bankName: "", accountTitle: "", isDefault: !list.length, active: true, nextCheckNumber: null })} className={smallBtnB}>
            <Plus size={13} /> New account
          </button>
        )}
      </div>
      {!list.length ? (
        <div className="py-8 text-center text-[13px] text-muted">No {kind} accounts yet. Add one so entries record which account they went through.</div>
      ) : (
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
              <th className="font-medium py-2">Name</th>
              <th className="font-medium py-2">Bank</th>
              <th className="font-medium py-2">Account details</th>
              <th className="font-medium py-2">Next check #</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className={`border-b border-[#EBEAE7] align-top ${r.active ? "" : "text-muted"}`}>
                <td className="py-2">
                  <span className="font-medium">{r.name}</span>
                  {r.isDefault && <span className="ml-2 text-[11px] font-medium bg-[#E6F6EC] text-[#14532D] rounded-full px-2 py-0.5">Default</span>}
                  {!r.active && <span className="ml-2 text-[11px]">(inactive)</span>}
                </td>
                <td className="py-2">{r.bankName}</td>
                <td className="py-2">
                  <span className="block">{r.accountTitle}</span>
                  <span className="block text-[12.5px] text-muted">{r.hasNumbers ? `Routing ··${r.routingLast4} · Account ··${r.accountLast4}` : "No account numbers yet"}</span>
                </td>
                <td className="py-2 tabular-nums">{r.nextCheckNumber ?? "—"}</td>
                <td className="py-2">
                  <RowActions canEdit={canEdit} busy={busy} onEdit={() => setEdit({ ...r })} onDelete={() => onDelete(r.id)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && (
        <Modal title={edit.id ? `Edit ${edit.name}` : `New ${kind} account`} onClose={() => setEdit(null)}>
          <label className={lbl}>Name</label>
          <input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={`${input} w-full`} placeholder={kind === "trust" ? "e.g. Default Trust Account" : "e.g. PNC Operating"} autoFocus />
          <label className={lbl}>Bank</label>
          <input value={edit.bankName ?? ""} onChange={(e) => setEdit({ ...edit, bankName: e.target.value })} className={`${input} w-full`} placeholder="e.g. Santander Bank, N.A." />
          <label className={lbl}>Name on the account (printed on checks)</label>
          <input
            value={edit.accountTitle ?? ""}
            onChange={(e) => setEdit({ ...edit, accountTitle: e.target.value })}
            className={`${input} w-full`}
            placeholder={kind === "trust" ? "The Law Office of … Attorney Trust Account" : "The Law Office of … Attorney Business Account"}
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lbl}>Routing number</label>
              <input value={edit.routingNumber ?? ""} onChange={(e) => setEdit({ ...edit, routingNumber: e.target.value })} className={`${input} w-full`} placeholder={edit.routingLast4 ? `··${edit.routingLast4} (leave blank to keep)` : "9 digits"} inputMode="numeric" autoComplete="off" />
            </div>
            <div>
              <label className={lbl}>Account number</label>
              <input value={edit.accountNumber ?? ""} onChange={(e) => setEdit({ ...edit, accountNumber: e.target.value })} className={`${input} w-full`} placeholder={edit.accountLast4 ? `··${edit.accountLast4} (leave blank to keep)` : ""} inputMode="numeric" autoComplete="off" />
            </div>
          </div>
          <label className={lbl}>Next check number</label>
          <input type="number" min={1} value={edit.nextCheckNumber ?? ""} onChange={(e) => setEdit({ ...edit, nextCheckNumber: e.target.value === "" ? null : Number(e.target.value) })} className={`${input} w-[160px]`} placeholder="e.g. 1001" />
          <label className="flex items-center gap-2 text-[13px] mt-3">
            <input type="checkbox" checked={!!edit.isDefault} onChange={(e) => setEdit({ ...edit, isDefault: e.target.checked })} /> Default {kind} account (picked first)
          </label>
          <label className="flex items-center gap-2 text-[13px] mt-2">
            <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> In use
          </label>
          <ModalButtons busy={busy} onCancel={() => setEdit(null)} onSave={async () => (await onSave(edit)) && setEdit(null)} disabled={!edit.name?.trim()} />
        </Modal>
      )}
    </div>
  );
}

function Offices({ rows, canEdit, onChange }: { rows: AcctSettings["offices"]; canEdit: boolean; onChange: (v: AcctSettings["offices"]) => void }) {
  const upd = (i: number, k: keyof AcctSettings["offices"][number], v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div>
      <p className="text-[13px] text-muted mb-3">The firm&apos;s offices, sent to QuickBooks as tracking categories so income can be reported by office.</p>
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
            <th className="font-medium py-2">Name</th>
            <th className="font-medium py-2">Full name</th>
            <th className="font-medium py-2">Tracking category / option</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-[#EBEAE7]">
              <td className="py-2 pr-2">
                <input disabled={!canEdit} value={r.name} onChange={(e) => upd(i, "name", e.target.value)} className={`${input} w-full`} />
              </td>
              <td className="py-2 pr-2">
                <input disabled={!canEdit} value={r.fullName} onChange={(e) => upd(i, "fullName", e.target.value)} className={`${input} w-full`} />
              </td>
              <td className="py-2 pr-2">
                <input disabled={!canEdit} value={r.tracking} onChange={(e) => upd(i, "tracking", e.target.value)} className={`${input} w-full`} />
              </td>
              <td className="py-2 text-right">
                {canEdit && (
                  <button onClick={() => onChange(rows.filter((_, j) => j !== i))} title="Remove" className="p-1.5 rounded-md text-muted hover:text-[#9F1D1D] hover:bg-card-alt">
                    <Trash2 size={13} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {canEdit && (
        <button onClick={() => onChange([...rows, { name: "", fullName: "", tracking: "" }])} className={`${smallBtnB} mt-3`}>
          <Plus size={13} /> New reporting group
        </button>
      )}
    </div>
  );
}
