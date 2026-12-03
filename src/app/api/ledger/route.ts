import { NextResponse } from "next/server";
import { recordEntry } from "@/lib/data/ledger";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// POST { type, matterId, date, amount, method, counterparty, checkNumber, description, invoiceId?, reimbursable? }
// type: trust_deposit · trust_disbursement · trust_to_operating · operating_payment · operating_expense
export async function POST(request: Request) {
  try {
    const { orgId, userId } = await who();
    await recordEntry(orgId, userId, (await request.json().catch(() => ({}))) as Record<string, unknown>);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    return fail("POST /api/ledger", e);
  }
}
