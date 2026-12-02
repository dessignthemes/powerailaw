import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { matterTime } from "@/lib/data/matterTime";

export const dynamic = "force-dynamic";

// GET ?matter=<id> → { entries }: all time logged on the matter, newest first.
export async function GET(request: Request) {
  try {
    const { orgId } = await requireUserOrg();
    const matter = new URL(request.url).searchParams.get("matter") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(matter)) return NextResponse.json({ error: "Pick a matter." }, { status: 400 });
    return NextResponse.json({ entries: await matterTime(orgId, matter) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("GET /api/matter-time failed:", e);
    return NextResponse.json({ error: "The matter's time couldn't be loaded." }, { status: 500 });
  }
}
