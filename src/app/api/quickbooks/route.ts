import { NextResponse } from "next/server";
import { quickbooksJournal } from "@/lib/data/quickbooks";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&office=… → balanced journal entries for QuickBooks.
export async function GET(request: Request) {
  try {
    const { orgId } = await who();
    const q = new URL(request.url).searchParams;
    return NextResponse.json(await quickbooksJournal(orgId, { from: q.get("from"), to: q.get("to"), office: q.get("office") }));
  } catch (e) {
    return fail("GET /api/quickbooks", e);
  }
}
