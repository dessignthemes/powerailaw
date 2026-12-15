import { NextResponse } from "next/server";
import { syncAllTexts } from "@/lib/ringcentralSync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Every 10 minutes: replies (and texts sent from the RingCentral app) come into
// the matters they belong to. Vercel sends "Authorization: Bearer <CRON_SECRET>".
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = request.headers.get("authorization") ?? "";
  if (!secret || got !== `Bearer ${secret}`) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  return NextResponse.json(await syncAllTexts());
}
