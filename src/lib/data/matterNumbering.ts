import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildNumber, readNumbering, type MatterNumbering } from "@/lib/matters/numbering";

// Administration → Matter numbering: how matter numbers and archive numbers are
// built (organizations.matter_numbering, migration 0087), and giving a closed
// matter its archive number.

const db = () => createAdminClient();

export class NumberingError extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message);
  }
}

export async function getNumbering(orgId: string): Promise<MatterNumbering & { tz: string; ready: boolean }> {
  const { data } = await db().from("organizations").select("*").eq("id", orgId).maybeSingle();
  const o = (data ?? {}) as { matter_numbering?: unknown; matter_number_start?: number | null; timezone?: string | null };
  const n = readNumbering(o.matter_numbering);
  // Before anything was saved here, the old "start at" setting still counts.
  if (!o.matter_numbering && Number(o.matter_number_start) > 1) n.matter.last = Number(o.matter_number_start) - 1;
  return { ...n, tz: o.timezone || "America/New_York", ready: "matter_numbering" in o };
}

export async function saveNumbering(orgId: string, userId: string, raw: unknown): Promise<MatterNumbering> {
  const { data: me } = await db().from("profiles").select("role").eq("org_id", orgId).eq("id", userId).maybeSingle();
  const role = (me as { role?: string } | null)?.role;
  if (role !== "owner" && role !== "admin") throw new NumberingError("Only the workspace owner or an admin can change matter numbering.", 403);
  const n = readNumbering(raw);
  const { error } = await db().from("organizations").update({ matter_numbering: n }).eq("id", orgId);
  if (error) throw new NumberingError("Matter numbering needs a database update first. Run supabase/migrations/0087_matter_numbering.sql in Supabase, then try again.", 503);
  return n;
}

// Year and month now, in the firm's timezone.
export function firmDate(tz: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", timeZone: tz }).formatToParts(new Date());
    return { year: Number(parts.find((p) => p.type === "year")?.value), month: Number(parts.find((p) => p.type === "month")?.value) };
  } catch {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }
}

// A matter that was just closed gets the next archive number (when automatic
// archive numbering is on and it doesn't have one yet). Never throws.
export async function assignArchiveNumber(orgId: string, matterId: string): Promise<string | null> {
  try {
    const n = await getNumbering(orgId);
    if (!n.archive.auto) return null;
    const { data: m, error } = await db().from("matters").select("archive_number, matter_code").eq("org_id", orgId).eq("id", matterId).maybeSingle();
    if (error || !m) return null; // before migration 0087
    const row = m as { archive_number: string | null; matter_code: string | null };
    if (row.archive_number) return row.archive_number;
    const { year, month } = firmDate(n.tz);
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: top } = await db().from("matters").select("archive_seq").eq("org_id", orgId).order("archive_seq", { ascending: false, nullsFirst: false }).limit(1);
      const highest = Number((top?.[0] as { archive_seq?: number | null } | undefined)?.archive_seq ?? 0) || 0;
      const seq = Math.max(highest, n.archive.last) + 1 + attempt;
      const number = buildNumber(n.archive, { code: row.matter_code, year, month, seq });
      const r = await db().from("matters").update({ archive_number: number, archive_seq: seq }).eq("org_id", orgId).eq("id", matterId).is("archive_number", null).select("id");
      if (!r.error) return (r.data ?? []).length ? number : null;
      if (r.error.code !== "23505") return null;
    }
  } catch (e) {
    console.error("Archive number failed:", e);
  }
  return null;
}
