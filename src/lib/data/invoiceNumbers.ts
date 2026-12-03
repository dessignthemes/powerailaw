import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readSettings } from "@/lib/accounting/settings";

// The next invoice number (AI Accountant → Settings → Transaction numbering):
//   yearly   INV-2026-0001, starting over each year (the default)
//   continue 5261, 5262… carrying on from the firm's old system (LEAP)
// `attempt` moves past a number someone else took a moment ago.

const db = () => createAdminClient();

export async function nextInvoiceNumber(orgId: string, year: number, attempt = 0): Promise<string> {
  const org = await db().from("organizations").select("accounting_settings").eq("id", orgId).maybeSingle();
  const s = readSettings(org.error ? {} : (org.data as { accounting_settings?: unknown } | null)?.accounting_settings);
  if (s.invoiceNumbering === "continue") {
    const { data } = await db().from("invoices").select("number").eq("org_id", orgId).filter("number", "match", "^[0-9]+$").limit(20000);
    let max = 0;
    for (const r of (data ?? []) as { number: string }[]) max = Math.max(max, Number(r.number) || 0);
    return String(Math.max(s.nextInvoiceNumber, max + 1) + attempt);
  }
  const { data } = await db().from("invoices").select("number").eq("org_id", orgId).like("number", `INV-${year}-%`).limit(5000);
  let max = 0;
  for (const r of (data ?? []) as { number: string }[]) max = Math.max(max, Number(r.number.split("-")[2]) || 0);
  return `INV-${year}-${String(max + 1 + attempt).padStart(4, "0")}`;
}
