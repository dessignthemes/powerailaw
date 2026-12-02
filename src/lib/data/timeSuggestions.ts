import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { activity, type ActivityItem } from "@/lib/data/activity";
import { rateCentsFor } from "@/lib/billing/schedule";
import { cleanTimes, type ActivityTimes, type BillableKind, type TimeSuggestion } from "@/lib/time/activityTime";

// Time from activities (migration 0079). Billable activity on a matter becomes a
// suggested time entry at the firm's standard time, for the person who did it.
// Nothing reaches Time Tracking (or an invoice) until someone approves it: the
// person who did the work, or the firm's owner / an admin.

export class SuggestError extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 503, message: string) {
    super(message);
  }
}

const SETUP = "Time from activities needs a one-time database update: run supabase/migrations/0079_activity_time.sql in the Supabase SQL editor, then refresh.";
const db = () => createAdminClient();
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || /time_suggestions|activity_times/.test(e.message ?? ""));
const BURST_MS = 15 * 60_000; // documents added by the same person within 15 minutes count once

type Me = { id: string; email: string | null };
type Row = {
  id: string;
  matter_id: string;
  user_id: string | null;
  activity_key: string;
  activity_ids: string[] | null;
  activity_at: string;
  kind: string;
  description: string;
  minutes: number;
  task_id: string | null;
  status: "pending" | "approved" | "dismissed";
  time_entry_id: string | null;
};

async function roleOf(orgId: string, userId: string) {
  const { data } = await db().from("profiles").select("role").eq("org_id", orgId).eq("id", userId).maybeSingle();
  const role = (data as { role?: string } | null)?.role ?? "member";
  return { admin: role === "owner" || role === "admin" };
}

export async function getTimes(orgId: string): Promise<{ times: ActivityTimes; setupRequired: boolean }> {
  const { data, error } = await db().from("organizations").select("activity_times").eq("id", orgId).maybeSingle();
  if (error) return { times: cleanTimes(null), setupRequired: missing(error) };
  return { times: cleanTimes((data as { activity_times?: unknown } | null)?.activity_times), setupRequired: false };
}

export async function saveTimes(orgId: string, me: Me, raw: unknown) {
  if (!(await roleOf(orgId, me.id)).admin) throw new SuggestError(403, "Only the firm's owner or an admin can change the standard times.");
  const times = cleanTimes(raw);
  const { error } = await db().from("organizations").update({ activity_times: times }).eq("id", orgId);
  if (error) throw missing(error) ? new SuggestError(503, SETUP) : error;
  return times;
}

const list = (xs: string[]) => (xs.length <= 3 ? xs.join(", ") : `${xs.slice(0, 3).join(", ")} and ${xs.length - 3} more`);

function describe(kind: BillableKind, group: ActivityItem[]) {
  const first = group[0];
  switch (kind) {
    case "email":
      return `Email to ${first.verb.replace(/^Emailed\s*/, "").replace(/:$/, "")}: ${first.subject}`;
    case "document":
      return group.length > 1 ? `Review of ${group.length} documents: ${list(group.map((g) => g.subject))}` : `Review of ${first.subject}`;
    case "revision":
      return `Revised ${first.subject}`;
    case "task":
      return `Completed task: ${first.subject}`;
    case "taskCreated":
      return `Created task: ${first.subject}`;
    case "step":
      return `Workflow step: ${first.subject}`;
  }
}

function kindOf(i: ActivityItem): BillableKind | null {
  if (i.kind === "email") return "email";
  if (i.kind === "document" && i.documentId) return /^Added document/.test(i.verb) ? "document" : /^Saved version/.test(i.verb) ? "revision" : null;
  if (i.kind === "task") return i.verb === "Completed task" ? "task" : i.verb === "Created task" ? "taskCreated" : null;
  if (i.kind === "step") return "step";
  return null; // opened matter, status, key dates read by the AI, time already logged
}

