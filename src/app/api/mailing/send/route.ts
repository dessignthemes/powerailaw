import { NextResponse } from "next/server";
import { sendOne } from "@/lib/data/mailing";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST { kind: "invoice", id } or { kind: "statement", matterId, type: "account" | "trust" },
// with { subject, message, to?, signature? } → emails the PDF from your mailbox (one at a time).
export async function POST(request: Request) {
  try {
    const { orgId, userId } = await who();
    return NextResponse.json(await sendOne(orgId, userId, (await request.json().catch(() => ({}))) as Record<string, unknown>));
  } catch (e) {
    return fail("POST /api/mailing/send", e);
  }
}
