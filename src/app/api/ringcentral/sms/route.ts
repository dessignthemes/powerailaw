import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { sendSms, RingCentralError } from "@/lib/ringcentral";
import { logMessage, listMatterMessages } from "@/lib/mail/matterMail";

export const dynamic = "force-dynamic";
// Sending waits up to ~12 seconds while RingCentral confirms delivery.
export const maxDuration = 30;

// POST { matterId, to, text, from? } → sent from the person's RingCentral number (the one
// picked in "Text from", remembered for next time), checked for
// delivery, and saved to the matter. A text RingCentral reports as failed is NOT saved.
export async function POST(request: Request) {
  try {
    const { user, orgId } = await requireUserOrg();
    const b = (await request.json().catch(() => ({}))) as { matterId?: string; to?: string; text?: string; from?: string };
    const sent = await sendSms(user.id, String(b.to ?? ""), String(b.text ?? ""), typeof b.from === "string" ? b.from : null);
    if (sent.status === "failed") return NextResponse.json({ error: sent.reason, deliveryFailed: true }, { status: 422 });
    let messages: unknown = null;
    if (b.matterId && /^[0-9a-f-]{36}$/i.test(b.matterId)) {
      await logMessage(orgId, user.id, b.matterId, { channel: "sms", direction: "out", phone: sent.to, body: String(b.text ?? ""), messageId: sent.id ? `rc:${sent.id}` : null });
      messages = await listMatterMessages(orgId, user.id, b.matterId);
    }
    return NextResponse.json({ ok: true, from: sent.from, delivery: sent.status, messages });
  } catch (e) {
    if (e instanceof RingCentralError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("POST /api/ringcentral/sms failed:", e);
    return NextResponse.json({ error: "The text couldn't be sent. Please try again." }, { status: 500 });
  }
}
