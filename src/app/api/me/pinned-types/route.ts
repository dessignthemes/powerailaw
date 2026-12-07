import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// The person's pinned matter types (the star in the Matter type list), in order.
const clean = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 30) : [];

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const { data, error } = await createAdminClient().from("profiles").select("pinned_matter_types").eq("id", user.id).maybeSingle();
  if (error) return NextResponse.json({ pinned: [], ready: false }); // before migration 0089
  return NextResponse.json({ pinned: clean((data as { pinned_matter_types?: unknown } | null)?.pinned_matter_types), ready: true });
}

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { pinned?: unknown };
  const pinned = clean(b.pinned);
  const { error } = await createAdminClient().from("profiles").update({ pinned_matter_types: pinned }).eq("id", user.id);
  if (error) return NextResponse.json({ ok: false, ready: false }); // before migration 0089: kept on this computer only
  return NextResponse.json({ ok: true, ready: true, pinned });
}
