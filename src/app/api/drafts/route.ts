import { NextResponse } from "next/server";
import { requireUserOrg, AccessError } from "@/lib/data/documents";
import { errorResponse } from "@/lib/apiErrors";
import { getDraft, listDrafts, saveDraft, deleteDraft, DraftError } from "@/lib/data/drafts";

export const dynamic = "force-dynamic";

function fail(where: string, e: unknown) {
  if (e instanceof DraftError) return NextResponse.json({ error: e.message, ...(e.status === 503 ? { code: "setup_required" } : {}) }, { status: e.status });
  if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: e.status });
  return errorResponse(where, e);
}

// GET ?key=… → { draft } (or null); GET ?matterId=… → { drafts } (the signed-in person's).
export async function GET(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    const url = new URL(request.url);
    const key = url.searchParams.get("key");
    if (key) return NextResponse.json({ draft: await getDraft(orgId, user.id, key) }, { headers: { "Cache-Control": "no-store" } });
    const matterId = url.searchParams.get("matterId");
    return NextResponse.json({ drafts: await listDrafts(orgId, user.id, matterId && /^[0-9a-f-]{36}$/i.test(matterId) ? matterId : null) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return fail("GET /api/drafts", e);
  }
}

// PUT { key, kind, matterId?, title, data } → { updatedAt }
export async function PUT(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json({ updatedAt: await saveDraft(orgId, user.id, b) });
  } catch (e) {
    return fail("PUT /api/drafts", e);
  }
}

// DELETE ?key=…
export async function DELETE(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    await deleteDraft(orgId, user.id, new URL(request.url).searchParams.get("key"));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail("DELETE /api/drafts", e);
  }
}
