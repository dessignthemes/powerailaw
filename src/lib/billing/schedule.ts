import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// The firm's billing schedule (migration 0080): each person's hourly rate, the
// firm's default rate, and the flat-fee services it offers. Time is priced with
// the matter's own rate if it has one, else the rate of the person who did the
// work, else the firm default.

export class ScheduleError extends Error {
  constructor(public status: 400 | 403 | 503, message: string) {
    super(message);
  }
}

export type FeeItem = { id: string; name: string; category: string; price: number; notes: string };
export type PersonRate = { userId: string; name: string; email: string; role: string; title: string; rate: number | null };
export type Schedule = { canEdit: boolean; defaultRate: number | null; people: PersonRate[]; fees: FeeItem[]; setupRequired: boolean };

const SETUP = "The billing schedule needs a one-time database update: run supabase/migrations/0080_billing_schedule.sql in the Supabase SQL editor, then refresh.";
const db = () => createAdminClient();
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || /billing_rates|fee_schedule|default_rate_cents/.test(e.message ?? ""));
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? null : c / 100);
const cents = (v: unknown, max: number): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n * 100 > max) throw new ScheduleError(400, "Check the amounts (no negative numbers).");
  return Math.round(n * 100);
};

async function isAdmin(orgId: string, userId: string) {
  const { data } = await db().from("profiles").select("role").eq("org_id", orgId).eq("id", userId).maybeSingle();
  const role = (data as { role?: string } | null)?.role;
  return role === "owner" || role === "admin";
}

