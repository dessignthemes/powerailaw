import { NextResponse } from "next/server";
import { requireUserOrg, AccessError } from "@/lib/data/documents";
import { errorResponse } from "@/lib/apiErrors";
import { matterCardPeople } from "@/lib/data/cardPeople";

export const dynamic = "force-dynamic";

// GET → { cards }: the people on the cards of this matter's companies, estates, trusts and firms.
export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ cards: [] });
    return NextResponse.json({ cards: await matterCardPeople(orgId, id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse("GET /api/matters/[id]/card-people", e);
  }
}
