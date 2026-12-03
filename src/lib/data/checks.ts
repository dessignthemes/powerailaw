import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { InvoiceError } from "@/lib/data/invoices";
import type { CheckRow } from "@/lib/accounting/checks";

// Checks written from the trust or operating account (any entry with a check
// number), for printing on check stock.

const db = () => createAdminClient();
const ID = /^[0-9a-f-]{36}$/i;

export async function listChecks(orgId: string, q: { ids?: string[]; status?: string }): Promise<CheckRow[]> {
  const cols = "id, account, kind, txn_date, check_number, counterparty, amount, description, matter_id, client_id, bank_account_id, printed_at, voided_at";
  let query = db()
    .from("acct_transactions")
    .select(cols as string)
    .eq("org_id", orgId)
    .neq("kind", "income")
    .filter("check_number", "not.is", "null")
    .neq("check_number", "");
  const ids = (q.ids ?? []).filter((x) => ID.test(x)).slice(0, 200);
  if (ids.length) query = query.in("id", ids);
  else {
    query = query.is("voided_at", null);
    if (q.status === "unprinted") query = query.is("printed_at", null);
    else if (q.status === "printed") query = query.filter("printed_at", "not.is", "null");
  }
  const r = (await query.order("txn_date", { ascending: false }).order("check_number", { ascending: false }).limit(1000)) as unknown as {
    data: unknown[] | null;
    error: { code?: string; message?: string } | null;
  };
  if (r.error) {
    if (r.error.code === "42703" || /printed_at|check_number|voided_at|bank_account_id/.test(r.error.message ?? ""))
      throw new InvoiceError("Printing checks needs a database update. Run supabase/migrations/0084_check_printing.sql (and 0082, 0083 if not done) in the Supabase SQL editor, then refresh.", 503, "setup_required");
    throw r.error;
  }
  const rows = (r.data ?? []) as {
    id: string;
    account: string;
    txn_date: string;
    check_number: string;
    counterparty: string;
    amount: number | string;
    description: string;
    matter_id: string | null;
    client_id: string | null;
    bank_account_id: string | null;
    printed_at: string | null;
    voided_at: string | null;
  }[];
  const matterIds = [...new Set(rows.map((x) => x.matter_id).filter((x): x is string => !!x))];
  const clientIds = [...new Set(rows.map((x) => x.client_id).filter((x): x is string => !!x))];
  const bankIds = [...new Set(rows.map((x) => x.bank_account_id).filter((x): x is string => !!x))];
  const [m, c, b] = await Promise.all([
    matterIds.length ? db().from("matters").select("id, matter_number, title").eq("org_id", orgId).in("id", matterIds) : Promise.resolve({ data: [] }),
    clientIds.length ? db().from("clients").select("id, name").eq("org_id", orgId).in("id", clientIds) : Promise.resolve({ data: [] }),
    bankIds.length ? db().from("bank_accounts").select("id, name, account_title").eq("org_id", orgId).in("id", bankIds) : Promise.resolve({ data: [] }),
  ]);
  const mm = new Map(((m.data ?? []) as { id: string; matter_number: string | null; title: string }[]).map((x) => [x.id, x]));
  const cc = new Map(((c.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const bb = new Map(((b.data ?? []) as { id: string; name: string; account_title: string }[]).map((x) => [x.id, x]));
  return rows.map((x) => ({
    id: x.id,
    account: x.account === "trust" ? "trust" : "operating",
    date: x.txn_date,
    checkNumber: x.check_number,
    payee: x.counterparty ?? "",
    amount: Number(x.amount) || 0,
    memo: x.description ?? "",
    matterId: x.matter_id,
    matterNumber: x.matter_id ? mm.get(x.matter_id)?.matter_number ?? null : null,
    matterTitle: x.matter_id ? mm.get(x.matter_id)?.title ?? null : null,
    clientName: x.client_id ? cc.get(x.client_id) ?? null : null,
    bankAccountId: x.bank_account_id,
    bankName: x.bank_account_id ? bb.get(x.bank_account_id)?.name ?? null : null,
    accountTitle: x.bank_account_id ? bb.get(x.bank_account_id)?.account_title || null : null,
    printedAt: x.printed_at,
    voided: !!x.voided_at,
  }));
}

// After the checks came out of the printer right: marked printed (or undone).
export async function markPrinted(orgId: string, userId: string, ids: string[], printed: boolean) {
  const clean = ids.filter((x) => ID.test(x)).slice(0, 200);
  if (!clean.length) return;
  const r = await db()
    .from("acct_transactions")
    .update(printed ? { printed_at: new Date().toISOString(), printed_by: userId } : { printed_at: null, printed_by: null })
    .eq("org_id", orgId)
    .in("id", clean);
  if (r.error) throw r.error;
}
