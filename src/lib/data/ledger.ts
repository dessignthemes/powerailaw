import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { listInvoices, recordPayment, roleOf, InvoiceError } from "@/lib/data/invoices";
import { getSettings, bankFor, bumpCheckNumber } from "@/lib/data/acctSettings";
import {
  counts,
  signed,
  round2,
  same,
  withRunning,
  TRUST_IN_METHODS,
  TRUST_OUT_METHODS,
  OPERATING_OUT_METHODS,
  methodLabel,
  type LedgerAccount,
  type LedgerEntry,
  type ReconLine,
  type ReconPreview,
  type Reconciliation,
} from "@/lib/accounting/ledger";

// Matter accounting and the NJ trust (IOLTA) triple ledger. Errors are
// InvoiceErrors so the invoice routes' helpers (who / fail) handle them.

const db = () => createAdminClient();
const MIGRATION = "0082_trust_ledger.sql";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/i;

const setup = () => new InvoiceError(`Accounting needs a database update. Run supabase/migrations/${MIGRATION} in the Supabase SQL editor, then refresh.`, 503, "setup_required");
function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    const e = r.error;
    if (e.code === "42703" || e.code === "PGRST204" || e.code === "42P01" || e.code === "PGRST205" || /check_number|cleared_on|voided_|reconciliation|trust_reconciliations/.test(e.message ?? ""))
      throw setup();
    throw e;
  }
  return r.data;
}

const COLS =
  "id, account, kind, txn_date, description, counterparty, amount, payment_method, check_number, category, matter_id, client_id, invoice_id, cleared_on, voided_at, void_reason, reconciliation_id, status, source, created_at";
const COLS_BANK = `${COLS}, bank_account_id`; // after migration 0083
type Row = {
  id: string;
  account: string;
  kind: LedgerEntry["kind"];
  txn_date: string;
  description: string;
  counterparty: string;
  amount: number | string;
  payment_method: string;
  check_number: string | null;
  category: string;
  matter_id: string | null;
  client_id: string | null;
  invoice_id: string | null;
  bank_account_id?: string | null;
  cleared_on: string | null;
  voided_at: string | null;
  void_reason: string | null;
  reconciliation_id: string | null;
  status: string;
  source: string;
  created_at: string;
};
const toEntry = (r: Row): LedgerEntry => ({
  id: r.id,
  account: r.account === "trust" ? "trust" : "operating",
  kind: r.kind,
  date: r.txn_date,
  description: r.description ?? "",
  counterparty: r.counterparty ?? "",
  amount: Number(r.amount) || 0,
  method: r.payment_method ?? "",
  checkNumber: r.check_number || null,
  category: r.category,
  matterId: r.matter_id,
  clientId: r.client_id,
  invoiceId: r.invoice_id,
  bankAccountId: r.bank_account_id ?? null,
  clearedOn: r.cleared_on,
  voidedAt: r.voided_at,
  voidReason: r.void_reason ?? "",
  reconciled: !!r.reconciliation_id,
  excluded: r.status === "excluded" && !r.voided_at,
  source: r.source,
  createdAt: r.created_at,
});

async function entries(orgId: string, account: LedgerAccount, opts: { matterId?: string; to?: string } = {}) {
  const run = (cols: string) => {
    let q = db().from("acct_transactions").select(cols).eq("org_id", orgId);
    q = account === "trust" ? q.eq("account", "trust") : q.neq("account", "trust");
    if (opts.matterId) q = q.eq("matter_id", opts.matterId);
    if (opts.to) q = q.lte("txn_date", opts.to);
    return q.order("txn_date").order("created_at").limit(50000);
  };
  let r = await run(COLS_BANK);
  if (r.error && /bank_account_id/.test(r.error.message ?? "")) r = await run(COLS); // before migration 0083
  return (check(r) as unknown as Row[]).map(toEntry);
}

async function lastReconciled(orgId: string): Promise<string | null> {
  const r = await db().from("trust_reconciliations").select("period_end").eq("org_id", orgId).order("period_end", { ascending: false }).limit(1);
  return ((check(r) as { period_end: string }[])[0]?.period_end as string | undefined) ?? null;
}

