import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { InvoiceError, roleOf } from "@/lib/data/invoices";
import {
  readSettings,
  DEFAULT_CODES,
  DEFAULT_PAYMENT_TYPES,
  PAYMENT_KINDS,
  type AcctSettings,
  type ActivityCode,
  type BankAccount,
  type CodeKind,
  type PaymentType,
} from "@/lib/accounting/settings";

// AI Accountant → Settings. Everyone in the firm can read them; only the
// managing attorney (owner / admin) can change them. Bank account numbers are
// only ever sent to the browser as their last four digits.

const db = () => createAdminClient();
const MIGRATION = "0083_accounting_settings.sql";
const ID = /^[0-9a-f-]{36}$/i;

const setup = () => new InvoiceError(`Accounting settings need a database update. Run supabase/migrations/${MIGRATION} in the Supabase SQL editor, then refresh.`, 503, "setup_required");
function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    const e = r.error;
    if (e.code === "42703" || e.code === "PGRST204" || e.code === "42P01" || e.code === "PGRST205" || /accounting_settings|bank_accounts|payment_types|activity_codes|bank_account_id/.test(e.message ?? "")) throw setup();
    throw e;
  }
  return r.data;
}

async function owner(orgId: string, userId: string) {
  const { canApprove } = await roleOf(orgId, userId);
  if (!canApprove) throw new InvoiceError("Only the managing attorney (the workspace owner or an admin) can change accounting settings.", 403);
}

export async function getSettings(orgId: string): Promise<AcctSettings> {
  const r = await db().from("organizations").select("accounting_settings").eq("id", orgId).maybeSingle();
  if (r.error) return readSettings({}); // before migration 0083: the defaults
  return readSettings((r.data as { accounting_settings?: unknown } | null)?.accounting_settings);
}

type BankRow = {
  id: string;
  kind: "operating" | "trust";
  name: string;
  bank_name: string;
  account_title: string;
  routing_number: string;
  account_number: string;
  next_check_number: number | null;
  is_default: boolean;
  active: boolean;
};
const toBank = (r: BankRow): BankAccount => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  bankName: r.bank_name,
  accountTitle: r.account_title,
  routingLast4: r.routing_number.slice(-4),
  accountLast4: r.account_number.slice(-4),
  hasNumbers: !!r.routing_number && !!r.account_number,
  nextCheckNumber: r.next_check_number,
  isDefault: r.is_default,
  active: r.active,
});

export async function bankAccounts(orgId: string): Promise<BankAccount[]> {
  const r = await db().from("bank_accounts").select("*").eq("org_id", orgId).order("kind").order("position").order("created_at");
  if (r.error) return [];
  return (r.data as BankRow[]).map(toBank);
}

// The full numbers, for printing checks (server only).
export async function bankAccountFull(orgId: string, id: string) {
  const r = check(await db().from("bank_accounts").select("*").eq("org_id", orgId).eq("id", id).maybeSingle()) as BankRow | null;
  if (!r) throw new InvoiceError("That bank account wasn't found.", 404);
  return r;
}

export async function paymentTypes(orgId: string): Promise<PaymentType[]> {
  const r = await db().from("payment_types").select("id, name, kind, active").eq("org_id", orgId).order("position").order("name");
  if (r.error) return [];
  let rows = r.data as PaymentType[];
  if (!rows.length) {
    const ins = await db()
      .from("payment_types")
      .upsert(DEFAULT_PAYMENT_TYPES.map(([name, kind], i) => ({ org_id: orgId, name, kind, position: i })), { onConflict: "org_id,name", ignoreDuplicates: true })
      .select("id, name, kind, active");
    rows = (ins.data ?? []) as PaymentType[];
  }
  return rows;
}

export async function activityCodes(orgId: string): Promise<ActivityCode[]> {
  const sel = "id, kind, code, description, amount, group_on_invoice, active";
  const r = await db().from("activity_codes").select(sel).eq("org_id", orgId).order("kind").order("position").order("code").limit(5000);
  if (r.error) return [];
  let rows = r.data as Record<string, unknown>[];
  if (!rows.length) {
    const seed = (Object.keys(DEFAULT_CODES) as CodeKind[]).flatMap((kind) =>
      DEFAULT_CODES[kind].map(([code, description, amount, group], i) => ({ org_id: orgId, kind, code, description, amount: amount ?? null, group_on_invoice: !!group, position: i }))
    );
    const ins = await db().from("activity_codes").upsert(seed, { onConflict: "org_id,kind,code", ignoreDuplicates: true }).select(sel);
    rows = (ins.data ?? []) as Record<string, unknown>[];
  }
  return rows.map((c) => ({
    id: String(c.id),
    kind: c.kind as CodeKind,
    code: String(c.code),
    description: String(c.description ?? ""),
    amount: c.amount == null ? null : Number(c.amount),
    groupOnInvoice: !!c.group_on_invoice,
    active: c.active !== false,
  }));
}

// Everything the Settings page and the entry windows need.
export async function allSettings(orgId: string, userId: string) {
  const [settings, banks, types, codes, role] = await Promise.all([getSettings(orgId), bankAccounts(orgId), paymentTypes(orgId), activityCodes(orgId), roleOf(orgId, userId)]);
  return { settings, bankAccounts: banks, paymentTypes: types, codes, canEdit: role.canApprove };
}

export async function saveSettings(orgId: string, userId: string, patch: unknown) {
  await owner(orgId, userId);
  const now = await getSettings(orgId);
  const next = readSettings({ ...now, ...(patch && typeof patch === "object" ? patch : {}) });
  check(await db().from("organizations").update({ accounting_settings: next }).eq("id", orgId));
  return next;
}

// ── Rows: bank accounts, payment types, codes ──────────────────────────────

