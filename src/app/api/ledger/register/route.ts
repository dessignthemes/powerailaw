import { NextResponse } from "next/server";
import { trustRegister } from "@/lib/data/ledger";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET → the trust account register: every trust entry, newest first, with the running balance.
export async function GET() {
  try {
    const { orgId } = await who();
    return NextResponse.json(await trustRegister(orgId));
  } catch (e) {
    return fail("GET /api/ledger/register", e);
  }
}
