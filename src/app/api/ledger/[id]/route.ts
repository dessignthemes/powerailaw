import { NextResponse } from "next/server";
import { InvoiceError } from "@/lib/data/invoices";
import { voidEntry } from "@/lib/data/ledger";
import { who, fail, isId } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// PATCH { action: "void", reason } → voids the entry (it stays on the register, crossed out).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId, userId } = await who();
    const { id } = await params;
    if (!isId(id)) throw new InvoiceError("That entry wasn't found.", 404);
    const body = (await request.json().catch(() => ({}))) as { action?: string; reason?: string };
    if (body.action !== "void") throw new InvoiceError("Unknown action.");
    await voidEntry(orgId, userId, id, String(body.reason ?? ""));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail("PATCH /api/ledger/[id]", e);
  }
}
