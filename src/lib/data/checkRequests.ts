import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTaskRow } from "@/lib/data/tasks";
import type { BoardTask } from "@/components/NewTaskModal";

// Check requests (0092): "please issue a check" — matter, payee, amount, purpose,
// operating or trust, who should do it and by when. The person it's assigned to
// gets a task (so they're alerted); marking the request issued finishes the task.

export class CheckRequestError extends Error {
  constructor(message: string, public status = 400, public code?: string) {
    super(message);
  }
}

const db = () => createAdminClient();
const ID = /^[0-9a-f-]{36}$/i;
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    if (r.error.code === "42P01" || r.error.code === "PGRST205" || /check_requests/.test(r.error.message ?? ""))
      throw new CheckRequestError("Check requests need a database update. Run supabase/migrations/0092_check_requests.sql in the Supabase SQL editor, then refresh.", 503, "setup_required");
    throw r.error;
  }
  return r.data;
}

export type CheckRequest = {
  id: string;
  matter: { id: string; number: string | null; title: string } | null;
  account: "operating" | "trust";
  payee: string;
  amount: number;
  purpose: string;
  assignee: string | null;
  neededBy: string | null;
  status: "open" | "issued" | "cancelled";
  checkNumber: string;
  issuedAt: string | null;
  taskId: string | null;
  requestedBy: string;
  createdAt: string;
};

type Row = {
  id: string; matter_id: string | null; account: CheckRequest["account"]; payee: string; amount: number | string; purpose: string; assignee: string | null;
  needed_by: string | null; status: CheckRequest["status"]; check_number: string; issued_at: string | null; task_id: string | null; requested_by: string | null; created_at: string;
};

async function describe(orgId: string, rows: Row[]): Promise<CheckRequest[]> {
  const matterIds = [...new Set(rows.map((r) => r.matter_id).filter(Boolean))] as string[];
  const people = [...new Set(rows.map((r) => r.requested_by).filter(Boolean))] as string[];
  const [{ data: ms }, { data: ps }] = await Promise.all([
    matterIds.length ? db().from("matters").select("id, title, matter_number").eq("org_id", orgId).in("id", matterIds) : Promise.resolve({ data: [] }),
    people.length ? db().from("profiles").select("id, full_name, email").in("id", people) : Promise.resolve({ data: [] }),
  ]);
  const matters = new Map(((ms ?? []) as { id: string; title: string; matter_number: string | null }[]).map((m) => [m.id, m]));
  const names = new Map(((ps ?? []) as { id: string; full_name: string | null; email: string }[]).map((p) => [p.id, p.full_name || p.email]));
  return rows.map((r) => {
    const m = r.matter_id ? matters.get(r.matter_id) : null;
    return {
      id: r.id, matter: m ? { id: m.id, number: m.matter_number, title: m.title } : null, account: r.account, payee: r.payee, amount: Number(r.amount),
      purpose: r.purpose, assignee: r.assignee, neededBy: r.needed_by, status: r.status, checkNumber: r.check_number, issuedAt: r.issued_at, taskId: r.task_id,
      requestedBy: (r.requested_by && names.get(r.requested_by)) || "Someone", createdAt: r.created_at,
    };
  });
}

// Open requests, plus those issued or cancelled in the last 30 days.
export async function listCheckRequests(orgId: string) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const rows = check(await db().from("check_requests").select("*").eq("org_id", orgId).or(`status.eq.open,created_at.gte.${since}`).order("created_at", { ascending: false }).limit(300)) as Row[];
  return describe(orgId, rows);
}

export async function createCheckRequest(orgId: string, userId: string, b: Record<string, unknown>) {
  const payee = clip(b.payee, 200);
  if (!payee) throw new CheckRequestError("Who is the check made out to?");
  const amount = Math.round(Number(String(b.amount ?? "").replace(/[$,\s]/g, "")) * 100) / 100;
  if (!(amount > 0) || amount >= 1e9) throw new CheckRequestError("Enter the amount.");
  type MatterRow = { id: string; title: string; matter_number: string | null };
  const matter: MatterRow | null =
    typeof b.matterId === "string" && ID.test(b.matterId)
      ? (((await db().from("matters").select("id, title, matter_number").eq("org_id", orgId).eq("id", b.matterId).maybeSingle()).data as MatterRow | null) ?? null)
      : null;
  const account = b.account === "trust" ? "trust" : "operating";
  if (account === "trust" && !matter) throw new CheckRequestError("A trust check needs the matter it's paid from.");
  const assignee = typeof b.assignee === "string" && b.assignee.includes("@") ? b.assignee.trim().toLowerCase().slice(0, 320) : null;
  const neededBy = typeof b.neededBy === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.neededBy) ? b.neededBy : null;
  const purpose = clip(b.purpose, 1000);
  const row = check(
    await db()
      .from("check_requests")
      .insert({ org_id: orgId, matter_id: matter?.id ?? null, account, payee, amount, purpose, assignee, needed_by: neededBy, requested_by: userId })
      .select("*")
      .single()
  ) as Row;
  // A task for the person who issues it (they're alerted like any task).
  const usd = amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const task: BoardTask = {
    id: crypto.randomUUID(),
    title: `Issue ${account} check: ${usd} to ${payee}${matter?.matter_number ? ` · ${matter.matter_number}` : ""}`.slice(0, 200),
    description: [`Payee: ${payee}`, `Amount: ${usd}`, `From: ${account === "trust" ? "Trust account" : "Operating account"}`, purpose ? `Purpose: ${purpose}` : "", "Mark it issued in the Check requests widget on the Dashboard."].filter(Boolean).join("\n"),
    status: "todo",
    priority: "Medium",
    assignee,
    dueDate: neededBy,
    matterId: matter?.id ?? null,
  };
  try {
    const created = await createTaskRow(task, userId);
    await db().from("check_requests").update({ task_id: created.id }).eq("id", row.id);
    row.task_id = created.id;
  } catch (e) {
    console.error("Check request task failed:", (e as Error).message);
  }
  return (await describe(orgId, [row]))[0];
}

// { status: "issued" | "open" | "cancelled", checkNumber? }
export async function updateCheckRequest(orgId: string, id: string, b: Record<string, unknown>) {
  const r = check(await db().from("check_requests").select("*").eq("org_id", orgId).eq("id", id).maybeSingle()) as Row | null;
  if (!r) throw new CheckRequestError("That request wasn't found.", 404);
  const status = b.status === "issued" || b.status === "cancelled" || b.status === "open" ? b.status : r.status;
  const patch: Record<string, unknown> = { status, issued_at: status === "issued" ? r.issued_at ?? new Date().toISOString() : null };
  if (typeof b.checkNumber === "string") patch.check_number = clip(b.checkNumber, 40);
  const row = check(await db().from("check_requests").update(patch).eq("org_id", orgId).eq("id", id).select("*").single()) as Row;
  if (r.task_id && status !== r.status) await db().from("tasks").update({ status: status === "open" ? "todo" : "done" }).eq("org_id", orgId).eq("id", r.task_id);
  return (await describe(orgId, [row]))[0];
}

export async function deleteCheckRequest(orgId: string, id: string) {
  const r = check(await db().from("check_requests").select("task_id").eq("org_id", orgId).eq("id", id).maybeSingle()) as { task_id: string | null } | null;
  if (!r) return;
  check(await db().from("check_requests").delete().eq("org_id", orgId).eq("id", id));
  if (r.task_id) await db().from("tasks").delete().eq("org_id", orgId).eq("id", r.task_id).eq("status", "todo");
}
