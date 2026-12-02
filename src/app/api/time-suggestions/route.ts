import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { suggestionsFor, decide, SuggestError } from "@/lib/data/timeSuggestions";

export const dynamic = "force-dynamic";

const fail = (where: string, e: unknown) => {
  if (e instanceof SuggestError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error(`${where} failed:`, e);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
};

// GET ?matter=<id> → { suggestions, times, canEditTimes, setupRequired, me }: suggested time for the matter's activity.
export async function GET(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    const matter = new URL(request.url).searchParams.get("matter") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(matter)) return NextResponse.json({ error: "Pick a matter." }, { status: 400 });
    const out = await suggestionsFor(orgId, { id: user.id, email: user.email ?? null }, matter);
    return NextResponse.json({ ...out, me: user.id }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return fail("GET /api/time-suggestions", e);
  }
}

// POST { action: "approve" | "dismiss" | "reopen" | "set", id, minutes? } or { action: "approveAll", matterId }
export async function POST(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    const body = await request.json().catch(() => ({}));
    return NextResponse.json(await decide(orgId, { id: user.id, email: user.email ?? null }, body));
  } catch (e) {
    return fail("POST /api/time-suggestions", e);
  }
}
