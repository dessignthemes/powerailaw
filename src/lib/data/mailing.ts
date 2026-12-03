import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { InvoiceError, invoiceForPrint, listInvoices, trustBalances } from "@/lib/data/invoices";
import { matterAccounting } from "@/lib/data/ledger";
import { getSettings } from "@/lib/data/acctSettings";
import { sendFromMailbox, parseAddresses, SendError } from "@/lib/mail/sendMail";
import { signatureForSending } from "@/lib/mail/signature";
import { logMessage } from "@/lib/mail/matterMail";
import { Pdf, usd, day } from "@/lib/accounting/pdf";
import { trustKindLabel, counts } from "@/lib/accounting/ledger";

// Invoice mailing, statement mailing and sharing trust statements: a PDF made
// here, emailed from the person's own mailbox, and filed on the matter's
// Communication tab.

const db = () => createAdminClient();
const ID = /^[0-9a-f-]{36}$/i;
const round2 = (n: number) => Math.round(n * 100) / 100;
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80);

async function firmName(orgId: string) {
  const { data } = await db().from("organizations").select("name").eq("id", orgId).maybeSingle();
  const n = ((data as { name?: string } | null)?.name ?? "").trim();
  return n && !n.includes("@") ? n : "";
}

async function matterInfo(orgId: string, matterId: string) {
  const { data } = await db().from("matters").select("id, title, matter_number, client_id").eq("org_id", orgId).eq("id", matterId).maybeSingle();
  if (!data) throw new InvoiceError("That matter wasn't found.", 404);
  const m = data as { id: string; title: string; matter_number: string | null; client_id: string | null };
  const c = m.client_id ? ((await db().from("clients").select("name, email, address").eq("org_id", orgId).eq("id", m.client_id).maybeSingle()).data as { name: string; email: string | null; address: string | null } | null) : null;
  return { matter: m, client: c };
}

// ── PDFs ───────────────────────────────────────────────────────────────────────

export async function invoicePdf(orgId: string, id: string) {
  const d = await invoiceForPrint(orgId, id);
  const inv = d.invoice;
  if (inv.status === "draft" || inv.status === "pending") throw new InvoiceError(`${inv.number} hasn't been approved yet, so it can't be sent.`);
  const settings = await getSettings(orgId);
  const owed = round2(inv.total - inv.amountPaid);
  const pdf = await Pdf.create(`${d.firm.name || "Invoice"} - ${inv.number}`);
  pdf.header(d.firm.name, "INVOICE", [`${inv.number}`, `Date: ${day(inv.issueDate)}`, inv.dueDate ? `Due: ${day(inv.dueDate)}` : ""].filter(Boolean));
  pdf.blocks(
    { title: "Bill to", lines: [d.client?.name ?? "", ...(d.client?.address ?? "").split(/\n|,\s*(?=\D)/).slice(0, 3), d.client?.email ?? ""] },
    { title: "Matter", lines: [d.matter?.number ?? "", d.matter?.title ?? ""] }
  );
  pdf.table(
    [
      { label: "Description", width: 300 },
      { label: "Qty / hours", width: 70, align: "right" },
      { label: "Rate", width: 65, align: "right" },
      { label: "Amount", width: 69, align: "right" },
    ],
    (inv.lines ?? []).map((l) => [l.description, l.quantity, usd(l.rate), usd(l.amount)]),
    {
      totals: [
        ["Total", usd(inv.total)],
        ...(inv.amountPaid > 0 ? ([["Paid", `-${usd(inv.amountPaid)}`]] as [string, string][]) : []),
        ["Balance due", usd(owed)],
      ],
    }
  );
  if (inv.payments?.length) {
    pdf.gap(6);
    pdf.para("Payments received", { bold: true, size: 9.5 });
    for (const p of inv.payments) pdf.para(`${day(p.date)}  ${p.method || "Payment"}  ${usd(p.amount)}`, { size: 9, color: undefined });
  }
  if (inv.notes) {
    pdf.gap(8);
    pdf.para(inv.notes, { size: 9.5 });
  }
  if (d.payUrl && owed > 0) {
    pdf.gap(8);
    pdf.para(`Pay online: ${d.payUrl}`, { size: 9.5 });
  }
  if (settings.lateFeeRate > 0 && owed > 0) {
    pdf.gap(4);
    pdf.para(`Balances not paid by the due date may accrue interest at ${settings.lateFeeRate}% per year.`, { size: 8.5 });
  }
  return {
    bytes: await pdf.bytes(),
    filename: `${safe(inv.number)}.pdf`,
    vars: {
      number: inv.number,
      amount: usd(owed),
      total: usd(inv.total),
      due: inv.dueDate ? day(inv.dueDate) : "on receipt",
      matter: [d.matter?.number, d.matter?.title].filter(Boolean).join(" - "),
      client: d.client?.name ?? "",
      firm: d.firm.name,
      payLink: d.payUrl && owed > 0 ? d.payUrl : "",
    },
    to: d.client?.email ?? null,
    matterId: inv.matterId,
    invoiceId: inv.id,
  };
}