async function matterOf(orgId: string, id: string) {
  const { data } = await db().from("matters").select("id, client_id, matter_number, title").eq("org_id", orgId).eq("id", id).maybeSingle();
  if (!data) throw new InvoiceError("That matter wasn't found.", 404);
  return data as { id: string; client_id: string | null; matter_number: string | null; title: string };
}

async function owner(orgId: string, userId: string, what: string) {
  const { canApprove } = await roleOf(orgId, userId);
  if (!canApprove) throw new InvoiceError(`Only the managing attorney (the workspace owner or an admin) can ${what}.`, 403);
}

// ── One matter: everything the Accounting tab shows ─────────────────────────

export async function matterAccounting(orgId: string, matterId: string) {
  await matterOf(orgId, matterId);
  const [trust, operating, invoices, time, settings] = await Promise.all([
    entries(orgId, "trust", { matterId }),
    entries(orgId, "operating", { matterId }),
    listInvoices(orgId, matterId).catch(() => []),
    db().from("time_entries").select("minutes, billable, rate_cents, invoice_id").eq("org_id", orgId).eq("matter_id", matterId).limit(5000),
    getSettings(orgId),
  ]);
  const ledger = withRunning(trust);
  const live = ledger.filter(counts);
  const trustBalance = round2(live.reduce((n, e) => n + signed(e), 0));
  const uncleared = round2(live.filter((e) => e.kind === "income" && !e.clearedOn).reduce((n, e) => n + e.amount, 0));
  const t = (time.data ?? []) as { minutes: number; billable: boolean; rate_cents: number | null; invoice_id: string | null }[];
  const unbilled = t.filter((x) => x.billable && !x.invoice_id);
  const billedTime = t.filter((x) => x.billable && x.invoice_id);
  const value = (xs: typeof t) => round2(xs.reduce((n, x) => n + ((x.minutes / 60) * (x.rate_cents ?? 0)) / 100, 0));
  return {
    trust: { entries: ledger.reverse(), balance: trustBalance, uncleared, available: round2(Math.max(0, trustBalance - uncleared)) },
    operating: { entries: operating.reverse() },
    invoices,
    time: { unbilledMinutes: unbilled.reduce((n, x) => n + x.minutes, 0), unbilledValue: value(unbilled), billedValue: value(billedTime) },
    aging: settings.aging,
  };
}

// ── Recording ───────────────────────────────────────────────────────────────

