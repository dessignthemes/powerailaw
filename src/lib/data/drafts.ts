import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Drafts (migration 0095): what someone is writing (an email, a secure message,
// a text, a document), saved as they type. Each person sees only their own.

export type DraftKind = "email" | "portal" | "text" | "document";
export type Draft = { key: string; kind: DraftKind; matterId: string | null; title: string; data: Record<string, unknown>; updatedAt: string };

export class DraftError extends Error {
  constructor(public status: 400 | 404 | 413 | 503, message: string) {
    super(message);
  }
}

const db = () => createAdminClient();
const SETUP = "Saving drafts needs a one-time database update: run supabase/migrations/0095_drafts.sql in the Supabase SQL editor, then refresh.";
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /drafts/.test(e.message ?? ""));
function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    if (missing(r.error)) throw new DraftError(503, SETUP);
    throw r.error;
  }
  return r.data;
}
const KINDS: DraftKind[] = ["email", "portal", "text", "document"];
const cleanKey = (v: unknown) => {
  const k = typeof v === "string" ? v.trim() : "";
  if (!k || k.length > 200 || !/^[a-z]+:[A-Za-z0-9:_\-]+$/.test(k)) throw new DraftError(400, "That draft wasn't found.");
  return k;
};
type Row = { key: string; kind: DraftKind; matter_id: string | null; title: string; data: Record<string, unknown>; updated_at: string };
const toDraft = (r: Row): Draft => ({ key: r.key, kind: r.kind, matterId: r.matter_id, title: r.title, data: r.data ?? {}, updatedAt: r.updated_at });

export async function getDraft(orgId: string, userId: string, key: unknown): Promise<Draft | null> {
  const r = check(await db().from("drafts").select("key, kind, matter_id, title, data, updated_at").eq("org_id", orgId).eq("user_id", userId).eq("key", cleanKey(key)).maybeSingle());
  return r ? toDraft(r as Row) : null;
}

// This person's drafts (on one matter, or all), newest first; without the contents.
export async function listDrafts(orgId: string, userId: string, matterId: string | null): Promise<Omit<Draft, "data">[]> {
  let q = db().from("drafts").select("key, kind, matter_id, title, updated_at").eq("org_id", orgId).eq("user_id", userId).order("updated_at", { ascending: false }).limit(100);
  if (matterId) q = q.eq("matter_id", matterId);
  const rows = check(await q) as Omit<Row, "data">[];
  return rows.map((r) => ({ key: r.key, kind: r.kind, matterId: r.matter_id, title: r.title, updatedAt: r.updated_at }));
}

export async function saveDraft(orgId: string, userId: string, input: { key?: unknown; kind?: unknown; matterId?: unknown; title?: unknown; data?: unknown }): Promise<string> {
  const key = cleanKey(input.key);
  if (!KINDS.includes(input.kind as DraftKind)) throw new DraftError(400, "Unknown kind of draft.");
  const data = input.data && typeof input.data === "object" ? input.data : {};
  if (JSON.stringify(data).length > 380_000) throw new DraftError(413, "This draft is too long to save. Copy the text somewhere safe.");
  let matterId: string | null = null;
  if (typeof input.matterId === "string" && /^[0-9a-f-]{36}$/i.test(input.matterId)) {
    const m = await db().from("matters").select("id").eq("org_id", orgId).eq("id", input.matterId).maybeSingle();
    matterId = m.data ? input.matterId : null;
  }
  const updatedAt = new Date().toISOString();
  check(
    await db()
      .from("drafts")
      .upsert(
        { org_id: orgId, user_id: userId, key, kind: input.kind, matter_id: matterId, title: typeof input.title === "string" ? input.title.slice(0, 300) : "", data, updated_at: updatedAt },
        { onConflict: "user_id,key" }
      )
      .select("key")
  );
  return updatedAt;
}

export async function deleteDraft(orgId: string, userId: string, key: unknown) {
  check(await db().from("drafts").delete().eq("org_id", orgId).eq("user_id", userId).eq("key", cleanKey(key)));
}