export async function getSchedule(orgId: string, meId: string): Promise<Schedule> {
  const [canEdit, peopleR, orgR, ratesR, feesR] = await Promise.all([
    isAdmin(orgId, meId),
    db().from("profiles").select("id, full_name, email, role").eq("org_id", orgId),
    db().from("organizations").select("default_rate_cents").eq("id", orgId).maybeSingle(),
    db().from("billing_rates").select("user_id, title, hourly_rate_cents").eq("org_id", orgId),
    db().from("fee_schedule").select("id, name, category, price_cents, notes").eq("org_id", orgId).order("position").order("created_at"),
  ]);
  const setupRequired = missing(orgR.error) || missing(ratesR.error) || missing(feesR.error);
  const rates = new Map(((ratesR.data ?? []) as { user_id: string; title: string; hourly_rate_cents: number | null }[]).map((r) => [r.user_id, r]));
  const people = ((peopleR.data ?? []) as { id: string; full_name: string | null; email: string | null; role: string | null }[])
    .map((p) => ({ userId: p.id, name: p.full_name || p.email || "Team member", email: p.email ?? "", role: p.role ?? "member", title: rates.get(p.id)?.title ?? "", rate: dollars(rates.get(p.id)?.hourly_rate_cents) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    canEdit,
    defaultRate: dollars((orgR.data as { default_rate_cents?: number | null } | null)?.default_rate_cents),
    people,
    fees: ((feesR.data ?? []) as { id: string; name: string; category: string; price_cents: number; notes: string }[]).map((f) => ({ id: f.id, name: f.name, category: f.category, price: f.price_cents / 100, notes: f.notes })),
    setupRequired,
  };
}

export async function saveSchedule(orgId: string, meId: string, body: unknown): Promise<Schedule> {
  if (!(await isAdmin(orgId, meId))) throw new ScheduleError(403, "Only the firm's owner or an admin can change the billing schedule.");
  const b = (body ?? {}) as { defaultRate?: unknown; people?: unknown; fees?: unknown };
  const fail = (e: { code?: string; message?: string } | null) => {
    if (e) throw missing(e) ? new ScheduleError(503, SETUP) : e;
  };

  fail((await db().from("organizations").update({ default_rate_cents: cents(b.defaultRate, 10000000) }).eq("id", orgId)).error);

  const { data: members } = await db().from("profiles").select("id").eq("org_id", orgId);
  const ids = new Set(((members ?? []) as { id: string }[]).map((m) => m.id));
  const people = (Array.isArray(b.people) ? b.people : []) as { userId?: unknown; title?: unknown; rate?: unknown }[];
  const rows = people
    .filter((p) => typeof p.userId === "string" && ids.has(p.userId))
    .map((p) => ({ org_id: orgId, user_id: p.userId as string, title: String(p.title ?? "").trim().slice(0, 80), hourly_rate_cents: cents(p.rate, 10000000), updated_at: new Date().toISOString() }));
  if (rows.length) fail((await db().from("billing_rates").upsert(rows, { onConflict: "org_id,user_id" })).error);

  const fees = (Array.isArray(b.fees) ? b.fees : []) as { id?: unknown; name?: unknown; category?: unknown; price?: unknown; notes?: unknown }[];
  if (fees.length > 200) throw new ScheduleError(400, "That's too many services (200 at most).");
  const clean = fees
    .map((f, i) => ({ id: typeof f.id === "string" && /^[0-9a-f-]{36}$/i.test(f.id) ? f.id : null, name: String(f.name ?? "").trim().slice(0, 200), category: String(f.category ?? "").trim().slice(0, 80), price_cents: cents(f.price, 1000000000) ?? 0, notes: String(f.notes ?? "").trim().slice(0, 500), position: i }))
    .filter((f) => f.name);
  const { data: existing, error: exErr } = await db().from("fee_schedule").select("id").eq("org_id", orgId);
  fail(exErr);
  const keep = new Set(clean.filter((f) => f.id).map((f) => f.id as string));
  const gone = ((existing ?? []) as { id: string }[]).map((x) => x.id).filter((id) => !keep.has(id));
  if (gone.length) fail((await db().from("fee_schedule").delete().eq("org_id", orgId).in("id", gone)).error);
  for (const f of clean) {
    const row = { org_id: orgId, name: f.name, category: f.category, price_cents: f.price_cents, notes: f.notes, position: f.position };
    fail((f.id ? await db().from("fee_schedule").update(row).eq("org_id", orgId).eq("id", f.id) : await db().from("fee_schedule").insert(row)).error);
  }
  return getSchedule(orgId, meId);
}

// The hourly rate for time someone logs (cents): the matter's rate, else theirs, else the firm default.
export async function rateCentsFor(orgId: string, userId: string, matterId: string | null): Promise<number | null> {
  if (matterId) {
    const { data } = await db().from("matters").select("hourly_rate").eq("org_id", orgId).eq("id", matterId).maybeSingle();
    const r = Number((data as { hourly_rate?: number | null } | null)?.hourly_rate ?? 0);
    if (r > 0) return Math.round(r * 100);
  }
  const { data: mine, error } = await db().from("billing_rates").select("hourly_rate_cents").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  if (error) return null; // before migration 0080
  const own = (mine as { hourly_rate_cents?: number | null } | null)?.hourly_rate_cents;
  if (own !== null && own !== undefined) return own;
  const { data: org } = await db().from("organizations").select("default_rate_cents").eq("id", orgId).maybeSingle();
  return (org as { default_rate_cents?: number | null } | null)?.default_rate_cents ?? null;
}

// The rates for pricing older time with no rate saved on it (invoices).
export async function rateTable(orgId: string): Promise<{ people: Map<string, number>; firm: number | null }> {
  const [r, o] = await Promise.all([
    db().from("billing_rates").select("user_id, hourly_rate_cents").eq("org_id", orgId),
    db().from("organizations").select("default_rate_cents").eq("id", orgId).maybeSingle(),
  ]);
  const people = new Map<string, number>();
  for (const x of ((r.data ?? []) as { user_id: string; hourly_rate_cents: number | null }[])) if (x.hourly_rate_cents !== null) people.set(x.user_id, x.hourly_rate_cents);
  return { people, firm: o.error ? null : ((o.data as { default_rate_cents?: number | null } | null)?.default_rate_cents ?? null) };
}