type Body = Record<string, unknown>;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// type: trust_deposit · trust_disbursement · trust_to_operating · operating_payment · operating_expense
export async function recordEntry(orgId: string, userId: string, b: Body) {
  const type = String(b.type ?? "");
  if (typeof b.matterId !== "string" || !ID.test(b.matterId)) throw new InvoiceError("Pick the matter (every trust entry belongs on a client ledger).");
  const m = await matterOf(orgId, b.matterId);
  const date = typeof b.date === "string" && DATE.test(b.date) ? b.date : null;
  if (!date) throw new InvoiceError("Choose the date.");
  const amount = round2(Number(b.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount >= 1e9) throw new InvoiceError("Enter the amount.");
  const method = str(b.method, 20);
  const counterparty = str(b.counterparty, 200);
  const description = str(b.description, 500);
  const checkNumber = str(b.checkNumber, 20).replace(/^#/, "") || null;
  const methodName = str(b.methodName, 60); // the firm's payment type, e.g. "Personal Check"
  const label = (key: string) => methodName || methodLabel(key);
  const trust = type.startsWith("trust_");

  const settings = await getSettings(orgId);
  if (settings.lockDate && date <= settings.lockDate) throw new InvoiceError(`The books are locked through ${settings.lockDate} (AI Accountant → Settings). Date this entry after that.`);
  const needCheckNo = settings.enforcePaymentDetails;

  if (trust) {
    const last = await lastReconciled(orgId);
    if (last && date <= last) throw new InvoiceError(`The trust account is reconciled through ${last}. Date this entry after that, or reopen that month's reconciliation first.`);
  }

  // Invoice paid from trust: the invoice's own payment flow (moves the money and marks the invoice).
  if (type === "trust_to_operating" && typeof b.invoiceId === "string" && ID.test(b.invoiceId)) {
    await recordPayment(orgId, userId, b.invoiceId, { date, amount, method: "trust", note: description || undefined });
    return;
  }

  const base = { org_id: orgId, matter_id: m.id, client_id: m.client_id, txn_date: date, amount, status: "ready", source: "manual", created_by: userId };
  // Which bank account: the one picked, else the default (none set up yet → left empty).
  const trustBank = trust ? await bankFor(orgId, "trust", b.bankAccountId) : null;
  const opBank = type.startsWith("operating_") || type === "trust_to_operating" ? await bankFor(orgId, "operating", type === "trust_to_operating" ? b.operatingAccountId : b.bankAccountId) : null;
  const onTrust = trustBank ? { bank_account_id: trustBank.id } : {};
  const onOp = opBank ? { bank_account_id: opBank.id } : {};
  let rows: Record<string, unknown>[];

  if (type === "trust_deposit") {
    if (!counterparty) throw new InvoiceError("Enter who the money was received from.");
    if (!TRUST_IN_METHODS.some(([k]) => k === method)) throw new InvoiceError("Choose how the money was received.");
    rows = [{ ...base, ...onTrust, account: "trust", kind: "income", category: "trust_activity", counterparty, payment_method: label(method), description: `${description || `Deposit from ${counterparty}`}${checkNumber ? ` · their check #${checkNumber}` : ""}`.slice(0, 500) }];
  } else if (type === "trust_disbursement" || type === "trust_to_operating") {
    const out = type === "trust_disbursement";
    if (out && !counterparty) throw new InvoiceError("Enter who the money is paid to.");
    if (out && !TRUST_OUT_METHODS.some(([k]) => k === method)) throw new InvoiceError("Money leaves a trust account only by trust check or bank transfer (no cash or ATM withdrawals).");
    if (out && method === "check" && !checkNumber && needCheckNo) throw new InvoiceError("Enter the trust check number.");
    const live = (await entries(orgId, "trust", { matterId: m.id })).filter(counts);
    const bal = round2(live.reduce((n, e) => n + signed(e), 0));
    if (amount > bal + 0.001)
      throw new InvoiceError(`Only $${bal.toFixed(2)} is held in trust for this matter, so $${amount.toFixed(2)} can't be paid out. A client's trust balance can never go below zero.`);
    const trustRow = out
      ? { ...base, ...onTrust, account: "trust", kind: "expense", category: "trust_activity", counterparty, payment_method: label(method), check_number: method === "check" ? checkNumber : null, description: description || `Paid to ${counterparty}` }
      : { ...base, ...onTrust, account: "trust", kind: "transfer", category: "trust_activity", counterparty: "Operating account", payment_method: "Transfer to operating", description: description || "Earned fees moved to operating" };
    rows = out ? [trustRow] : [trustRow, { ...base, ...onOp, account: "operating", kind: "income", category: "retainer_earned", counterparty: "Trust account", payment_method: "From trust", description: description || "Earned fees received from trust" }];
  } else if (type === "operating_payment") {
    if (!counterparty) throw new InvoiceError("Enter who paid.");
    rows = [{ ...base, ...onOp, account: "operating", kind: "income", category: "legal_fees", counterparty, payment_method: label(method || "other"), description: `${description || `Payment from ${counterparty}`}${checkNumber ? ` · their check #${checkNumber}` : ""}`.slice(0, 500) }];
  } else if (type === "operating_expense") {
    if (!counterparty) throw new InvoiceError("Enter who the check or payment is to.");
    if (!OPERATING_OUT_METHODS.some(([k]) => k === method)) throw new InvoiceError("Choose how it was paid.");
    if (method === "check" && !checkNumber && needCheckNo) throw new InvoiceError("Enter the check number.");
    rows = [
      {
        ...base,
        ...onOp,
        account: "operating",
        kind: "expense",
        category: b.reimbursable === false ? "other_expense" : "client_costs",
        reimbursable: b.reimbursable !== false,
        counterparty,
        payment_method: label(method),
        check_number: method === "check" ? checkNumber : null,
        description: description || `Paid to ${counterparty}`,
      },
    ];
  } else throw new InvoiceError("Unknown kind of entry.");

  const r = await db().from("acct_transactions").insert(rows);
  if (r.error?.code === "23505") throw new InvoiceError(`Check #${checkNumber} is already on the ${trust ? "trust" : "operating"} register. Each check number is used once.`);
  check(r);
  // Our own check written: that account's next check number moves on.
  const wrote = rows.find((x) => x.check_number);
  const bank = wrote ? (wrote.account === "trust" ? trustBank : opBank) : null;
  if (wrote && bank) await bumpCheckNumber(orgId, bank.id, String(wrote.check_number));
}

// Voiding keeps the entry on the register, crossed out, with who and why.
export async function voidEntry(orgId: string, userId: string, id: string, reason: string) {
  await owner(orgId, userId, "void entries");
  const why = reason.trim().slice(0, 500);
  if (!why) throw new InvoiceError("Say why it's being voided (it stays on the register for the record).");
  const row = check(await db().from("acct_transactions").select(COLS).eq("org_id", orgId).eq("id", id).maybeSingle()) as Row | null;
  if (!row) throw new InvoiceError("That entry wasn't found.", 404);
  const e = toEntry(row);
  if (e.voidedAt) throw new InvoiceError("That entry is already voided.");
  if (e.reconciled) throw new InvoiceError("That entry is in a month that's already reconciled. Record a correcting entry dated today instead.");
  if (e.invoiceId) throw new InvoiceError("That entry is a payment on an invoice. Change it from the invoice instead.");
  // Voiding a deposit whose money was already paid out would push the client below zero.
  if (e.account === "trust" && e.kind === "income" && e.matterId) {
    const live = (await entries(orgId, "trust", { matterId: e.matterId })).filter(counts);
    const bal = round2(live.reduce((n, x) => n + signed(x), 0));
    if (bal - e.amount < -0.001) throw new InvoiceError(`Voiding this deposit would put the client's trust balance below zero ($${(bal - e.amount).toFixed(2)}). Void the payments made from it first.`);
  }
  check(
    await db()
      .from("acct_transactions")
      .update({ voided_at: new Date().toISOString(), voided_by: userId, void_reason: why, status: "excluded", updated_at: new Date().toISOString() })
      .eq("org_id", orgId)
      .eq("id", id)
  );
}

// ── The trust register (all matters) ────────────────────────────────────────

export async function trustRegister(orgId: string) {
  const list = withRunning(await entries(orgId, "trust"));
  return { entries: list.reverse(), lastReconciled: await lastReconciled(orgId) };
}

// ── Monthly three-way reconciliation ────────────────────────────────────────

const line = (e: LedgerEntry): ReconLine => ({ id: e.id, date: e.date, kind: e.kind, description: e.description, counterparty: e.counterparty, checkNumber: e.checkNumber, amount: e.amount, matterId: e.matterId });

export async function reconPreview(orgId: string, periodEnd: string, statement: number | null): Promise<ReconPreview> {
  if (!DATE.test(periodEnd)) throw new InvoiceError("Choose the statement date.");
  const [all, last] = await Promise.all([entries(orgId, "trust", { to: periodEnd }), lastReconciled(orgId)]);
  const live = all.filter(counts);
  const register = round2(live.reduce((n, e) => n + signed(e), 0));
  const by = new Map<string, { matterId: string; clientId: string | null; balance: number }>();
  let unlinked = 0;
  for (const e of live) {
    if (!e.matterId) {
      unlinked = round2(unlinked + signed(e));
      continue;
    }
    const c = by.get(e.matterId) ?? { matterId: e.matterId, clientId: e.clientId, balance: 0 };
    c.balance = round2(c.balance + signed(e));
    by.set(e.matterId, c);
  }
  const clients = [...by.values()].filter((c) => !same(c.balance, 0)).sort((a, b) => b.balance - a.balance);
  const clientTotal = round2(clients.reduce((n, c) => n + c.balance, 0));
  const open = live.filter((e) => !e.clearedOn || e.clearedOn > periodEnd);
  const dit = round2(open.filter((e) => e.kind === "income").reduce((n, e) => n + e.amount, 0));
  const oc = round2(open.filter((e) => e.kind !== "income").reduce((n, e) => n + e.amount, 0));
  const adjusted = statement == null ? null : round2(statement + dit - oc);
  const negative = clients.filter((c) => c.balance < -0.004).length;
  return {
    periodEnd,
    statementBalance: statement,
    registerBalance: register,
    clientLedgersTotal: clientTotal,
    depositsInTransit: dit,
    outstandingChecks: oc,
    adjustedBank: adjusted,
    balanced: adjusted != null && same(adjusted, register) && same(clientTotal, register) && negative === 0,
    clients,
    unlinked,
    negative,
    open: open.map(line),
    cleared: live.filter((e) => e.clearedOn && e.clearedOn <= periodEnd && !e.reconciled).map(line),
    locked: !!last && periodEnd <= last,
    lastReconciled: last,
  };
}

// Tick / untick entries as on the bank statement.
export async function setCleared(orgId: string, ids: string[], on: string | null) {
  const clean = ids.filter((x) => ID.test(x)).slice(0, 2000);
  if (!clean.length) return;
  if (on !== null && !DATE.test(on)) throw new InvoiceError("Choose the statement date.");
  check(await db().from("acct_transactions").update({ cleared_on: on }).eq("org_id", orgId).eq("account", "trust").is("reconciliation_id", null).in("id", clean));
}

export async function saveReconciliation(orgId: string, userId: string, b: Body) {
  await owner(orgId, userId, "sign off a trust reconciliation");
  const periodEnd = String(b.periodEnd ?? "");
  const statement = round2(Number(b.statementBalance));
  if (!Number.isFinite(statement)) throw new InvoiceError("Enter the bank statement's ending balance.");
  const notes = str(b.notes, 2000);
  const p = await reconPreview(orgId, periodEnd, statement);
  if (p.locked) throw new InvoiceError(`The trust account is already reconciled through ${p.lastReconciled}.`);
  if (!p.balanced && !notes) throw new InvoiceError("The three balances don't agree yet. Find the difference, or write a note explaining it before saving.");
  const ins = check(
    await db()
      .from("trust_reconciliations")
      .insert({
        org_id: orgId,
        period_end: periodEnd,
        statement_balance: statement,
        deposits_in_transit: p.depositsInTransit,
        outstanding_checks: p.outstandingChecks,
        adjusted_bank: p.adjustedBank,
        register_balance: p.registerBalance,
        client_ledgers_total: p.clientLedgersTotal,
        balanced: p.balanced,
        client_balances: p.clients,
        outstanding: p.open,
        notes,
        prepared_by: userId,
      })
      .select("id")
      .single()
  ) as { id: string };
  // Lock what this statement covered: cleared entries up to the period end.
  check(
    await db()
      .from("acct_transactions")
      .update({ reconciliation_id: ins.id })
      .eq("org_id", orgId)
      .eq("account", "trust")
      .is("reconciliation_id", null)
      .lte("txn_date", periodEnd)
      .lte("cleared_on", periodEnd)
  );
  return ins.id;
}

// Reopen the latest month (owner / admin): unlocks its entries.
export async function reopenReconciliation(orgId: string, userId: string, id: string) {
  await owner(orgId, userId, "reopen a trust reconciliation");
  const r = check(await db().from("trust_reconciliations").select("id, period_end").eq("org_id", orgId).eq("id", id).maybeSingle()) as { id: string; period_end: string } | null;
  if (!r) throw new InvoiceError("That reconciliation wasn't found.", 404);
  const last = await lastReconciled(orgId);
  if (last && r.period_end !== last) throw new InvoiceError(`Only the latest month (${last}) can be reopened.`);
  check(await db().from("acct_transactions").update({ reconciliation_id: null }).eq("org_id", orgId).eq("reconciliation_id", id));
  check(await db().from("trust_reconciliations").delete().eq("org_id", orgId).eq("id", id));
}

export async function listReconciliations(orgId: string): Promise<Reconciliation[]> {
  const rows = check(await db().from("trust_reconciliations").select("*").eq("org_id", orgId).order("period_end", { ascending: false }).limit(240)) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    periodEnd: String(r.period_end),
    statementBalance: Number(r.statement_balance),
    depositsInTransit: Number(r.deposits_in_transit),
    outstandingChecks: Number(r.outstanding_checks),
    adjustedBank: Number(r.adjusted_bank),
    registerBalance: Number(r.register_balance),
    clientLedgersTotal: Number(r.client_ledgers_total),
    balanced: !!r.balanced,
    notes: String(r.notes ?? ""),
    preparedBy: (r.prepared_by as string | null) ?? null,
    createdAt: String(r.created_at),
    clientBalances: (r.client_balances as Reconciliation["clientBalances"]) ?? [],
    outstanding: (r.outstanding as ReconLine[]) ?? [],
  }));
}

// Deleting an invoice paid from trust: the transfer out of trust is voided (it
// stays on the register and the money goes back on the client's ledger), and it
// is unlinked from the invoice so deleting the invoice doesn't delete it.
export async function voidTrustForInvoice(orgId: string, invoiceId: string) {
  const r = await db().from("acct_transactions").select("*").eq("org_id", orgId).eq("invoice_id", invoiceId).eq("account", "trust");
  const rows = (r.data ?? []) as { id: string; reconciliation_id?: string | null; voided_at?: string | null }[];
  if (!rows.length) return;
  if (rows.some((t) => t.reconciliation_id)) throw new InvoiceError("This invoice was paid from trust in a month that's already reconciled, so it can't be deleted.");
  if (!("voided_at" in rows[0])) return; // before migration 0082: the old behaviour (deleted with the invoice)
  check(
    await db()
      .from("acct_transactions")
      .update({ status: "excluded", voided_at: new Date().toISOString(), void_reason: "Invoice deleted", invoice_id: null })
      .eq("org_id", orgId)
      .in("id", rows.map((t) => t.id))
  );
}

// Trust rows the AI Accountant must not delete or rewrite (the register keeps them).
export async function trustGuard(orgId: string, id: string) {
  const r = await db().from("acct_transactions").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
  const row = r.data as { account?: string; status?: string; source?: string; reconciliation_id?: string | null; voided_at?: string | null } | null;
  if (!row || row.account !== "trust") return null;
  return { reconciled: !!row.reconciliation_id, voided: !!row.voided_at, unreviewedImport: row.source === "bank_import" && row.status === "needs_review" };
}

// The last check written from a bank account (the highest check number on its
// register, voided ones included: their numbers are used), for the check form.
export async function lastCheck(orgId: string, account: "operating" | "trust", bankAccountId: string | null) {
  let q = db()
    .from("acct_transactions")
    .select("*")
    .eq("org_id", orgId)
    .eq("account", account)
    .not("check_number", "is", null)
    .neq("check_number", "")
    .order("created_at", { ascending: false })
    .limit(300);
  q = bankAccountId && ID.test(bankAccountId) ? q.eq("bank_account_id", bankAccountId) : q;
  const r = await q;
  if (r.error) return null; // before migrations 0082 / 0083
  type R = { check_number: string; txn_date: string; counterparty: string | null; amount: number | string; voided_at?: string | null };
  const rows = (r.data ?? []) as R[];
  if (!rows.length) return null;
  const num = (x: R) => (/^\d+$/.test(x.check_number) ? Number(x.check_number) : -1);
  const best = rows.reduce((a, b) => (num(b) > num(a) ? b : a), rows[0]);
  return { number: best.check_number, date: best.txn_date, payee: best.counterparty ?? "", amount: Number(best.amount), voided: !!best.voided_at };
}