// The matter's suggestions, making new ones for activity that hasn't got one yet.
export async function suggestionsFor(orgId: string, me: Me, matterId: string): Promise<{ suggestions: TimeSuggestion[] | null; times: ActivityTimes; canEditTimes: boolean; setupRequired: boolean }> {
  const [{ times, setupRequired }, { admin }] = await Promise.all([getTimes(orgId), roleOf(orgId, me.id)]);
  if (setupRequired) return { suggestions: null, times, canEditTimes: admin, setupRequired: true };
  const existingR = await db().from("time_suggestions").select("*").eq("org_id", orgId).eq("matter_id", matterId);
  if (existingR.error) {
    if (missing(existingR.error)) return { suggestions: null, times, canEditTimes: admin, setupRequired: true };
    throw existingR.error;
  }
  let rows = (existingR.data ?? []) as Row[];
  const covered = new Set(rows.flatMap((r) => [r.activity_key, ...(r.activity_ids ?? [])]));

  // Billable activity not covered yet, with the person who did it.
  const items = (await activity(orgId, me, { matterId, limit: 200 })).filter((i) => !covered.has(i.id));
  const people = (await db().from("profiles").select("id, email").eq("org_id", orgId)).data as { id: string; email: string | null }[] | null;
  const byEmail = new Map((people ?? []).filter((p) => p.email).map((p) => [p.email!.toLowerCase(), p.id]));
  const members = new Set((people ?? []).map((p) => p.id));
  // Workflow steps don't record who ticked them: the task's assignee (else whoever last updated it).
  const stepTasks = [...new Set(items.filter((i) => i.kind === "step" && i.taskId).map((i) => i.taskId!))];
  const taskPeople = new Map<string, string | null>();
  if (stepTasks.length) {
    const { data } = await db().from("tasks").select("id, assignee, updated_by, created_by").eq("org_id", orgId).in("id", stepTasks);
    for (const t of (data ?? []) as { id: string; assignee: string | null; updated_by?: string | null; created_by?: string | null }[])
      taskPeople.set(t.id, (t.assignee && byEmail.get(t.assignee.toLowerCase())) || t.updated_by || t.created_by || null);
  }
  const who = (i: ActivityItem) => {
    const id = i.actorId ?? (i.actorEmail ? byEmail.get(i.actorEmail.toLowerCase()) : null) ?? (i.kind === "step" && i.taskId ? taskPeople.get(i.taskId) : null) ?? null;
    return id && members.has(id) ? id : null;
  };

  type G = { kind: BillableKind; user: string; items: ActivityItem[] };
  const groups: G[] = [];
  for (const i of [...items].sort((a, b) => a.at.localeCompare(b.at))) {
    const kind = kindOf(i);
    const user = kind ? who(i) : null;
    if (!kind || !user || !times[kind]) continue;
    const last = groups[groups.length - 1];
    if (kind === "document" && last && last.kind === "document" && last.user === user && Date.parse(i.at) - Date.parse(last.items[last.items.length - 1].at) <= BURST_MS) last.items.push(i);
    else groups.push({ kind, user, items: [i] });
  }
  if (groups.length) {
    await db()
      .from("time_suggestions")
      .upsert(
        groups.map((g) => ({
          org_id: orgId,
          matter_id: matterId,
          user_id: g.user,
          activity_key: g.items[0].id,
          activity_ids: g.items.map((x) => x.id),
          activity_at: g.items[0].at,
          kind: g.kind,
          description: describe(g.kind, g.items).slice(0, 2000),
          minutes: times[g.kind],
          task_id: g.items[0].taskId,
        })),
        { onConflict: "org_id,activity_key", ignoreDuplicates: true }
      );
    rows = ((await db().from("time_suggestions").select("*").eq("org_id", orgId).eq("matter_id", matterId)).data ?? []) as Row[];
  }

  // Approved, but its time entry was deleted in Time Tracking: waiting again.
  const orphaned = rows.filter((r) => r.status === "approved" && !r.time_entry_id).map((r) => r.id);
  if (orphaned.length) {
    await db().from("time_suggestions").update({ status: "pending", decided_by: null, decided_at: null }).in("id", orphaned);
    rows = rows.map((r) => (orphaned.includes(r.id) ? { ...r, status: "pending" } : r));
  }

  return {
    suggestions: rows.map((r) => ({
      id: r.id,
      matterId: r.matter_id,
      userId: r.user_id,
      activityKey: r.activity_key,
      activityIds: r.activity_ids?.length ? r.activity_ids : [r.activity_key],
      activityAt: r.activity_at,
      kind: r.kind as BillableKind,
      description: r.description,
      minutes: r.minutes,
      status: r.status,
      timeEntryId: r.time_entry_id,
      canDecide: admin || r.user_id === me.id,
    })),
    times,
    canEditTimes: admin,
    setupRequired: false,
  };
}