type Body = Record<string, unknown>;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const digits = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\D/g, "").slice(0, max) : "");

export async function saveRow(orgId: string, userId: string, table: unknown, b: Body) {
  await owner(orgId, userId);
  const id = typeof b.id === "string" && ID.test(b.id) ? b.id : null;
  if (table === "bank") {
    const kind = b.kind === "trust" ? "trust" : "operating";
    const name = str(b.name, 100);
    if (!name) throw new InvoiceError("Give the account a name, e.g. PNC Operating.");
    const row: Record<string, unknown> = {
      org_id: orgId,
      kind,
      name,
      bank_name: str(b.bankName, 100),
      account_title: str(b.accountTitle, 200),
      next_check_number: b.nextCheckNumber === null || b.nextCheckNumber === "" || b.nextCheckNumber === undefined ? null : Math.round(Number(b.nextCheckNumber)) || null,
      active: b.active !== false,
      is_default: !!b.isDefault,
    };
    // Numbers: only when typed (blank keeps what's stored).
    const routing = digits(b.routingNumber, 9);
    const account = digits(b.accountNumber, 17);
    if (routing) {
      if (routing.length !== 9) throw new InvoiceError("A routing number has 9 digits.");
      row.routing_number = routing;
    }
    if (account) row.account_number = account;
    if (row.is_default) check(await db().from("bank_accounts").update({ is_default: false }).eq("org_id", orgId).eq("kind", kind));
    if (id) check(await db().from("bank_accounts").update(row).eq("org_id", orgId).eq("id", id));
    else {
      // The first account of its kind is the default.
      const has = check(await db().from("bank_accounts").select("id").eq("org_id", orgId).eq("kind", kind).limit(1)) as unknown[];
      check(await db().from("bank_accounts").insert({ ...row, is_default: row.is_default || !has.length }));
    }
    return;
  }
  if (table === "payment") {
    const name = str(b.name, 60);
    if (!name) throw new InvoiceError("Give the payment type a name.");
    const kind = PAYMENT_KINDS.some(([k]) => k === b.kind) ? b.kind : "other";
    const row = { org_id: orgId, name, kind, active: b.active !== false };
    if (id) check(await db().from("payment_types").update(row).eq("org_id", orgId).eq("id", id));
    else {
      const r = await db().from("payment_types").insert({ ...row, position: 999 });
      if (r.error?.code === "23505") throw new InvoiceError(`"${name}" is already a payment type.`);
      check(r);
    }
    return;
  }
  if (table === "code") {
    const kind = b.kind === "fee" || b.kind === "expense" ? b.kind : "time";
    const code = str(b.code, 60);
    if (!code) throw new InvoiceError("Enter the code.");
    const amount = b.amount === null || b.amount === "" || b.amount === undefined ? null : Number(b.amount);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new InvoiceError("Check the amount.");
    const row = { org_id: orgId, kind, code, description: str(b.description, 300), amount, group_on_invoice: !!b.groupOnInvoice, active: b.active !== false };
    const r = id ? await db().from("activity_codes").update(row).eq("org_id", orgId).eq("id", id) : await db().from("activity_codes").insert({ ...row, position: 999 });
    if (r.error?.code === "23505") throw new InvoiceError(`The code "${code}" is already in the list.`);
    check(r);
    return;
  }
  throw new InvoiceError("Unknown setting.");
}

export async function deleteRow(orgId: string, userId: string, table: unknown, id: string) {
  await owner(orgId, userId);
  if (!ID.test(id)) throw new InvoiceError("That wasn't found.", 404);
  const t = table === "bank" ? "bank_accounts" : table === "payment" ? "payment_types" : table === "code" ? "activity_codes" : null;
  if (!t) throw new InvoiceError("Unknown setting.");
  if (t === "bank_accounts") {
    // An account with entries is kept (made inactive) so the books stay complete.
    const used = await db().from("acct_transactions").select("id").eq("org_id", orgId).eq("bank_account_id", id).limit(1);
    if ((used.data ?? []).length) {
      check(await db().from("bank_accounts").update({ active: false, is_default: false }).eq("org_id", orgId).eq("id", id));
      return { deactivated: true };
    }
  }
  check(await db().from(t).delete().eq("org_id", orgId).eq("id", id));
  return { deactivated: false };
}

// The account an entry goes through: the one picked, else the default of that kind.
export async function bankFor(orgId: string, kind: "operating" | "trust", picked: unknown): Promise<{ id: string; nextCheckNumber: number | null } | null> {
  const r = await db().from("bank_accounts").select("id, kind, is_default, active, next_check_number").eq("org_id", orgId).eq("kind", kind);
  if (r.error) return null; // before migration 0083
  const rows = r.data as { id: string; is_default: boolean; active: boolean; next_check_number: number | null }[];
  const hit = typeof picked === "string" ? rows.find((x) => x.id === picked) : null;
  if (typeof picked === "string" && picked && !hit) throw new InvoiceError("That bank account wasn't found.");
  const a = hit ?? rows.find((x) => x.is_default && x.active) ?? rows.find((x) => x.active) ?? null;
  return a ? { id: a.id, nextCheckNumber: a.next_check_number } : null;
}

// After a check is written: the account's next check number moves past it.
export async function bumpCheckNumber(orgId: string, bankId: string, used: string | null) {
  const n = Number(used);
  if (!used || !Number.isInteger(n) || n <= 0) return;
  const r = await db().from("bank_accounts").select("next_check_number").eq("org_id", orgId).eq("id", bankId).maybeSingle();
  const cur = (r.data as { next_check_number: number | null } | null)?.next_check_number ?? 0;
  if (n + 1 > cur) await db().from("bank_accounts").update({ next_check_number: n + 1 }).eq("org_id", orgId).eq("id", bankId);
}
