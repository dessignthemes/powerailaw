import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { rcStatus, disconnect, listSmsNumbers } from "@/lib/ringcentral";

export const dynamic = "force-dynamic";

// GET → { configured, connected, fromNumber, account } for the signed-in person;
// with ?numbers=1 also { numbers: [{ phoneNumber, label }] }, the numbers they can text from.
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const status = await rcStatus(user.id).catch(() => ({ configured: false, connected: false }));
  if (new URL(request.url).searchParams.get("numbers") && status.connected) {
    const n = await listSmsNumbers(user.id).catch(() => null);
    return NextResponse.json({ ...status, numbers: n?.numbers ?? [], fromNumber: n?.current ?? ("fromNumber" in status ? status.fromNumber : null) });
  }
  return NextResponse.json(status);
}

// DELETE → disconnect RingCentral for the signed-in person.
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  await disconnect(user.id);
  return NextResponse.json({ ok: true });
}