async function firmDay(orgId: string, iso: string) {
  const { data } = await db().from("organizations").select("timezone").eq("id", orgId).maybeSingle();
  const tz = (data as { timezone?: string } | null)?.timezone || "America/New_York";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

async function load(orgId: string, id: string) {
  const { data, error } = await db().from("time_suggestions").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
  if (error) throw missing(error) ? new SuggestError(503, SETUP) : error;
  if (!data) throw new SuggestError(404, "That suggestion wasn't found. Refresh the page.");
  return data as Row;
}

const cleanMinutes = (v: unknown, fallback: number) => {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 1 || n > 1440) throw new SuggestError(400, "Enter a time between 0.1 and 24 hours.");
  return n;
};

async function approveOne(orgId: string, me: Me, r: Row, minutes: number) {
  // Claim it first, so two clicks can't log the time twice.
  const { data: claimed } = await db()
    .from("time_suggestions")
    .update({ status: "approved", minutes, decided_by: me.id, decided_at: new Date().toISOString() })
    .eq("id", r.id)
    .eq("status", "pending")
    .select("id");
  if (!claimed?.length) return null;
  const { data: entry, error } = await db()
    .from("time_entries")
    .insert({
      org_id: orgId,
      user_id: r.user_id ?? me.id,
      entry_date: await firmDay(orgId, r.activity_at),
      minutes,
      description: r.description,
      matter_id: r.matter_id,
      task_id: r.task_id,
      billable: true,
      rate_cents: await rateCentsFor(orgId, r.user_id ?? me.id, r.matter_id),
      source: "manual",
    })
    .select("id")
    .single();
  if (error || !entry) {
    await db().from("time_suggestions").update({ status: "pending", decided_by: null, decided_at: null }).eq("id", r.id);
    throw error ?? new Error("time entry not saved");
  }
  await db().from("time_suggestions").update({ time_entry_id: (entry as { id: string }).id }).eq("id", r.id);
  return (entry as { id: string }).id;
}

// approve | dismiss | reopen | set (change the time) one suggestion; approveAll for a matter.
export async function decide(orgId: string, me: Me, b: { action?: unknown; id?: unknown; matterId?: unknown; minutes?: unknown }) {
  const { admin } = await roleOf(orgId, me.id);
  if (b.action === "approveAll") {
    const matterId = typeof b.matterId === "string" ? b.matterId : "";
    const { data, error } = await db().from("time_suggestions").select("*").eq("org_id", orgId).eq("matter_id", matterId).eq("status", "pending");
    if (error) throw missing(error) ? new SuggestError(503, SETUP) : error;
    let n = 0;
    for (const r of (data ?? []) as Row[]) if ((admin || r.user_id === me.id) && r.minutes > 0 && (await approveOne(orgId, me, r, r.minutes))) n++;
    return { approved: n };
  }
  const r = await load(orgId, typeof b.id === "string" ? b.id : "");
  if (!admin && r.user_id !== me.id) throw new SuggestError(403, "Only the person who did the work, or the firm's owner or an admin, can decide on this time.");
  if (b.action === "approve") {
    if (r.status !== "pending") throw new SuggestError(409, "This time was already decided. Refresh the page.");
    await approveOne(orgId, me, r, cleanMinutes(b.minutes, r.minutes));
  } else if (b.action === "set") {
    if (r.status !== "pending") throw new SuggestError(409, "Only waiting time can be changed here. Approved time is changed in Time Tracking.");
    await db().from("time_suggestions").update({ minutes: cleanMinutes(b.minutes, r.minutes) }).eq("id", r.id);
  } else if (b.action === "dismiss") {
    await db().from("time_suggestions").update({ status: "dismissed", decided_by: me.id, decided_at: new Date().toISOString() }).eq("id", r.id).eq("status", "pending");
  } else if (b.action === "reopen") {
    // Undo: an approved entry comes back out of Time Tracking (unless it's on an invoice already).
    if (r.status === "approved" && r.time_entry_id) {
      const { error } = await db().from("time_entries").delete().eq("org_id", orgId).eq("id", r.time_entry_id);
      if (error) throw new SuggestError(409, "This time couldn't be taken back, probably because it's on an invoice already. Change it in Time Tracking.");
    }
    await db().from("time_suggestions").update({ status: "pending", time_entry_id: null, decided_by: null, decided_at: null }).eq("id", r.id);
  } else throw new SuggestError(400, "Unknown action.");
  return { ok: true };
}
