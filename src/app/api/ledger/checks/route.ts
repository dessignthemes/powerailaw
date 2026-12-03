import { NextResponse } from "next/server";
import { listChecks, markPrinted } from "@/lib/data/checks";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET ?status=unprinted|printed|all  or  ?ids=a,b,c → checks to print.
export async function GET(request: Request) {
  try {
    const { orgId } = await who();
    const q = new URL(request.url).searchParams;
    const ids = (q.get("ids") ?? "").split(",").filter(Boolean);
    return NextResponse.json({ checks: await listChecks(orgId, { ids, status: q.get("status") ?? "unprinted" }) });
  } catch (e) {
    return fail("GET /api/ledger/checks", e);
  }
}

// POST { ids, printed: true|false } → marks checks printed (or not printed).
export async function POST(request: Request) {
  try {
    const { orgId, userId } = await who();
    const b = (await request.json().catch(() => ({}))) as { ids?: unknown; printed?: unknown };
    await markPrinted(orgId, userId, Array.isArray(b.ids) ? b.ids.map(String) : [], b.printed !== false);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail("POST /api/ledger/checks", e);
  }
}
