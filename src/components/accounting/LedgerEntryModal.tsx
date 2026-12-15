"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Loader2 } from "lucide-react";
import type { Matter } from "@/components/NewMatterModal";
import { money, todayIso, readJson, type Invoice } from "@/components/invoices/shared";
import { TRUST_IN_METHODS, TRUST_OUT_METHODS, OPERATING_OUT_METHODS } from "@/lib/accounting/ledger";
import { codeLabel, type ActivityCode, type BankAccount, type PaymentType } from "@/lib/accounting/settings";
import PartyInput from "@/components/accounting/PartyInput";

export type EntryType = "trust_deposit" | "trust_disbursement" | "trust_to_operating" | "operating_payment" | "operating_expense";

const TITLES: Record<EntryType, string> = {
  trust_deposit: "Receive money into trust",
  trust_disbursement: "Pay out of trust",
  trust_to_operating: "Move earned fees to operating",
  operating_payment: "Record a payment received",
  operating_expense: "Write a check / record a cost",
};

type Setup = { bankAccounts: BankAccount[]; paymentTypes: PaymentType[]; codes: ActivityCode[] };
type Option = { value: string; kind: string; name: string };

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
  matters?: Matter[]; // shown as a picker when there's no matterId (firm-wide)
  trustBalance?: number | null;
  invoices?: Invoice[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [matter, setMatter] = useState(matterId ?? "");
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState(""); // a payment type id, or a built-in method key
  const [counterparty, setCounterparty] = useState("");
  const [checkNumber, setCheckNumber] = useState("");
  const [description, setDescription] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [reimbursable, setReimbursable] = useState(true);
  const [bankId, setBankId] = useState("");
  const [opBankId, setOpBankId] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [picked, setPicked] = useState<{ invoices: Invoice[]; balance: number | null } | null>(null); // firm-wide: the picked matter's
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const trustSide = type.startsWith("trust_");
  const bankKind = trustSide ? "trust" : "operating";

  // The firm's bank accounts, payment types and codes (AI Accountant → Settings).
  useEffect(() => {
    let live = true;
    fetch("/api/accounting-settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Setup | null) => {
        if (!live || !d) return;
        setSetup(d);
        const def = (k: string) => d.bankAccounts.find((a) => a.kind === k && a.active && a.isDefault) ?? d.bankAccounts.find((a) => a.kind === k && a.active);
        const b = def(bankKind);
        if (b) {
          setBankId(b.id);
          if (b.nextCheckNumber && (type === "trust_disbursement" || type === "operating_expense")) setCheckNumber(String(b.nextCheckNumber));
        }
        const op = def("operating");
        if (op) setOpBankId(op.id);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [bankKind, type]);

  // Firm-wide (no matter given): the picked matter's open invoices and trust balance.
  useEffect(() => {
    if (matterId || !matter || !(type === "trust_to_operating" || type === "trust_disbursement")) return;
    let live = true;
    fetch(`/api/matters/${matter}/accounting`)
      .then(readJson)
      .then((d: { invoices: Invoice[]; trust: { balance: number } }) => live && setPicked({ invoices: d.invoices, balance: d.trust.balance }))
      .catch(() => live && setPicked(null));
    return () => {
      live = false;
    };
  }, [matter, matterId, type]);

  const balance = matterId ? trustBalance ?? null : picked?.balance ?? null;
  const open = useMemo(() => (matterId ? invoices : picked?.invoices ?? []).filter((i) => i.status === "unpaid" || i.status === "partial"), [matterId, invoices, picked]);
  function pickInvoice(id: string) {
    setInvoiceId(id);
    const inv = open.find((i) => i.id === id);
    if (inv) setAmount(String(Math.round(Math.min(inv.total - inv.amountPaid, balance ?? Infinity) * 100) / 100));
  }

  // How the money moves: the firm's payment types that fit, else the built-in list.
  const options: Option[] = useMemo(() => {
    const list = type === "trust_deposit" || type === "operating_payment" ? TRUST_IN_METHODS : type === "trust_disbursement" ? TRUST_OUT_METHODS : OPERATING_OUT_METHODS;
    const allowed = list.map(([k]) => k);
    const fromTypes = (setup?.paymentTypes ?? []).filter((p) => p.active && allowed.includes(p.kind)).map((p) => ({ value: p.id, kind: p.kind, name: p.name }));
    if (fromTypes.length) {
      // Paying out of trust by check: the Trust Check type first.
      if (type === "trust_disbursement") fromTypes.sort((a, b) => Number(/trust/i.test(b.name)) - Number(/trust/i.test(a.name)));
      if (type === "operating_expense") fromTypes.sort((a, b) => Number(/business/i.test(b.name)) - Number(/business/i.test(a.name)));
      return fromTypes;
    }
    return list.map(([k, l]) => ({ value: k, kind: k, name: l }));
  }, [setup, type]);
  const chosen = options.find((o) => o.value === method) ?? options[0] ?? null;
  const kind = chosen?.kind ?? "check";

  const banks = (setup?.bankAccounts ?? []).filter((a) => a.kind === bankKind && a.active);
  const opBanks = (setup?.bankAccounts ?? []).filter((a) => a.kind === "operating" && a.active);
  const expenseCodes = (setup?.codes ?? []).filter((c) => c.kind === "expense" && c.active);

  const outOfTrust = type === "trust_disbursement" || type === "trust_to_operating";
  const showParty = type !== "trust_to_operating";
  const showMethod = type !== "trust_to_operating";
  const ownCheck = (type === "trust_disbursement" || type === "operating_expense") && kind === "check";
  const theirCheck = (type === "trust_deposit" || type === "operating_payment") && (kind === "check" || kind === "cashiers_check");
  const over = outOfTrust && balance != null && Number(amount) > balance + 0.001;

  // The last check written from the chosen account (shown under Check #). With no
  // next number saved for the account, the next one is suggested from it.
  const [last, setLast] = useState<{ for: string; check: { number: string; date: string; payee: string; amount: number; voided: boolean } | null } | null>(null);
  const lastKey = `${bankKind}:${bankId}`;
  useEffect(() => {
    if (!ownCheck || !setup) return;
    let live = true;
    fetch(`/api/ledger/last-check?account=${bankKind}${bankId ? `&bankAccountId=${bankId}` : ""}`)
      .then((r) => (r.ok ? r.json() : { last: null }))
      .then((d: { last: NonNullable<typeof last>["check"] }) => {
        if (!live) return;
        setLast({ for: lastKey, check: d.last });
        const acct = banks.find((a) => a.id === bankId);
        if (d.last && !acct?.nextCheckNumber && /^\d+$/.test(d.last.number)) setCheckNumber((c) => c || String(Number(d.last!.number) + 1));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- banks is derived from setup
  }, [ownCheck, setup, bankKind, bankId, lastKey]);
  const lastShown = last?.for === lastKey ? last : null;

  function pickBank(id: string) {
    setBankId(id);
    const b = banks.find((a) => a.id === id);
    if (b?.nextCheckNumber && ownCheck) setCheckNumber(String(b.nextCheckNumber));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await fetch("/api/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          matterId: matter,
          date,
          amount: Number(amount),
          method: kind,
          methodName: chosen && chosen.value !== chosen.kind ? chosen.name : undefined,
          counterparty,
          checkNumber,
          description,
          invoiceId: invoiceId || undefined,
          reimbursable,
          bankAccountId: bankId || undefined,
          operatingAccountId: opBankId || undefined,
        }),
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
  const bankLabel = (a: BankAccount) => `${a.name}${a.bankName ? ` · ${a.bankName}` : ""}${a.accountLast4 ? ` ··${a.accountLast4}` : ""}`;
  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center px-4" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-2xl w-full max-w-[500px] xl:max-w-[560px] max-h-[calc(100dvh-2rem)] overflow-y-auto" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={TITLES[type]}>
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
              <select
                value={matter}
                onChange={(e) => {
                  setMatter(e.target.value);
                  setPicked(null);
                  setInvoiceId("");
                }}
                className={input}
              >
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
          {setup && (
            <div>
              <label className={label}>
                {type === "trust_deposit" ? "Into trust account" : type === "operating_payment" ? "Into operating account" : trustSide ? "From trust account" : "From operating account"}
              </label>
              {banks.length ? (
                <select value={bankId} onChange={(e) => pickBank(e.target.value)} className={input}>
                  {banks.map((a) => (
                    <option key={a.id} value={a.id}>
                      {bankLabel(a)}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-[12.5px] text-muted bg-card-alt rounded-xl px-3 py-2">
                  No {bankKind} account is set up yet. Add the firm&apos;s accounts in AI Accountant → Settings → Bank accounts, so each entry says which account it went through.
                </div>
              )}
            </div>
          )}
          {type === "trust_to_operating" && opBanks.length > 1 && (
            <div>
              <label className={label}>Into operating account</label>
              <select value={opBankId} onChange={(e) => setOpBankId(e.target.value)} className={input}>
                {opBanks.map((a) => (
                  <option key={a.id} value={a.id}>
                    {bankLabel(a)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {outOfTrust && balance != null && (
            <div className="rounded-xl bg-card-alt px-3 py-2 text-[13px]">
              Held in trust for this matter: <b>{money(balance)}</b>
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
          {type === "operating_expense" && expenseCodes.length > 0 && (
            <div>
              <label className={label}>Expense code (optional)</label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const c = expenseCodes.find((x) => x.id === e.target.value);
                  if (!c) return;
                  setDescription(codeLabel(c));
                  if (c.amount) setAmount(String(c.amount));
                }}
                className={input}
              >
                <option value="">Pick a code…</option>
                {expenseCodes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {codeLabel(c)}
                    {c.amount ? ` · ${money(c.amount)}` : ""}
                  </option>
                ))}
              </select>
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
              <PartyInput matterId={matter || null} value={counterparty} onChange={setCounterparty} className={input} placeholder={type === "trust_deposit" || type === "operating_payment" ? "Who it came from" : "Name on the check"} />
            </div>
          )}
          {showMethod && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label}>{type === "trust_deposit" || type === "operating_payment" ? "Received by" : "Paid by"}</label>
                <select value={chosen?.value ?? ""} onChange={(e) => setMethod(e.target.value)} className={input}>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              {(ownCheck || theirCheck) && (
                <div>
                  <label className={label}>{ownCheck ? (type === "trust_disbursement" ? "Trust check #" : "Check #") : "Their check # (optional)"}</label>
                  <input value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} className={input} placeholder="1001" />
                  {ownCheck && lastShown && (
                    <div className="text-[12px] text-muted mt-1">
                      {lastShown.check
                        ? `Last check written from this account: #${lastShown.check.number}${lastShown.check.voided ? " (voided)" : ""}, ${new Date(`${lastShown.check.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}${lastShown.check.payee ? `, to ${lastShown.check.payee}` : ""} (${money(lastShown.check.amount)})`
                        : "No checks written from this account in LawPower yet."}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <div>
            <label className={label}>{trustSide ? "Purpose / memo" : "Description"}</label>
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
        <div className="sticky bottom-0 z-10 bg-white flex justify-end gap-2 px-6 py-4 border-t border-line">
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
