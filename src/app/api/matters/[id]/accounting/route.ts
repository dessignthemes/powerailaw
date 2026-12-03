import { NextResponse } from "next/server";
import { InvoiceError } from "@/lib/data/invoices";
import { matterAccounting } from "@/lib/data/ledger";
import { who, fail, isId } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET → the matter's Accounting tab: trust ledger, operating entries, invoices, time.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId } = await who();
    const { id } = await params;
    if (!isId(id)) throw new InvoiceError("That matter wasn't found.", 404);
    return NextResponse.json(await matterAccounting(orgId, id));
  } catch (e) {
    return fail("GET /api/matters/[id]/accounting", e);
  }
}
