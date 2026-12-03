import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { InvoiceError } from "@/lib/data/invoices";
import { recordEntry } from "@/lib/data/ledger";
import { getPaymentSettings, payLink } from "@/lib/payments/settings";
import { sendFromMailbox, parseAddresses, SendError } from "@/lib/mail/sendMail";
import { signatureForSending } from "@/lib/mail/signature";
import { logMessage } from "@/lib/mail/matterMail";
import { fill } from "@/lib/data/mailing";

// Payment requests: email a client a request to pay into trust or operating,
// with the firm's LawPay link (amount and matter number filled in).

const db = () => createAdminClient();
const ID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const dayText = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "");

export type PaymentRequest = {
  id: string;
  matterId: string;
  clientId: string | null;
  account: "trust" | "operating";
  amount: number;
  reason: string;
  dueDate: string | null;
  toEmail: string;
  status: "sent" | "paid" | "cancelled";
  sentAt: string | null;
  remindedAt: string | null;
  paidAt: string | null;
  createdAt: string;
};

function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    if (r.error.code === "42P01" || r.error.code === "PGRST205" || /payment_requests/.test(r.error.message ?? ""))
      throw new InvoiceError("Payment requests need a database update. Run supabase/migrations/0086_payment_requests.sql in the Supabase SQL editor, then refresh.", 503, "setup_required");
    throw r.error;
  }
  return r.data;
}

const toReq = (r: Record<string, unknown>): PaymentRequest => ({
  id: String(r.id),
  matterId: String(r.matter_id),
  clientId: (r.client_id as string | null) ?? null,
  account: r.account === "trust" ? "trust" : "operating",
  amount: Number(r.amount) || 0,
  reason: String(r.reason ?? ""),
  dueDate: (r.due_date as string | null) ?? null,
  toEmail: String(r.to_email ?? ""),
  status: (r.status as PaymentRequest["status"]) ?? "sent",
  sentAt: (r.sent_at as string | null) ?? null,
  remindedAt: (r.reminded_at as string | null) ?? null,
  paidAt: (r.paid_at as string | null) ?? null,
  createdAt: String(r.created_at),
});

export async function listRequests(orgId: string) {
  const rows = check(await db().from("payment_requests").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(2000)) as Record<string, unknown>[];
  const pay = await getPaymentSettings(orgId);
  return { requests: rows.map(toReq), links: { trust: !!pay.lawpayTrustUrl, operating: !!pay.lawpayOperatingUrl } };
}

async function context(orgId: string, matterId: string) {
  const { data } = await db().from("matters").select("id, title, matter_number, client_id").eq("org_id", orgId).eq("id", matterId).maybeSingle();
  if (!data) throw new InvoiceError("That matter wasn't found.", 404);
  const m = data as { id: string; title: string; matter_number: string | null; client_id: string | null };
  const c = m.client_id ? ((await db().from("clients").select("name, email").eq("org_id", orgId).eq("id", m.client_id).maybeSingle()).data as { name: string; email: string | null } | null) : null;
  const org = (await db().from("organizations").select("name").eq("id", orgId).maybeSingle()).data as { name?: string } | null;
  const firm = (org?.name ?? "").includes("@") ? "" : org?.name ?? "";
  return { m, c, firm };
}

// {client} {amount} {matter} {reason} {reasonPart} {due} {firm} {payLine} {account}
async function email(orgId: string, userId: string, req: PaymentRequest, subjectT: string, messageT: string, signatureOn: boolean, reminder: boolean) {
  const { m, c, firm } = await context(orgId, req.matterId);
  const pay = await getPaymentSettings(orgId);
  const base = req.account === "trust" ? pay.lawpayTrustUrl : pay.lawpayOperatingUrl;
  const link = base ? payLink(base, { amount: req.amount, reference: m.matter_number ?? m.title }) : "";
  const vars = {
    client: c?.name ?? "",
    amount: usd(req.amount),
    matter: [m.matter_number, m.title].filter(Boolean).join(" - "),
    reason: req.reason,
    reasonPart: req.reason ? ` (${req.reason})` : "",
    due: req.dueDate ? dayText(req.dueDate) : "at your earliest convenience",
    firm,
    payLink: link,
    account: req.account === "trust" ? "our attorney trust account" : "our firm",
  };
  const subject = fill(subjectT, vars).trim().slice(0, 300) || `Payment request: ${vars.matter}`;
  // No LawPay page for this account: ask the client to contact the office instead.
  const text = fill(link ? messageT : messageT.replace(/\{payLine\}/g, "\n\nPlease contact our office for payment options."), vars);
  const signature = signatureOn ? await signatureForSending(userId) : null;
  let to: string[];
  try {
    to = parseAddresses(req.toEmail);
  } catch (e) {
    throw new InvoiceError((e as SendError).message);
  }
  try {
    await sendFromMailbox(orgId, userId, { to, subject: reminder && !/^reminder/i.test(subject) ? `Reminder: ${subject}` : subject, text, ...(signature ? { signature } : {}) }, { kind: "payment_request" });
  } catch (e) {
    if (e instanceof SendError) throw new InvoiceError(e.message, e.status, e.code);
    throw e;
  }
  await logMessage(orgId, userId, req.matterId, { channel: "email", direction: "out", subject: reminder ? `Reminder: ${subject}` : subject, body: `To: ${to.join(", ")}\n\n${text}` }).catch(() => undefined);
}

