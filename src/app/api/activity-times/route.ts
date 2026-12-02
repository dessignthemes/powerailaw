import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { getTimes, saveTimes, SuggestError } from "@/lib/data/timeSuggestions";

export const dynamic = "force-dynamic";

// GET → { times, setupRequired }: the firm's standard time for each kind of activity.
export async function GET() {
  try {
    const { orgId } = await requireUserOrg();
    return NextResponse.json(await getTimes(orgId));
  } catch (e) {
    console.error("GET /api/activity-times failed:", e);
    return NextResponse.json({ error: "The standard times couldn't be loaded." }, { status: 500 });
  }
}

// PUT { times } → { times } (owner / admin)
export async function PUT(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    const b = (await request.json().catch(() => ({}))) as { times?: unknown };
    return NextResponse.json({ times: await saveTimes(orgId, { id: user.id, email: user.email ?? null }, b.times) });
  } catch (e) {
    if (e instanceof SuggestError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("PUT /api/activity-times failed:", e);
    return NextResponse.json({ error: "The standard times couldn't be saved." }, { status: 500 });
  }
}
