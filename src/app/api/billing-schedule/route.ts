import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { getSchedule, saveSchedule, ScheduleError } from "@/lib/billing/schedule";

export const dynamic = "force-dynamic";

const fail = (where: string, e: unknown) => {
  if (e instanceof ScheduleError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error(`${where} failed:`, e);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
};

// GET → the firm's billing schedule: default rate, each person's rate, flat-fee services.
export async function GET() {
  try {
    const { orgId, user } = await requireUserOrg();
    return NextResponse.json(await getSchedule(orgId, user.id), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return fail("GET /api/billing-schedule", e);
  }
}

// PUT { defaultRate, people: [{ userId, title, rate }], fees: [{ id?, name, category, price, notes }] } (owner / admin)
export async function PUT(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    return NextResponse.json(await saveSchedule(orgId, user.id, await request.json().catch(() => ({}))));
  } catch (e) {
    return fail("PUT /api/billing-schedule", e);
  }
}