export async function createRequest(orgId: string, userId: string, b: Record<string, unknown>) {
  if (typeof b.matterId !== "string" || !ID.test(b.matterId)) throw new InvoiceError("Pick the matter.");
  const { m, c } = await context(orgId, b.matterId);
  const amount = Math.round(Number(b.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new InvoiceError("Enter the amount to request.");
  const toEmail = (typeof b.to === "string" && b.to.trim()) || c?.email || "";
  if (!toEmail) throw new InvoiceError("The client has no email address. Type one in.");
  const row = check(
    await db()
      .from("payment_requests")
      .insert({
        org_id: orgId,
        matter_id: m.id,
        client_id: m.client_id,
        account: b.account === "operating" ? "operating" : "trust",
        amount,
        reason: typeof b.reason === "string" ? b.reason.trim().slice(0, 300) : "",
        due_date: typeof b.dueDate === "string" && DATE.test(b.dueDate) ? b.dueDate : null,
        to_email: toEmail.slice(0, 500),
        created_by: userId,
      })
      .select("*")
      .single()
  ) as Record<string, unknown>;
  const req = toReq(row);
  try {
    await email(orgId, userId, req, String(b.subject ?? ""), String(b.message ?? ""), b.signature !== false, false);
  } catch (e) {
    await db().from("payment_requests").delete().eq("org_id", orgId).eq("id", req.id); // not sent: don't keep it
    throw e;
  }
  await db().from("payment_requests").update({ sent_at: new Date().toISOString() }).eq("org_id", orgId).eq("id", req.id);
  return req;
}

async function getReq(orgId: string, id: string) {
  if (!ID.test(id)) throw new InvoiceError("That request wasn't found.", 404);
  const r = check(await db().from("payment_requests").select("*").eq("org_id", orgId).eq("id", id).maybeSingle()) as Record<string, unknown> | null;
  if (!r) throw new InvoiceError("That request wasn't found.", 404);
  return toReq(r);
}

// remind · paid (records the deposit on the matter) · cancel
export async function actOnRequest(orgId: string, userId: string, id: string, b: Record<string, unknown>) {
  const req = await getReq(orgId, id);
  if (b.action === "remind") {
    if (req.status !== "sent") throw new InvoiceError("Only open requests can be reminded.");
    await email(orgId, userId, req, String(b.subject ?? ""), String(b.message ?? ""), b.signature !== false, true);
    await db().from("payment_requests").update({ reminded_at: new Date().toISOString() }).eq("org_id", orgId).eq("id", id);
    return;
  }
  if (b.action === "paid") {
    if (req.status !== "sent") throw new InvoiceError("This request isn't open.");
    const { c } = await context(orgId, req.matterId);
    await recordEntry(orgId, userId, {
      type: req.account === "trust" ? "trust_deposit" : "operating_payment",
      matterId: req.matterId,
      date: typeof b.date === "string" && DATE.test(b.date) ? b.date : new Date().toISOString().slice(0, 10),
      amount: Number(b.amount) > 0 ? Number(b.amount) : req.amount,
      method: typeof b.method === "string" && b.method ? b.method : "online",
      methodName: typeof b.methodName === "string" ? b.methodName : undefined,
      counterparty: (typeof b.from === "string" && b.from.trim()) || c?.name || "Client",
      description: req.reason || "Payment request",
      bankAccountId: typeof b.bankAccountId === "string" ? b.bankAccountId : undefined,
    });
    await db().from("payment_requests").update({ status: "paid", paid_at: new Date().toISOString() }).eq("org_id", orgId).eq("id", id);
    return;
  }
  if (b.action === "cancel") {
    if (req.status !== "sent") throw new InvoiceError("This request isn't open.");
    await db().from("payment_requests").update({ status: "cancelled" }).eq("org_id", orgId).eq("id", id);
    return;
  }
  throw new InvoiceError("Unknown action.");
}
