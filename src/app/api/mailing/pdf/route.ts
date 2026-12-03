import { NextResponse } from "next/server";
import { InvoiceError } from "@/lib/data/invoices";
import { invoicePdf, statementPdf } from "@/lib/data/mailing";
import { who, fail, isId } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET ?invoice=<id>  or  ?matter=<id>&type=account|trust → the PDF (to look at before sending).
export async function GET(request: Request) {
  try {
    const { orgId } = await who();
    const q = new URL(request.url).searchParams;
    const inv = q.get("invoice");
    const matter = q.get("matter");
    const doc = isId(inv) ? await invoicePdf(orgId, inv) : isId(matter) ? await statementPdf(orgId, matter, q.get("type") === "trust" ? "trust" : "account") : null;
    if (!doc) throw new InvoiceError("Nothing to show.", 404);
    return new NextResponse(Buffer.from(doc.bytes), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${doc.filename.replace(/"/g, "")}"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    return fail("GET /api/mailing/pdf", e);
  }
}
