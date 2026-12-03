import { NextResponse } from "next/server";
import { listRequests, createRequest } from "@/lib/data/paymentRequests";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET → the firm's payment requests, and which LawPay links are set up.
export async function GET() {
  try {
    const { orgId } = await who();
    return NextResponse.json(await listRequests(orgId));
  } catch (e) {
    return fail("GET /api/payment-requests", e);
  }
}

// POST { matterId, account: "trust" | "operating", amount, reason, dueDate, to, subject, message, signature } → emails it.
export async function POST(request: Request) {
  try {
    const { orgId, userId } = await who();
    return NextResponse.json({ request: await createRequest(orgId, userId, (await request.json().catch(() => ({}))) as Record<string, unknown>) }, { status: 201 });
  } catch (e) {
    return fail("POST /api/payment-requests", e);
  }
}
