import { NextResponse } from "next/server";
import { lastCheck } from "@/lib/data/ledger";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET ?account=operating|trust&bankAccountId=… → { last: { number, date, payee, amount, voided } | null }
export async function GET(request: Request) {
  try {
    const { orgId } = await who();
    const q = new URL(request.url).searchParams;
    const account = q.get("account") === "trust" ? "trust" : "operating";
    return NextResponse.json({ last: await lastCheck(orgId, account, q.get("bankAccountId")) });
  } catch (e) {
    return fail("GET /api/ledger/last-check", e);
  }
}
