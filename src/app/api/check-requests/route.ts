import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { listCheckRequests, createCheckRequest, CheckRequestError } from "@/lib/data/checkRequests";

export const dynamic = "force-dynamic";

function fail(where: string, e: unknown) {
  if (e instanceof CheckRequestError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  console.error(`${where} failed:`, e);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

// GET → open check requests (and those finished in the last 30 days).
// POST { matterId?, account, payee, amount, purpose, assignee?, neededBy? } → a new request.
export async function GET() {
  try {
    const { orgId } = await requireUserOrg();
    return NextResponse.json({ requests: await listCheckRequests(orgId) });
  } catch (e) {
    return fail("GET /api/check-requests", e);
  }
}

export async function POST(request: Request) {
  try {
    const { user, orgId } = await requireUserOrg();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json({ request: await createCheckRequest(orgId, user.id, b) }, { status: 201 });
  } catch (e) {
    return fail("POST /api/check-requests", e);
  }
}
