import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { InvoiceError } from "@/lib/data/invoices";
import { getSettings } from "@/lib/data/acctSettings";

// General ledger export for QuickBooks: balanced journal entries for what was
// recorded in LawPower (invoices, payments received, costs and checks paid for
// clients), posted to the account names in AI Accountant → Settings →
// General ledger. Trust (IOLTA) money is client money and is not exported.

const db = () => createAdminClient();
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;

export type JournalLine = { journalNo: string; date: string; account: string; debit: number; credit: number; description: string; name: string; location: string };

export async function quickbooksJournal(orgId: string, q: { from?: string | null; to?: string | null; office?: string | null }) {
  const from = q.from && DATE.test(q.from) ? q.from : null;
  const to = q.to && DATE.test(q.to) ? q.to : null;
  if (!from || !to || from > to) throw new InvoiceError("Choose the period to export.");
  const s = await getSettings(orgId);
  const gl = s.glCodes;
  const office = s.offices.find((o) => o.name === q.office);
  const location = office ? office.tracking || office.name : "";

  const [invR, txR, clR, mR, bR] = await Promise.all([
    db().from("invoices").select("id, number, issue_date, client_id, matter_id, total, status").eq("org_id", orgId).gte("issue_date", from).lte("issue_date", to).in("status", ["unpaid", "partial", "paid"]).limit(20000),
    db()
      .from("acct_transactions")
      .select("*")
      .eq("org_id", orgId)
      .neq("account", "trust")
      .neq("status", "excluded")
      .gte("txn_date", from)
      .lte("txn_date", to)
      .in("category", ["legal_fees", "retainer_earned", "client_costs", "other_expense"])
      .in("source", ["invoice", "manual"])
      .limit(50000),
    db().from("clients").select("id, name").eq("org_id", orgId).limit(20000),
    db().from("matters").select("id, matter_number, title, client_id").eq("org_id", orgId).limit(20000),
    db().from("bank_accounts").select("id, name").eq("org_id", orgId),
  ]);
  if (invR.error) throw invR.error;
  if (txR.error) throw txR.error;
  const clients = new Map(((clR.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const matters = new Map(((mR.data ?? []) as { id: string; matter_number: string | null; title: string; client_id: string | null }[]).map((m) => [m.id, m]));
  const banks = new Map(((bR.data ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
  const invoices = (invR.data ?? []) as { id: string; number: string; issue_date: string; client_id: string | null; matter_id: string | null; total: number; status: string }[];

  // Invoice lines: fees vs. costs billed back.
  const lineR = invoices.length
    ? await db().from("invoice_lines").select("invoice_id, kind, amount").eq("org_id", orgId).in("invoice_id", invoices.map((i) => i.id))
    : { data: [] as { invoice_id: string; kind: string; amount: number }[] };
  const split = new Map<string, { fees: number; costs: number }>();
  for (const l of (lineR.data ?? []) as { invoice_id: string; kind: string; amount: number }[]) {
    const x = split.get(l.invoice_id) ?? { fees: 0, costs: 0 };
    if (l.kind === "cost") x.costs += Number(l.amount) || 0;
    else x.fees += Number(l.amount) || 0;
    split.set(l.invoice_id, x);
  }

  const lines: JournalLine[] = [];
  const warnings: string[] = [];
  const nameOf = (clientId: string | null, matterId: string | null) => clients.get(clientId ?? matters.get(matterId ?? "")?.client_id ?? "") ?? "";
  const matterText = (matterId: string | null) => {
    const m = matterId ? matters.get(matterId) : null;
    return m ? m.matter_number ?? m.title : "";
  };
  const add = (journalNo: string, date: string, account: string, debit: number, credit: number, description: string, name: string) =>
    lines.push({ journalNo, date, account: account || "(set in Settings)", debit: round2(debit), credit: round2(credit), description: description.slice(0, 200), name, location });

  // 1. Invoices issued: Receivables / Client fees (+ Expense recoveries for costs).
  for (const i of invoices) {
    const x = split.get(i.id) ?? { fees: Number(i.total) || 0, costs: 0 };
    const total = round2(Number(i.total) || 0);
    const fees = round2(total - round2(x.costs));
    const no = `LP-${i.number}`;
    const who = nameOf(i.client_id, i.matter_id);
    const desc = `Invoice ${i.number}${matterText(i.matter_id) ? ` · ${matterText(i.matter_id)}` : ""}`;
    add(no, i.issue_date, gl.receivables, total, 0, desc, who);
    if (fees) add(no, i.issue_date, gl.clientFees, 0, fees, desc, who);
    if (x.costs) add(no, i.issue_date, gl.expenseRecoveries, 0, round2(x.costs), desc, who);
  }

  // 2. Money received and costs paid (operating account).
  type Tx = { id: string; kind: string; txn_date: string; amount: number; category: string; invoice_id: string | null; matter_id: string | null; client_id: string | null; counterparty: string; description: string; check_number?: string | null; bank_account_id?: string | null; voided_at?: string | null };
  for (const t of (txR.data ?? []) as Tx[]) {
    if (t.voided_at) continue;
    const amt = round2(Number(t.amount) || 0);
    if (!amt) continue;
    const no = `LP-${t.kind === "income" ? "RCPT" : "PAY"}-${t.id.slice(0, 8).toUpperCase()}`;
    const who = nameOf(t.client_id, t.matter_id) || t.counterparty || "";
    const desc = `${t.description || t.counterparty}${matterText(t.matter_id) ? ` · ${matterText(t.matter_id)}` : ""}`;
    if (t.kind === "income") {
      // Paid on an invoice → clears the receivable; otherwise straight to income.
      const creditTo = t.invoice_id ? gl.receivables : t.category === "retainer_earned" ? gl.clientFees : gl.paymentsReceived;
      add(no, t.txn_date, gl.undepositedFunds, amt, 0, desc, who);
      add(no, t.txn_date, creditTo, 0, amt, desc, who);
    } else if (t.kind === "expense") {
      const bank = (t.bank_account_id && banks.get(t.bank_account_id)) || "Operating Account";
      add(no, t.txn_date, gl.operatingExpenses, amt, 0, `${desc}${t.check_number ? ` (check ${t.check_number})` : ""}`, t.counterparty || who);
      add(no, t.txn_date, bank, 0, amt, `${desc}${t.check_number ? ` (check ${t.check_number})` : ""}`, t.counterparty || who);
    }
  }

  if (lines.some((l) => l.account === "(set in Settings)")) warnings.push("Some account names are empty. Fill them in under Settings → General ledger → Account codes.");
  if (lines.some((l) => l.account === "Operating Account")) warnings.push('Checks without a bank account are posted to "Operating Account". Add the firm\'s bank accounts in Settings so each check goes to the right QuickBooks bank account.');
  const debits = round2(lines.reduce((n, l) => n + l.debit, 0));
  const credits = round2(lines.reduce((n, l) => n + l.credit, 0));
  return { lines: lines.sort((a, b) => (a.date === b.date ? a.journalNo.localeCompare(b.journalNo) : a.date.localeCompare(b.date))), debits, credits, warnings: [...new Set(warnings)], offices: s.offices.map((o) => o.name) };
}
