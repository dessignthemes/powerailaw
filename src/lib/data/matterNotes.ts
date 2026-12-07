import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { InvoiceError } from "@/lib/data/invoices";

// Notes tab on a matter (migration 0090). Anyone on the team can add a note;
// the writer, the owner or an admin can change or delete it.

const db = () => createAdminClient();
const SETUP = "Notes need a database update first. Run supabase/migrations/0090_matter_notes.sql in Supabase, then refresh.";

export type MatterNote = { id: string; body: string; pinned: boolean; createdBy: string | null; author: string; createdAt: string; updatedAt: string; canEdit: boolean };
type Row = { id: string; body: string; pinned: boolean; created_by: string | null; created_at: string; updated_at: string };

const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /matter_notes/.test(e.message ?? ""));
function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    if (missing(r.error)) throw new InvoiceError(SETUP, 503, "setup_required");
    throw r.error;
  }
  return r.data;
}

async function people(orgId: string) {
  const { data } = await db().from("profiles").select("id, full_name, email, role").eq("org_id", orgId);
  return new Map(((data ?? []) as { id: string; full_name: string | null; email: string | null; role: string | null }[]).map((p) => [p.id, p]));
}

async function ensureMatter(orgId: string, matterId: string) {
  const { data } = await db().from("matters").select("id").eq("org_id", orgId).eq("id", matterId).maybeSingle();
  if (!data) throw new InvoiceError("That matter wasn't found.", 404);
}

export async function listNotes(orgId: string, userId: string, matterId: string): Promise<MatterNote[]> {
  await ensureMatter(orgId, matterId);
  const rows = check(await db().from("matter_notes").select("id, body, pinned, created_by, created_at, updated_at").eq("org_id", orgId).eq("matter_id", matterId).order("created_at", { ascending: false }).limit(500)) as Row[];
  const who = await people(orgId);
  const me = who.get(userId);
  const admin = me?.role === "owner" || me?.role === "admin";
  return rows
    .map((r) => {
      const p = r.created_by ? who.get(r.created_by) : undefined;
      return { id: r.id, body: r.body, pinned: r.pinned, createdBy: r.created_by, author: p?.full_name || p?.email || "Former team member", createdAt: r.created_at, updatedAt: r.updated_at, canEdit: admin || r.created_by === userId };
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
}

const cleanBody = (v: unknown) => {
  const s = typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "";
  if (!s) throw new InvoiceError("Write the note first.");
  if (s.length > 20000) throw new InvoiceError("That note is too long (20,000 characters at most).");
  return s;
};

export async function addNote(orgId: string, userId: string, matterId: string, body: unknown) {
  await ensureMatter(orgId, matterId);
  check(await db().from("matter_notes").insert({ org_id: orgId, matter_id: matterId, body: cleanBody(body), created_by: userId }).select("id").single());
  return listNotes(orgId, userId, matterId);
}

async function editable(orgId: string, userId: string, matterId: string, noteId: string) {
  const row = check(await db().from("matter_notes").select("created_by").eq("org_id", orgId).eq("matter_id", matterId).eq("id", noteId).maybeSingle()) as { created_by: string | null } | null;
  if (!row) throw new InvoiceError("That note wasn't found.", 404);
  if (row.created_by !== userId) {
    const me = (await people(orgId)).get(userId);
    if (me?.role !== "owner" && me?.role !== "admin") throw new InvoiceError("Only the person who wrote this note (or an admin) can change it.", 403);
  }
}

export async function updateNote(orgId: string, userId: string, matterId: string, noteId: string, patch: { body?: unknown; pinned?: unknown }) {
  const changes: Record<string, unknown> = {};
  if (patch.body !== undefined) changes.body = cleanBody(patch.body);
  if (typeof patch.pinned === "boolean") changes.pinned = patch.pinned;
  if (!Object.keys(changes).length) throw new InvoiceError("Nothing to change.");
  // Pinning is for anyone; changing the words is for the writer or an admin.
  if (changes.body !== undefined) await editable(orgId, userId, matterId, noteId);
  if (changes.body !== undefined) changes.updated_at = new Date().toISOString();
  check(await db().from("matter_notes").update(changes).eq("org_id", orgId).eq("matter_id", matterId).eq("id", noteId));
  return listNotes(orgId, userId, matterId);
}

export async function deleteNote(orgId: string, userId: string, matterId: string, noteId: string) {
  await editable(orgId, userId, matterId, noteId);
  check(await db().from("matter_notes").delete().eq("org_id", orgId).eq("matter_id", matterId).eq("id", noteId));
  return listNotes(orgId, userId, matterId);
}
