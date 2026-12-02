import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateTable } from "@/lib/billing/schedule";

// All time logged on one matter (everyone's), for the matter's Activities tab:
// who, when, how long, at what rate, and whether it's been billed yet.

export type MatterTimeEntry = {
  id: string;
  userId: string;
  date: string;
  minutes: number;
  description: string;
  billable: boolean;
  rate: number | null; // dollars per hour
  amount: number;
  invoiceId: string | null;
  invoiceNumber: string | null;
};

export async function matterTime(orgId: string, matterId: string): Promise<MatterTimeEntry[]> {
  const db = createAdminClient();
  const [entriesR, matterR, rates] = await Promise.all([
    db.from("time_entries").select("*").eq("org_id", orgId).eq("matter_id", matterId).order("entry_date", { ascending: false }).order("created_at", { ascending: false }).limit(1000),
    db.from("matters").select("hourly_rate").eq("org_id", orgId).eq("id", matterId).maybeSingle(),
    rateTable(orgId),
  ]);
  if (entriesR.error) throw entriesR.error;
  type R = { id: string; user_id: string; entry_date: string; minutes: number; description: string; billable: boolean; rate_cents: number | null; invoice_id?: string | null };
  const rows = (entriesR.data ?? []) as R[];
  const invIds = [...new Set(rows.map((r) => r.invoice_id).filter((x): x is string => !!x))];
  const numbers = new Map<string, string>();
  if (invIds.length) {
    const { data } = await db.from("invoices").select("id, number").eq("org_id", orgId).in("id", invIds);
    for (const i of (data ?? []) as { id: string; number: string }[]) numbers.set(i.id, i.number);
  }
  const matterRate = Number((matterR.data as { hourly_rate?: number | null } | null)?.hourly_rate ?? 0);
  return rows.map((r) => {
    const cents = r.rate_cents ?? (matterRate > 0 ? Math.round(matterRate * 100) : rates.people.get(r.user_id) ?? rates.firm);
    const rate = cents === null || cents === undefined ? null : cents / 100;
    return {
      id: r.id,
      userId: r.user_id,
      date: r.entry_date,
      minutes: r.minutes,
      description: r.description,
      billable: r.billable,
      rate,
      amount: r.billable && rate ? Math.round((r.minutes / 60) * rate * 100) / 100 : 0,
      invoiceId: r.invoice_id ?? null,
      invoiceNumber: r.invoice_id ? numbers.get(r.invoice_id) ?? null : null,
    };
  });
}
