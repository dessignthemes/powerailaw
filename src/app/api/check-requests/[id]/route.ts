import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { updateCheckRequest, deleteCheckRequest, CheckRequestError } from "@/lib/data/checkRequests";

export const dynamic = "force-dynamic";
const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

function fail(where: string, e: unknown) {
  if (e instanceof CheckRequestError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  console.error(`${where} failed:`, e);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

// PATCH { status: "issued" | "open" | "cancelled", checkNumber? }. DELETE → remove it.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    if (!isId(id)) throw new CheckRequestError("Not found.", 404);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json({ request: await updateCheckRequest(orgId, id, b) });
  } catch (e) {
    return fail("PATCH /api/check-requests/[id]", e);
  }
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    if (!isId(id)) throw new CheckRequestError("Not found.", 404);
    await deleteCheckRequest(orgId, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail("DELETE /api/check-requests/[id]", e);
  }
}