export type StatementType = "account" | "trust";

export async function statementPdf(orgId: string, matterId: string, type: StatementType) {
  const [{ matter, client }, firm, acct] = await Promise.all([matterInfo(orgId, matterId), firmName(orgId), matterAccounting(orgId, matterId)]);
  const name = [matter.matter_number, matter.title].filter(Boolean).join(" - ");
  const today = new Date().toISOString().slice(0, 10);
  const pdf = await Pdf.create(`${firm || "Statement"} - ${matter.matter_number ?? matter.title}`);
  let amount = 0;
  if (type === "trust") {
    pdf.header(firm, "TRUST STATEMENT", [`Date: ${day(today)}`, "Attorney Trust Account"]);
    pdf.blocks({ title: "Client", lines: [client?.name ?? "", ...(client?.address ?? "").split("\n").slice(0, 3)] }, { title: "Matter", lines: [matter.matter_number ?? "", matter.title] });
    const rows = [...acct.trust.entries].reverse().filter(counts);
    amount = acct.trust.balance;
    pdf.table(
      [
        { label: "Date", width: 70 },
        { label: "Description", width: 230 },
        { label: "Deposit", width: 68, align: "right" },
        { label: "Paid out", width: 68, align: "right" },
        { label: "Balance", width: 68, align: "right" },
      ],
      rows.map((e) => [day(e.date), `${trustKindLabel(e)}${e.counterparty ? `: ${e.counterparty}` : ""}${e.description ? ` - ${e.description}` : ""}${e.checkNumber ? ` (check ${e.checkNumber})` : ""}`, e.kind === "income" ? usd(e.amount) : "", e.kind === "income" ? "" : usd(e.amount), usd(e.balance ?? 0)]),
      { totals: [["Held in trust for you", usd(amount)]] }
    );
    if (!rows.length) pdf.para("No trust activity on this matter.", { size: 9.5 });
  } else {
    pdf.header(firm, "STATEMENT OF ACCOUNT", [`Date: ${day(today)}`]);
    pdf.blocks({ title: "Client", lines: [client?.name ?? "", ...(client?.address ?? "").split("\n").slice(0, 3)] }, { title: "Matter", lines: [matter.matter_number ?? "", matter.title] });
    const issued = acct.invoices.filter((i) => i.status === "unpaid" || i.status === "partial" || i.status === "paid");
    const pays = acct.operating.entries.filter((e) => counts(e) && e.kind === "income");
    const items = [
      ...issued.map((i) => ({ date: i.issueDate, text: `Invoice ${i.number}${i.dueDate ? ` (due ${day(i.dueDate)})` : ""}`, charge: i.total, pay: 0 })),
      ...pays.map((p) => ({ date: p.date, text: `${p.category === "retainer_earned" ? "Paid from trust" : "Payment received"}${p.method ? ` - ${p.method}` : ""}`, charge: 0, pay: p.amount })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    let bal = 0;
    pdf.table(
      [
        { label: "Date", width: 70 },
        { label: "Description", width: 230 },
        { label: "Charges", width: 68, align: "right" },
        { label: "Payments", width: 68, align: "right" },
        { label: "Balance", width: 68, align: "right" },
      ],
      items.map((x) => {
        bal = round2(bal + x.charge - x.pay);
        return [day(x.date), x.text, x.charge ? usd(x.charge) : "", x.pay ? usd(x.pay) : "", usd(bal)];
      }),
      { totals: [["Balance due", usd(Math.max(0, bal))]] }
    );
    amount = Math.max(0, bal);
    if (acct.trust.balance > 0) {
      pdf.gap(6);
      pdf.para(`Also held in our attorney trust account for this matter: ${usd(acct.trust.balance)}.`, { size: 9.5 });
    }
  }
  return {
    bytes: await pdf.bytes(),
    filename: `${type === "trust" ? "Trust statement" : "Statement"} ${safe(matter.matter_number ?? matter.title)} ${today}.pdf`,
    vars: { number: "", amount: usd(amount), total: usd(amount), due: "", matter: name, client: client?.name ?? "", firm, payLink: "" },
    to: client?.email ?? null,
    matterId,
    invoiceId: null as string | null,
  };
}

// ── Lists ──────────────────────────────────────────────────────────────────────

export async function mailingList(orgId: string, kind: "invoices" | "statements") {
  const [matters, clients] = await Promise.all([
    db().from("matters").select("id, title, matter_number, client_id").eq("org_id", orgId).limit(20000),
    db().from("clients").select("id, name, email").eq("org_id", orgId).limit(20000),
  ]);
  const mm = new Map(((matters.data ?? []) as { id: string; title: string; matter_number: string | null; client_id: string | null }[]).map((m) => [m.id, m]));
  const cc = new Map(((clients.data ?? []) as { id: string; name: string; email: string | null }[]).map((c) => [c.id, c]));
  const invoices = await listInvoices(orgId);
  if (kind === "invoices") {
    const sent = await db().from("invoices").select("id, sent_at").eq("org_id", orgId).filter("sent_at", "not.is", "null").limit(20000);
    const sentAt = new Map(((sent.data ?? []) as { id: string; sent_at: string }[]).map((x) => [x.id, x.sent_at]));
    return invoices
      .filter((i) => i.status === "unpaid" || i.status === "partial" || i.status === "paid")
      .map((i) => {
        const m = i.matterId ? mm.get(i.matterId) : undefined;
        const c = cc.get(i.clientId ?? m?.client_id ?? "");
        return { ...i, matterNumber: m?.matter_number ?? null, matterTitle: m?.title ?? null, clientName: c?.name ?? null, clientEmail: c?.email ?? null, sentAt: sentAt.get(i.id) ?? null };
      });
  }
  // Statements: every matter that owes money or holds money in trust.
  const owed = new Map<string, number>();
  for (const i of invoices) if (i.matterId && (i.status === "unpaid" || i.status === "partial")) owed.set(i.matterId, round2((owed.get(i.matterId) ?? 0) + i.total - i.amountPaid));
  const trust = new Map((await trustBalances(orgId).catch(() => [])).filter((b) => b.matterId).map((b) => [b.matterId as string, b.balance]));
  const ids = new Set([...owed.keys(), ...[...trust.entries()].filter(([, v]) => Math.abs(v) > 0.004).map(([k]) => k)]);
  return [...ids]
    .map((id) => {
      const m = mm.get(id);
      const c = m?.client_id ? cc.get(m.client_id) : undefined;
      return { matterId: id, matterNumber: m?.matter_number ?? null, matterTitle: m?.title ?? "", clientName: c?.name ?? null, clientEmail: c?.email ?? null, owed: owed.get(id) ?? 0, trust: trust.get(id) ?? 0 };
    })
    .sort((a, b) => (a.matterNumber ?? a.matterTitle).localeCompare(b.matterNumber ?? b.matterTitle));
}

// ── Sending ────────────────────────────────────────────────────────────────────

// {client} {number} {amount} {total} {due} {matter} {firm} {payLink}; {payLine} = "Pay online: …" when there's a link.
export function fill(t: string, v: Record<string, string>) {
  return t
    .replace(/\{payLine\}/g, v.payLink ? `\n\nYou can pay online here: ${v.payLink}` : "")
    .replace(/\{(\w+)\}/g, (all, k: string) => (k in v ? v[k] : all));
}

export async function sendOne(
  orgId: string,
  userId: string,
  b: { kind?: unknown; id?: unknown; matterId?: unknown; type?: unknown; subject?: unknown; message?: unknown; to?: unknown; signature?: unknown }
) {
  const doc =
    b.kind === "invoice" && typeof b.id === "string" && ID.test(b.id)
      ? await invoicePdf(orgId, b.id)
      : b.kind === "statement" && typeof b.matterId === "string" && ID.test(b.matterId)
        ? await statementPdf(orgId, b.matterId, b.type === "trust" ? "trust" : "account")
        : null;
  if (!doc) throw new InvoiceError("Nothing to send.");
  const typed = typeof b.to === "string" && b.to.trim() ? b.to : null;
  if (!typed && !doc.to) throw new InvoiceError(`${doc.vars.client || "This client"} has no email address. Add one on the client's card, or type an address.`);
  let to: string[];
  try {
    to = parseAddresses(typed ?? doc.to ?? "");
  } catch (e) {
    throw new InvoiceError((e as SendError).message);
  }
  const subject = fill(typeof b.subject === "string" ? b.subject : "", doc.vars).trim().slice(0, 300) || doc.filename.replace(/\.pdf$/, "");
  const text = fill(typeof b.message === "string" ? b.message : "", doc.vars).slice(0, 20000);
  const signature = b.signature === false ? null : await signatureForSending(userId);
  try {
    await sendFromMailbox(orgId, userId, { to, subject, text, attachments: [{ name: doc.filename, mime: "application/pdf", bytes: doc.bytes }], ...(signature ? { signature } : {}) }, { kind: b.kind === "invoice" ? "invoice_mailing" : "statement_mailing" });
  } catch (e) {
    if (e instanceof SendError) throw new InvoiceError(e.message, e.status, e.code);
    throw e;
  }
  // On the matter's Communication tab, and the invoice shows as sent.
  if (doc.matterId) await logMessage(orgId, userId, doc.matterId, { channel: "email", direction: "out", subject, body: `To: ${to.join(", ")}\nAttached: ${doc.filename}\n\n${text}` }).catch(() => undefined);
  if (doc.invoiceId) await db().from("invoices").update({ sent_at: new Date().toISOString() }).eq("org_id", orgId).eq("id", doc.invoiceId).then(() => undefined, () => undefined);
  return { to };
}
