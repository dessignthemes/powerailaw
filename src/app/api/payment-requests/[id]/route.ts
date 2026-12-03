import { NextResponse } from "next/server";
import { actOnRequest } from "@/lib/data/paymentRequests";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// PATCH { action: "remind", subject, message } · { action: "paid", date, amount, method, methodName, bankAccountId } · { action: "cancel" }
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId, userId } = await who();
    const { id } = await params;
    await actOnRequest(orgId, userId, id, (await request.json().catch(() => ({}))) as Record<string, unknown>);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail("PATCH /api/payment-requests/[id]", e);
  }
}
