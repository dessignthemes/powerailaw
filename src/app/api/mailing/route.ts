import { NextResponse } from "next/server";
import { mailingList } from "@/lib/data/mailing";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET ?kind=invoices|statements → what can be emailed, with each client's email.
export async function GET(request: Request) {
  try {
    const { orgId } = await who();
    const kind = new URL(request.url).searchParams.get("kind") === "statements" ? "statements" : "invoices";
    return NextResponse.json({ rows: await mailingList(orgId, kind) });
  } catch (e) {
    return fail("GET /api/mailing", e);
  }
}
