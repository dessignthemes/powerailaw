import { NextResponse } from "next/server";
import { getInvoice, deleteInvoice, invoiceForPrint, changeStage, InvoiceError } from "@/lib/data/invoices";
import { voidTrustForInvoice } from "@/lib/data/ledger";
import { who, fail, isId } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET → the invoice with its lines and payments. DELETE → the invoice and its payment entries.

// GET ?print=1 → also the firm, client and matter, for the printable invoice.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId } = await who();
    const { id } = await params;
    if (!isId(id)) throw new InvoiceError("That invoice wasn't found.", 404);
    if (new URL(request.url).searchParams.get("print") === "1") return NextResponse.json(await invoiceForPrint(orgId, id));
    return NextResponse.json({ invoice: await getInvoice(orgId, id) });
  } catch (e) {
    return fail("GET /api/invoices/[id]", e);
  }
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId } = await who();
    const { id } = await params;
    if (!isId(id)) throw new InvoiceError("That invoice wasn't found.", 404);
    await getInvoice(orgId, id);
    await voidTrustForInvoice(orgId, id); // trust entries are voided, never deleted
    await deleteInvoice(orgId, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail("DELETE /api/invoices/[id]", e);
  }
}

// PATCH { action: "submit" | "approve" | "return" | "reopen", note? } — the approval steps.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId, userId } = await who();
    const { id } = await params;
    if (!isId(id)) throw new InvoiceError("That invoice wasn't found.", 404);
    return NextResponse.json({ invoice: await changeStage(orgId, userId, id, await request.json().catch(() => ({}))) });
  } catch (e) {
    return fail("PATCH /api/invoices/[id]", e);
  }
}
