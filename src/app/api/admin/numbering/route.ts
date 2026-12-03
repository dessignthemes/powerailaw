import { NextResponse } from "next/server";
import { requireUserOrg, AccessError } from "@/lib/data/documents";
import { createAdminClient } from "@/lib/supabase/admin";
import { getNumbering, saveNumbering, NumberingError } from "@/lib/data/matterNumbering";

export const dynamic = "force-dynamic";

// Administration → Matter numbering.
// GET → { numbering, highest: { matter, archive }, ready, canEdit } · PATCH { numbering } → saves (owner / admin).
export async function GET() {
  try {
    const { orgId, user } = await requireUserOrg();
    const userId = user.id;
    const db = createAdminClient();
    const [n, me, seqs, arch] = await Promise.all([
      getNumbering(orgId),
      db.from("profiles").select("role").eq("org_id", orgId).eq("id", userId).maybeSingle(),
      db.from("matters").select("matter_seq, matter_number").eq("org_id", orgId).limit(50000),
      db.from("matters").select("archive_seq").eq("org_id", orgId).order("archive_seq", { ascending: false, nullsFirst: false }).limit(1),
    ]);
    // The highest running number already used (LawPower's counter and imported numbers).
    let matter = 0;
    for (const r of (seqs.data ?? []) as { matter_seq: number | null; matter_number: string | null }[]) {
      matter = Math.max(matter, r.matter_seq ?? 0, Number(r.matter_number?.match(/-(\d{1,9})$/)?.[1] ?? 0));
    }
    const archive = arch.error ? 0 : Number((arch.data?.[0] as { archive_seq?: number | null } | undefined)?.archive_seq ?? 0) || 0;
    const role = (me.data as { role?: string } | null)?.role;
    const { tz: _tz, ready, ...numbering } = n;
    void _tz;
    return NextResponse.json({ numbering, highest: { matter, archive }, ready, canEdit: role === "owner" || role === "admin" });
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("GET /api/admin/numbering failed:", e);
    return NextResponse.json({ error: "Couldn't load matter numbering." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    const userId = user.id;
    const b = (await request.json().catch(() => ({}))) as { numbering?: unknown };
    return NextResponse.json({ numbering: await saveNumbering(orgId, userId, b.numbering) });
  } catch (e) {
    if (e instanceof NumberingError || e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("PATCH /api/admin/numbering failed:", e);
    return NextResponse.json({ error: "Couldn't save matter numbering." }, { status: 500 });
  }
}
